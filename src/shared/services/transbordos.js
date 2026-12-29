/**
 * Serviço unificado de acesso às tabelas:
 *   - `01_transbordos` (Transbordo + Industrialização)
 *   - `01_expedicao`   (Expedições separadas)
 *
 * Substitui integralmente `t_transbordos` e `ind_transbordo_ind`.
 */
import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { clampPageSize, pageRange } from '@shared/lib/pagination';
import { fetchPagedRanges } from '@shared/lib/fetchPagedRanges';
import { assertBulkFilter } from '@shared/lib/bulkFilter';
import { comCompensacao } from '@shared/lib/compensacao';
import {
  TRANSBORDOS_TABLE,
  EXPEDICAO_TABLE,
  TRANSBORDO_ORIGEM_MODULO,
  TRANSBORDOS_SELECT_ALL,
  EXPEDICAO_SELECT_ALL,
  TRANSBORDOS_DB_COLUMNS,
  EXPEDICAO_DB_COLUMNS,
  presentTransbordoRow,
  toDbTransbordoPayload,
  presentExpedicaoRow,
  toDbExpedicaoPayload,
  presentIndTransferFromTransbordo,
  presentIndTransferFromExpedicao,
  splitIndFormPayload,
} from './transbordosMappers';

export {
  TRANSBORDOS_TABLE,
  EXPEDICAO_TABLE,
  TRANSBORDO_ORIGEM_MODULO,
  TRANSBORDOS_SELECT_ALL,
  EXPEDICAO_SELECT_ALL,
  presentTransbordoRow,
  toDbTransbordoPayload,
  presentExpedicaoRow,
  toDbExpedicaoPayload,
  presentIndTransferFromTransbordo,
  presentIndTransferFromExpedicao,
  splitIndFormPayload,
};

const LIST_BATCH_SIZE = 500;
const LIST_HARD_CAP = 20000;
/** origens/destinos JSONB deixam páginas grandes lentas o bastante para statement timeout. */
const TRANSBORDOS_LIST_BATCH_SIZE = 120;
const TRANSBORDOS_LIST_WAVE = 1;
const LIST_TIMEOUT_RETRIES = 2;

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[01_transbordos:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function throwIfError(error, context) {
  if (error) {
    throw new Error(
      `[01_transbordos:${context}] ${error.message || 'Erro no Supabase'}`
    );
  }
}

function isStatementTimeout(error) {
  return /statement timeout|canceling statement/i.test(
    String(error?.message || error || '')
  );
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeSort(sort, columnSet, defaultCol = 'created_at') {
  if (!sort) return { column: defaultCol, ascending: false };
  const ascending = !String(sort).startsWith('-');
  const raw = String(sort).replace(/^-/, '');
  const mapped =
    raw === 'created_date'
      ? 'created_at'
      : raw === 'updated_date'
        ? 'updated_at'
        : raw === 'date'
          ? 'data'
          : raw;
  return {
    column: columnSet.has(mapped) ? mapped : defaultCol,
    ascending,
  };
}

function applyQueryFilters(builder, query) {
  let b = builder;
  if (!query || typeof query !== 'object') return b;
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (value === null) {
      b = b.is(key, null);
    } else if (Array.isArray(value)) {
      b = b.in(key, value);
    } else if (typeof value === 'object') {
      if (value.$neq !== undefined) b = b.neq(key, value.$neq);
      if (Array.isArray(value.$in)) b = b.in(key, value.$in);
      if (value.$gte !== undefined) b = b.gte(key, value.$gte);
      if (value.$lte !== undefined) b = b.lte(key, value.$lte);
      if (value.$ilike !== undefined) b = b.ilike(key, `%${value.$ilike}%`);
    } else {
      b = b.eq(key, value);
    }
  }
  return b;
}

async function fetchRangeWithRetry(buildQuery, from, size, context) {
  let lastError = null;
  for (let attempt = 0; attempt <= LIST_TIMEOUT_RETRIES; attempt += 1) {
    try {
      const { data, error } = await buildQuery().range(from, from + size - 1);
      throwIfError(error, context);
      return data || [];
    } catch (err) {
      lastError = err;
      if (!isStatementTimeout(err) || attempt === LIST_TIMEOUT_RETRIES) {
        throw err;
      }
      await wait(350 * (attempt + 1));
    }
  }
  throw lastError;
}

async function fetchAllBatched(
  buildQuery,
  maxRows = LIST_HARD_CAP,
  context = 'list',
  { batchSize = LIST_BATCH_SIZE, wave } = {}
) {
  const cap = Math.min(Number(maxRows) || LIST_HARD_CAP, LIST_HARD_CAP);
  return fetchPagedRanges(
    (from, size) => fetchRangeWithRetry(buildQuery, from, size, context),
    { batchSize, hardCap: cap, wave }
  );
}

function orderTransbordoQuery(builder, column, ascending) {
  let next = builder.order(column, { ascending });
  if (column !== 'id') next = next.order('id', { ascending });
  return next;
}

/**
 * Resolve cliente_id / produto_id / produto_codigo opcionais a partir do catálogo
 * central quando o payload da Industrialização só possui nomes textuais.
 * Nunca associa em caso de ambiguidade (>1 match).
 */
async function resolveCatalogFksForInd(payload) {
  const out = {};
  const clientName = String(payload?.client ?? payload?.cliente_nome ?? '').trim();
  const productName = String(payload?.product ?? payload?.produto_nome ?? '').trim();

  const tasks = [];

  if (!payload?.cliente_id && clientName) {
    tasks.push(
      chemflowSupabase
        .from('01_clientes')
        .select('id, nome')
        .ilike('nome', clientName)
        .limit(3)
        .then(({ data }) => {
          const exact = (data || []).filter(
            (c) => String(c.nome || '').trim().toLowerCase() === clientName.toLowerCase()
          );
          if (exact.length === 1) out.cliente_id = exact[0].id;
        })
        .catch(() => {})
    );
  }

  if (!payload?.produto_id && productName) {
    tasks.push(
      chemflowSupabase
        .from('01_cadastro_produtos')
        .select('id, codigo, produto, cliente_nome, densidade')
        .ilike('produto', productName)
        .limit(10)
        .then(({ data }) => {
          const exact = (data || []).filter(
            (p) => String(p.produto || '').trim().toLowerCase() === productName.toLowerCase()
          );
          let winner = null;
          if (exact.length === 1) {
            winner = exact[0];
          } else if (exact.length > 1 && clientName) {
            const byCli = exact.filter(
              (p) =>
                String(p.cliente_nome || '').trim().toLowerCase() ===
                clientName.toLowerCase()
            );
            if (byCli.length === 1) winner = byCli[0];
          }
          if (winner) {
            out.produto_id = winner.id;
            if (!payload?.produto_codigo && winner.codigo) {
              out.produto_codigo = winner.codigo;
            }
          }
        })
        .catch(() => {})
    );
  }

  if (tasks.length) await Promise.all(tasks);
  return out;
}

// =============================================================================
// 1. Entity unificada para `01_transbordos` (usada pelo módulo Transbordo e histórico)
// =============================================================================
export function createTransbordoEntity() {
  return {
    async list(sort = '-created_at', options = {}) {
      assertConfigured('transbordos.list');
      const { column, ascending } = normalizeSort(sort, TRANSBORDOS_DB_COLUMNS);
      const selectCols = options?.select || TRANSBORDOS_SELECT_ALL;
      const limit = options?.limit || LIST_HARD_CAP;
      const origemModulo = options?.origemModulo || null;
      // Páginas pequenas só são necessárias com origens/destinos; projeções enxutas
      // podem pedir lotes maiores e evitar round-trips sequenciais.
      const batchSize = options?.batchSize || TRANSBORDOS_LIST_BATCH_SIZE;

      const rows = await fetchAllBatched(
        () => {
          let b = chemflowSupabase
            .from(TRANSBORDOS_TABLE)
            .select(selectCols);
          b = applyQueryFilters(b, options?.query);
          b = orderTransbordoQuery(b, column, ascending);
          if (origemModulo) b = b.eq('origem_modulo', origemModulo);
          return b;
        },
        limit,
        'transbordos.list',
        { batchSize, wave: TRANSBORDOS_LIST_WAVE }
      );
      return rows.map(presentTransbordoRow);
    },

    /**
     * Quantidade de linhas sem transferir registros. `excludeOrigemModulo` compara
     * sem diferenciar maiúsculas e mantém origem nula, que `presentTransbordoRow`
     * apresenta como TRANSBORDO.
     */
    async count({ excludeOrigemModulo = null } = {}) {
      assertConfigured('transbordos.count');
      let b = chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .select('id', { count: 'exact', head: true });
      if (excludeOrigemModulo) {
        b = b.or(`origem_modulo.is.null,origem_modulo.not.ilike.${excludeOrigemModulo}`);
      }
      const { count, error } = await b;
      throwIfError(error, 'transbordos.count');
      return count ?? 0;
    },

    async listPage({
      page = 1,
      pageSize = 50,
      sort = '-created_at',
      select = TRANSBORDOS_SELECT_ALL,
      query = null,
      search = null,
    } = {}) {
      assertConfigured('transbordos.listPage');
      const { column, ascending } = normalizeSort(sort, TRANSBORDOS_DB_COLUMNS);
      const { from, to, page: safePage, pageSize: safeSize } = pageRange(
        page,
        clampPageSize(pageSize)
      );
      let b = chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .select(select, { count: 'exact' });
      b = applyQueryFilters(b, query);
      if (search && String(search).trim()) {
        const s = String(search).trim();
        b = b.or(
          `codigo_transbordo.ilike.%${s}%,produto_nome.ilike.%${s}%,produto_codigo.ilike.%${s}%,cliente_nome.ilike.%${s}%`
        );
      }
      const { data, error, count } = await b
        .order(column, { ascending })
        .range(from, to);
      throwIfError(error, 'transbordos.listPage');
      return {
        rows: (data || []).map(presentTransbordoRow),
        total: count ?? (data?.length || 0),
        page: safePage,
        pageSize: safeSize,
      };
    },

    async filter(query = {}, sort = '-created_at', limit = LIST_HARD_CAP) {
      assertConfigured('transbordos.filter');
      const { column, ascending } = normalizeSort(sort, TRANSBORDOS_DB_COLUMNS);
      const rows = await fetchAllBatched(
        () =>
          orderTransbordoQuery(
            applyQueryFilters(
              chemflowSupabase.from(TRANSBORDOS_TABLE).select(TRANSBORDOS_SELECT_ALL),
              query
            ),
            column,
            ascending
          ),
        limit,
        'transbordos.filter',
        { batchSize: TRANSBORDOS_LIST_BATCH_SIZE, wave: TRANSBORDOS_LIST_WAVE }
      );
      return rows.map(presentTransbordoRow);
    },

    async get(id) {
      assertConfigured('transbordos.get');
      const { data, error } = await chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .select(TRANSBORDOS_SELECT_ALL)
        .eq('id', id)
        .maybeSingle();
      throwIfError(error, 'transbordos.get');
      return presentTransbordoRow(data);
    },

    async create(payload) {
      assertConfigured('transbordos.create');
      const body = toDbTransbordoPayload(payload, {
        isCreate: true,
        defaultOrigemModulo: TRANSBORDO_ORIGEM_MODULO.TRANSBORDO,
      });
      const { data, error } = await chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .insert(body)
        .select(TRANSBORDOS_SELECT_ALL)
        .single();
      throwIfError(error, 'transbordos.create');
      return presentTransbordoRow(data);
    },

    async update(id, payload) {
      assertConfigured('transbordos.update');
      const body = toDbTransbordoPayload(payload, { isCreate: false });
      const { data, error } = await chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .update(body)
        .eq('id', id)
        .select(TRANSBORDOS_SELECT_ALL)
        .single();
      throwIfError(error, 'transbordos.update');
      return presentTransbordoRow(data);
    },

    async bulkUpdate(items = []) {
      assertConfigured('transbordos.bulkUpdate');
      if (!items || items.length === 0) return [];
      const results = [];
      const CHUNK = 6;
      for (let i = 0; i < items.length; i += CHUNK) {
        const slice = items.slice(i, i + CHUNK);
        const batch = await Promise.all(
          slice.map(async ({ id, ...updates }) => {
            const body = toDbTransbordoPayload(updates, { isCreate: false });
            const { data, error } = await chemflowSupabase
              .from(TRANSBORDOS_TABLE)
              .update(body)
              .eq('id', id)
              .select(TRANSBORDOS_SELECT_ALL)
              .maybeSingle();
            throwIfError(error, 'transbordos.bulkUpdate');
            return data ? presentTransbordoRow(data) : null;
          })
        );
        results.push(...batch.filter(Boolean));
      }
      return results;
    },

    async delete(id) {
      assertConfigured('transbordos.delete');
      const { error } = await chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .delete()
        .eq('id', id);
      throwIfError(error, 'transbordos.delete');
      return true;
    },

    async deleteMany(query = {}) {
      assertConfigured('transbordos.deleteMany');
      assertBulkFilter(query, 'transbordos.deleteMany');
      const { error } = await applyQueryFilters(
        chemflowSupabase.from(TRANSBORDOS_TABLE).delete(),
        query
      );
      throwIfError(error, 'transbordos.deleteMany');
      return true;
    },
  };
}

// =============================================================================
// 2. Entity dedicada para `01_expedicao`
// =============================================================================
export function createExpedicaoEntity() {
  return {
    async list(sort = '-created_at', limit = LIST_HARD_CAP) {
      assertConfigured('expedicao.list');
      const maxRows = typeof limit === 'number' ? limit : limit?.limit || LIST_HARD_CAP;
      const { column, ascending } = normalizeSort(sort, EXPEDICAO_DB_COLUMNS);
      const rows = await fetchAllBatched(
        () =>
          chemflowSupabase
            .from(EXPEDICAO_TABLE)
            .select(EXPEDICAO_SELECT_ALL)
            .order(column, { ascending }),
        maxRows,
        'expedicao.list'
      );
      return rows.map(presentExpedicaoRow);
    },

    async filter(query = {}, sort = '-created_at', limit = LIST_HARD_CAP) {
      assertConfigured('expedicao.filter');
      const { column, ascending } = normalizeSort(sort, EXPEDICAO_DB_COLUMNS);
      const rows = await fetchAllBatched(
        () =>
          applyQueryFilters(
            chemflowSupabase.from(EXPEDICAO_TABLE).select(EXPEDICAO_SELECT_ALL),
            query
          ).order(column, { ascending }),
        limit,
        'expedicao.filter'
      );
      return rows.map(presentExpedicaoRow);
    },

    async get(id) {
      assertConfigured('expedicao.get');
      const { data, error } = await chemflowSupabase
        .from(EXPEDICAO_TABLE)
        .select(EXPEDICAO_SELECT_ALL)
        .eq('id', id)
        .maybeSingle();
      throwIfError(error, 'expedicao.get');
      return presentExpedicaoRow(data);
    },

    async create(payload) {
      assertConfigured('expedicao.create');
      const fks = await resolveCatalogFksForInd(payload);
      const body = toDbExpedicaoPayload(
        { ...fks, ...payload },
        {
          isCreate: true,
          defaultOrigemModulo:
            payload?.origem_modulo || TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
        }
      );
      const { data, error } = await chemflowSupabase
        .from(EXPEDICAO_TABLE)
        .insert(body)
        .select(EXPEDICAO_SELECT_ALL)
        .single();
      throwIfError(error, 'expedicao.create');
      return presentExpedicaoRow(data);
    },

    async update(id, payload) {
      assertConfigured('expedicao.update');
      const body = toDbExpedicaoPayload(payload, { isCreate: false });
      const { data, error } = await chemflowSupabase
        .from(EXPEDICAO_TABLE)
        .update(body)
        .eq('id', id)
        .select(EXPEDICAO_SELECT_ALL)
        .single();
      throwIfError(error, 'expedicao.update');
      return presentExpedicaoRow(data);
    },

    async delete(id) {
      assertConfigured('expedicao.delete');
      const { error } = await chemflowSupabase
        .from(EXPEDICAO_TABLE)
        .delete()
        .eq('id', id);
      throwIfError(error, 'expedicao.delete');
      return true;
    },

    async deleteMany(query = {}) {
      assertConfigured('expedicao.deleteMany');
      assertBulkFilter(query, 'expedicao.deleteMany');
      const { error } = await applyQueryFilters(
        chemflowSupabase.from(EXPEDICAO_TABLE).delete(),
        query
      );
      throwIfError(error, 'expedicao.deleteMany');
      return true;
    },

    subscribe: () => () => {},
    schema: () => ({ properties: {} }),
  };
}

// =============================================================================
// 3. Entity unificada para Industrialização (`base44.entities.Transfer`)
//    - Leitura: combina `01_transbordos` (origem_modulo = 'INDUSTRIALIZACAO') + `01_expedicao`
//    - Escrita: roteia automaticamente:
//        * Transbordo -> `01_transbordos` (origem_modulo = 'INDUSTRIALIZACAO', código T###)
//        * Expedição  -> `01_expedicao`   (código EXP###)
//        * Misto      -> grava Transbordo em `01_transbordos` e Expedições em `01_expedicao`
//                        com `transbordo_id` vinculado, sem duplicar volumes/massas.
// =============================================================================
export function createIndTransferUnifiedEntity() {
  const expedicaoApi = createExpedicaoEntity();

  const sortPresented = (items, sort = '-created_date') => {
    const desc = String(sort || '-created_date').startsWith('-');
    const key = String(sort || '-created_date').replace(/^-/, '');
    return [...items].sort((a, b) => {
      const va = a?.[key] ?? a?.created_date ?? a?.date ?? '';
      const vb = b?.[key] ?? b?.created_date ?? b?.date ?? '';
      const cmp = String(va).localeCompare(String(vb));
      return desc ? -cmp : cmp;
    });
  };

  return {
    async list(sort = '-created_date', limit = 500) {
      assertConfigured('ind.Transfer.list');
      const cap = Number(limit) || 500;
      const { column, ascending } = normalizeSort(sort, TRANSBORDOS_DB_COLUMNS);
      const { column: expCol, ascending: expAsc } = normalizeSort(
        sort,
        EXPEDICAO_DB_COLUMNS
      );

      const [tbRows, expRows] = await Promise.all([
        fetchAllBatched(
          () =>
            chemflowSupabase
              .from(TRANSBORDOS_TABLE)
              .select(TRANSBORDOS_SELECT_ALL)
              .eq('origem_modulo', TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO)
              .order(column, { ascending }),
          cap,
          'ind.Transfer.list.transbordos'
        ),
        fetchAllBatched(
          () =>
            chemflowSupabase
              .from(EXPEDICAO_TABLE)
              .select(EXPEDICAO_SELECT_ALL)
              .eq('origem_modulo', TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO)
              .order(expCol, { ascending: expAsc }),
          cap,
          'ind.Transfer.list.expedicao'
        ),
      ]);

      const merged = [
        ...tbRows.map(presentIndTransferFromTransbordo),
        ...expRows.map(presentIndTransferFromExpedicao),
      ].filter(Boolean);

      return sortPresented(merged, sort).slice(0, cap);
    },

    async filter(query = {}, sort = '-created_date', limit = 500) {
      const all = await this.list(sort, limit);
      if (!query || typeof query !== 'object' || Object.keys(query).length === 0) {
        return all;
      }
      return all.filter((row) =>
        Object.entries(query).every(([k, v]) => {
          if (v === undefined) return true;
          return row?.[k] === v;
        })
      );
    },

    async get(id) {
      assertConfigured('ind.Transfer.get');
      if (!id) return null;
      const [tbRes, expRes] = await Promise.all([
        chemflowSupabase
          .from(TRANSBORDOS_TABLE)
          .select(TRANSBORDOS_SELECT_ALL)
          .eq('id', id)
          .maybeSingle(),
        chemflowSupabase
          .from(EXPEDICAO_TABLE)
          .select(EXPEDICAO_SELECT_ALL)
          .eq('id', id)
          .maybeSingle(),
      ]);
      if (tbRes.data) return presentIndTransferFromTransbordo(tbRes.data);
      if (expRes.data) return presentIndTransferFromExpedicao(expRes.data);
      return null;
    },

    async create(payload) {
      assertConfigured('ind.Transfer.create');
      const fks = await resolveCatalogFksForInd(payload);
      const enriched = { ...fks, ...payload };
      const split = splitIndFormPayload(enriched);

      // Caso 1: Somente Expedição -> grava exclusivamente em 01_expedicao
      if (split.hasExpedicao && !split.hasTransbordo) {
        const expRow = await expedicaoApi.create({
          ...enriched,
          origem_modulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
          origens: split.origins,
          destinos: split.expedicaoDests,
        });
        return presentIndTransferFromExpedicao(expRow);
      }

      // Caso 2: Somente Transbordo -> grava exclusivamente em 01_transbordos
      const tbBody = toDbTransbordoPayload(
        {
          ...enriched,
          origem_modulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
          origens: split.origins,
          destinos: split.transbordoDests,
        },
        {
          isCreate: true,
          defaultOrigemModulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
        }
      );
      const { data: tbCreated, error: tbErr } = await chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .insert(tbBody)
        .select(TRANSBORDOS_SELECT_ALL)
        .single();
      throwIfError(tbErr, 'ind.Transfer.create.transbordo');

      // Caso 3: Misto (Transbordo + Expedição no mesmo lançamento) -> cria expedições vinculadas
      const expedicoesVinculadas = [];
      if (split.isMixed) {
        // Lançamento misto é um só: ou grava tudo ou nada.
        await comCompensacao(async (compensacao) => {
          compensacao.registrar('registro do transbordo', () => this.delete(tbCreated.id));
          for (const expDest of split.expedicaoDests) {
            const expRow = await expedicaoApi.create({
              ...enriched,
              codigo_expedicao: null,
              transfer_number: null,
              transbordo_id: tbCreated.id,
              origem_modulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
              origens: split.origins,
              destinos: [expDest],
            });
            if (!expRow?.id) continue;
            expedicoesVinculadas.push(expRow.id);
            compensacao.registrar('expedição vinculada', () => expedicaoApi.delete(expRow.id));
          }
        });
      }

      return {
        ...presentIndTransferFromTransbordo(tbCreated),
        ...(expedicoesVinculadas.length > 0 ? { expedicoesVinculadas } : {}),
      };
    },

    async update(id, payload) {
      assertConfigured('ind.Transfer.update');
      const existing = await this.get(id);
      const targetTable =
        payload?._entityTable ||
        existing?._entityTable ||
        (splitIndFormPayload(payload).hasExpedicao &&
        !splitIndFormPayload(payload).hasTransbordo
          ? EXPEDICAO_TABLE
          : TRANSBORDOS_TABLE);

      if (targetTable === EXPEDICAO_TABLE) {
        const updated = await expedicaoApi.update(id, payload);
        return presentIndTransferFromExpedicao(updated);
      }

      const body = toDbTransbordoPayload(payload, { isCreate: false });
      const { data, error } = await chemflowSupabase
        .from(TRANSBORDOS_TABLE)
        .update(body)
        .eq('id', id)
        .select(TRANSBORDOS_SELECT_ALL)
        .single();
      throwIfError(error, 'ind.Transfer.update.transbordo');
      return presentIndTransferFromTransbordo(data);
    },

    async delete(id) {
      assertConfigured('ind.Transfer.delete');
      const [tbRes, expRes] = await Promise.all([
        chemflowSupabase
          .from(TRANSBORDOS_TABLE)
          .delete()
          .eq('id', id)
          .select('id'),
        chemflowSupabase
          .from(EXPEDICAO_TABLE)
          .delete()
          .eq('id', id)
          .select('id'),
      ]);
      throwIfError(tbRes.error, 'ind.Transfer.delete.transbordo');
      throwIfError(expRes.error, 'ind.Transfer.delete.expedicao');
      return {};
    },

    async deleteMany() {
      return [];
    },

    subscribe: () => () => {},
    schema: () => ({ properties: {} }),
  };
}

/**
 * Normaliza eventos Realtime de `01_transbordos` para a entidade `Transfer` (Ind).
 */
export function normalizeTransferRealtimePayload(payload) {
  if (!payload) return payload;
  const raw = payload.new || payload.old;
  if (
    raw?.origem_modulo &&
    String(raw.origem_modulo).toUpperCase() !==
      TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO
  ) {
    return null;
  }
  return {
    ...payload,
    new: payload.new ? presentIndTransferFromTransbordo(payload.new) : null,
    old: payload.old ? presentIndTransferFromTransbordo(payload.old) : null,
  };
}

/**
 * Normaliza eventos Realtime de `01_expedicao`.
 */
export function normalizeExpedicaoRealtimePayload(payload) {
  if (!payload) return payload;
  return {
    ...payload,
    new: payload.new ? presentIndTransferFromExpedicao(payload.new) : null,
    old: payload.old ? presentIndTransferFromExpedicao(payload.old) : null,
  };
}
