import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { queryClientInstance, QUERY_STALE_TIMES } from '@/lib/query-client';
import { LIST_PROJECTIONS } from '@shared/lib/pagination';
import { fetchPagedRanges } from '@shared/lib/fetchPagedRanges';
import { assertBulkFilter } from '@shared/lib/bulkFilter';
import { withLoteList } from '@transbordo/lib/lotesList';
import { createEntradaEntity, createEstoqueEntity } from '@transbordo/services/estoqueProdutos';
import { createTransbordoVasilhamesEntity } from '@shared/services/vasilhames';
import { createTransbordoEntity, createExpedicaoEntity } from '@shared/services/transbordos';

/**
 * Tabelas de catálogo/configuração com cache compartilhado via TanStack Query.
 * Tabelas operacionais/de saldo (01_estoque_produtos, 01_vasilhames, t_saidas,
 * 01_transbordos, 01_expedicao, t_material_reservas, t_agendamentos_carregamento)
 * ficam explicitamente FORA deste mapa (staleTime = 0) para nunca servir saldo stale.
 */
const CATALOG_TABLE_STALE_MS = Object.freeze({
  '01_clientes': QUERY_STALE_TIMES.catalog,
  '01_cadastro_produtos': QUERY_STALE_TIMES.catalog,
  '01_cadastro_tanka': QUERY_STALE_TIMES.catalog,
  '01_config_operadores': QUERY_STALE_TIMES.catalog,
  '01_config_destinos': QUERY_STALE_TIMES.catalog,
  t_elementos_filtrantes: QUERY_STALE_TIMES.catalog,
  '01_config_atraso': QUERY_STALE_TIMES.catalog,
  '01_config_misturadores': QUERY_STALE_TIMES.config,
  '01_config_etiquetas': QUERY_STALE_TIMES.config,
  t_checklist_expedicao_itens: QUERY_STALE_TIMES.config,
  t_checklist_expedicao_config: QUERY_STALE_TIMES.config,
  t_checklist_expedicao_validade_destinos: QUERY_STALE_TIMES.config,
});

export function invalidateEntityTableCache(preferredTable) {
  if (!preferredTable) {
    queryClientInstance.invalidateQueries({ queryKey: ['chemflow', 'table'] });
    return;
  }
  queryClientInstance.invalidateQueries({
    queryKey: ['chemflow', 'table', preferredTable],
  });
}

/**
 * Camada de dados do módulo Transbordo.
 * Fala com as tabelas do Supabase unificado (`t_*`, exceto
 * `cadastro_produtos` — ex-`t_produtos`, ver migration 046).
 *
 * Mantém a mesma API usada pelas telas (list/get/filter/create/
 * update/delete/bulkCreate/bulkUpdate/deleteMany) — as chaves do
 * objeto `entities` (clientes, produtos, ...) não mudam.
 */

/** Páginas pequenas evitam statement timeout no PostgREST/anon. */
const LIST_BATCH_SIZE = 500;
const LIST_HARD_CAP = 20000;

/**
 * Projeção automática só onde o schema foi validado no banco live.
 * Demais tabelas continuam com `select *` + paginação em lotes.
 */
const DEFAULT_LIST_SELECT = {
  '01_vasilhames': LIST_PROJECTIONS['01_vasilhames'],
  // Sem checklist_respostas: o JSONB da conferência estoura statement timeout
  // quando a listagem varre a tabela inteira.
  t_agendamentos_carregamento: LIST_PROJECTIONS.t_agendamentos_carregamento,
};

/** PK não é `id` (ex.: checklist config usa cliente_id). */
const TABLES_WITHOUT_ID = new Set(['t_checklist_expedicao_config']);

function normalizeOrder(sort) {
  if (!sort) return { column: 'created_at', ascending: false };
  const ascending = !sort.startsWith('-');
  const field = sort.replace(/^-/, '');
  const column = field === 'created_date' ? 'created_at' : field;
  return { column, ascending };
}

function throwIfError(error, context) {
  if (error) {
    throw new Error(`[ChemFlow:${context}] ${error.message || 'Erro desconhecido no Supabase'}`);
  }
}

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[ChemFlow:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function resolveListSelect(table, select) {
  if (select) return select;
  return DEFAULT_LIST_SELECT[table] || '*';
}

function withAbort(builder, signal) {
  if (signal && typeof builder.abortSignal === 'function') {
    return builder.abortSignal(signal);
  }
  return builder;
}

/**
 * Lista paginada em lotes (range). Cobre db-max-rows do PostgREST e
 * reduz pico de tempo por statement — causa do timeout em t_vasilhames.
 */
async function fetchAllPages({
  table,
  select,
  column,
  ascending,
  applyFilters,
  limit,
  offset = 0,
  signal,
  context,
}) {
  const hardCap =
    Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LIST_HARD_CAP;
  const start = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;

  const fetchPage = async (from, size) => {
    let builder = chemflowSupabase
      .from(table)
      .select(select)
      .order(column, { ascending });
    // Desempate estável evita pular/duplicar linhas entre páginas.
    if (column !== 'id' && !TABLES_WITHOUT_ID.has(table)) {
      builder = builder.order('id', { ascending });
    }
    if (applyFilters) builder = applyFilters(builder);
    builder = withAbort(builder.range(from, from + size - 1), signal);
    const { data, error } = await builder;
    throwIfError(error, context);
    return data || [];
  };

  // 1ª página sozinha; as demais em ondas paralelas (mesmo resultado, menos round-trips).
  return fetchPagedRanges(fetchPage, {
    start,
    batchSize: LIST_BATCH_SIZE,
    hardCap,
    isAborted: () => Boolean(signal?.aborted),
    onAborted: () => {
      throw new Error(`[ChemFlow:${context}] requisição cancelada`);
    },
  });
}

const TABLE_FALLBACKS = {
  '01_clientes': ['01_clientes', 't_clientes'],
  '01_cadastro_produtos': ['01_cadastro_produtos', 'cadastro_produtos', 't_produtos'],
  // Ajuste 01: mestre único com fallback transitório durante rollout.
  '01_cadastro_tanka': ['01_cadastro_tanka', 'cadastro_tanka'],
  '01_config_operadores': ['01_config_operadores', 't_operadores'],
  '01_config_destinos': ['01_config_destinos', 't_saida_destinos'],
  '01_config_atraso': ['01_config_atraso', 't_justificativas_atraso'],
  '01_config_misturadores': ['01_config_misturadores', 'ind_misturadores'],
  '01_config_etiquetas': ['01_config_etiquetas', 't_etiqueta_configs'],
};
const physicalTableCache = new Map();
const physicalTableInFlight = new Map();

/** ep_estoque devolve `lotes` como objeto; o app inteiro espera array. */
const TABLES_WITH_LOTES = new Set(['t_entradas', 't_estoque']);

function presentRows(preferredTable, rows) {
  const list = rows || [];
  if (!TABLES_WITH_LOTES.has(preferredTable)) return list;
  return list.map(withLoteList);
}

function presentRow(preferredTable, row) {
  if (!row || !TABLES_WITH_LOTES.has(preferredTable)) return row;
  return withLoteList(row);
}

function isMissingRelationError(error) {
  const msg = String(error?.message || error?.details || '');
  const code = String(error?.code || '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    /Could not find the table|relation .* does not exist|schema cache/i.test(msg)
  );
}

async function resolvePhysicalTable(preferredName) {
  if (physicalTableCache.has(preferredName)) {
    return physicalTableCache.get(preferredName);
  }
  const pending = physicalTableInFlight.get(preferredName);
  if (pending) return pending;

  const request = (async () => {
    assertConfigured(`${preferredName}.resolve`);
    const candidates = TABLE_FALLBACKS[preferredName] || [preferredName];
    // Sem fallback não há o que resolver: evita um round-trip de sondagem
    // por tabela na primeira consulta (a query real já reporta erro se faltar).
    if (candidates.length === 1) {
      physicalTableCache.set(preferredName, candidates[0]);
      return candidates[0];
    }
    for (const name of candidates) {
      // Não assume coluna `id`: t_checklist_expedicao_config usa cliente_id como chave.
      const { error } = await chemflowSupabase
        .from(name)
        .select('*')
        .limit(1);
      if (!error) {
        physicalTableCache.set(preferredName, name);
        return name;
      }
      if (!isMissingRelationError(error)) {
        throwIfError(error, `${preferredName}.resolve`);
      }
    }
    physicalTableCache.set(preferredName, preferredName);
    return preferredName;
  })().finally(() => {
    physicalTableInFlight.delete(preferredName);
  });

  physicalTableInFlight.set(preferredName, request);
  return request;
}

function createEntity(preferredTable) {
  const tableOf = async () => resolvePhysicalTable(preferredTable);
  const catalogStaleMs = CATALOG_TABLE_STALE_MS[preferredTable] || 0;
  const invalidateSelf = () => {
    if (catalogStaleMs > 0) {
      invalidateEntityTableCache(preferredTable);
      queryClientInstance.invalidateQueries({ queryKey: ['chemflow'] });
    }
  };

  return {
    async list(sort, options = {}) {
      const table = await tableOf();
      assertConfigured(`${table}.list`);
      const { column, ascending } = normalizeOrder(sort);
      const select = resolveListSelect(table, options.select);

      const runFetch = async () => {
        const rows = await fetchAllPages({
          table,
          select,
          column,
          ascending,
          limit: options.limit,
          offset: options.offset,
          signal: options.signal,
          context: `${table}.list`,
        });
        return presentRows(preferredTable, rows);
      };

      if (catalogStaleMs > 0 && !options.noCache && !options.signal) {
        return queryClientInstance.fetchQuery({
          queryKey: [
            'chemflow',
            'table',
            preferredTable,
            'list',
            column,
            ascending,
            select,
            options.limit ?? null,
            options.offset ?? null,
          ],
          queryFn: runFetch,
          staleTime: catalogStaleMs,
        });
      }

      return runFetch();
    },

    async listPage({
      sort,
      page = 1,
      pageSize = 50,
      select,
      filters = {},
      ilike = {},
      gte = {},
      lte = {},
      inFilters = {},
      signal,
    } = {}) {
      const table = await tableOf();
      assertConfigured(`${table}.listPage`);
      const { column, ascending } = normalizeOrder(sort);
      const size = Math.min(200, Math.max(1, Number(pageSize) || 50));
      const p = Math.max(1, Number(page) || 1);
      const from = (p - 1) * size;
      const to = from + size - 1;
      const resolvedSelect = resolveListSelect(table, select);
      let builder = chemflowSupabase
        .from(table)
        .select(resolvedSelect, { count: 'exact' })
        .order(column, { ascending });
      if (column !== 'id' && !TABLES_WITHOUT_ID.has(table)) {
        builder = builder.order('id', { ascending });
      }
      for (const [key, value] of Object.entries(filters || {})) {
        if (value === undefined || value === null || value === '') continue;
        builder = builder.eq(key, value);
      }
      for (const [key, value] of Object.entries(ilike || {})) {
        if (value === undefined || value === null || value === '') continue;
        builder = builder.ilike(key, `%${value}%`);
      }
      for (const [key, value] of Object.entries(gte || {})) {
        if (value === undefined || value === null || value === '') continue;
        builder = builder.gte(key, value);
      }
      for (const [key, value] of Object.entries(lte || {})) {
        if (value === undefined || value === null || value === '') continue;
        builder = builder.lte(key, value);
      }
      for (const [key, value] of Object.entries(inFilters || {})) {
        if (!Array.isArray(value) || value.length === 0) continue;
        builder = builder.in(key, value);
      }
      builder = withAbort(builder.range(from, to), signal);
      const { data, error, count } = await builder;
      throwIfError(error, `${table}.listPage`);
      return { rows: presentRows(preferredTable, data), page: p, pageSize: size, total: count };
    },

    async get(id) {
      const table = await tableOf();
      assertConfigured(`${table}.get`);
      const { data, error } = await chemflowSupabase
        .from(table)
        .select('*')
        .eq('id', id)
        .maybeSingle();
      throwIfError(error, `${table}.get`);
      return presentRow(preferredTable, data);
    },

    async getByIds(ids = [], options = {}) {
      const unique = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
      if (unique.length === 0) return [];
      const table = await tableOf();
      assertConfigured(`${table}.getByIds`);
      const select = options.select || '*';
      const all = [];
      const CHUNK = 150;
      for (let i = 0; i < unique.length; i += CHUNK) {
        const slice = unique.slice(i, i + CHUNK);
        let builder = chemflowSupabase
          .from(table)
          .select(select)
          .in('id', slice);
        builder = withAbort(builder, options.signal);
        const { data, error } = await builder;
        throwIfError(error, `${table}.getByIds`);
        if (Array.isArray(data)) all.push(...data);
      }
      return presentRows(preferredTable, all);
    },

    async filter(query = {}, options = {}) {
      const table = await tableOf();
      assertConfigured(`${table}.filter`);
      const select = resolveListSelect(table, options.select);
      const rows = await fetchAllPages({
        table,
        select,
        column: TABLES_WITHOUT_ID.has(table) ? 'created_at' : 'id',
        ascending: true,
        applyFilters: (builder) => {
          let next = builder;
          for (const [key, value] of Object.entries(query || {})) {
            next = next.eq(key, value);
          }
          return next;
        },
        limit: options.limit,
        signal: options.signal,
        context: `${table}.filter`,
      });
      return presentRows(preferredTable, rows);
    },

    async create(payload) {
      const table = await tableOf();
      assertConfigured(`${table}.create`);
      const { data, error } = await chemflowSupabase
        .from(table)
        .insert(payload)
        .select()
        .single();
      throwIfError(error, `${table}.create`);
      invalidateSelf();
      return presentRow(preferredTable, data);
    },

    async bulkCreate(payloads) {
      const table = await tableOf();
      assertConfigured(`${table}.bulkCreate`);
      if (!payloads || payloads.length === 0) return [];
      const { data, error } = await chemflowSupabase
        .from(table)
        .insert(payloads)
        .select();
      throwIfError(error, `${table}.bulkCreate`);
      invalidateSelf();
      return presentRows(preferredTable, data);
    },

    async update(id, payload) {
      const table = await tableOf();
      assertConfigured(`${table}.update`);
      const { data, error } = await chemflowSupabase
        .from(table)
        .update(payload)
        .eq('id', id)
        .select()
        .maybeSingle();
      throwIfError(error, `${table}.update`);
      if (!data) {
        throw new Error(
          `[ChemFlow:${table}.update] Registro não encontrado ou sem permissão para atualizar. Atualize a página ou faça login novamente.`
        );
      }
      invalidateSelf();
      return presentRow(preferredTable, data);
    },

    async bulkUpdate(records) {
      const table = await tableOf();
      assertConfigured(`${table}.bulkUpdate`);
      if (!records || records.length === 0) return [];
      const results = [];
      const CHUNK = 6;
      for (let i = 0; i < records.length; i += CHUNK) {
        const slice = records.slice(i, i + CHUNK);
        const batch = await Promise.all(
          slice.map(async ({ id, ...changes }) => {
            if (!id) return { error: { message: 'Registro sem id' } };
            const { data, error } = await chemflowSupabase
              .from(table)
              .update(changes)
              .eq('id', id)
              .select();
            if (error) return { error };
            const row = Array.isArray(data) ? data[0] : data;
            if (!row) {
              return { error: { message: `Registro não encontrado (${id})` } };
            }
            return { data: row };
          })
        );
        results.push(...batch);
      }
      results.forEach((r) => throwIfError(r.error, `${table}.bulkUpdate`));
      invalidateSelf();
      return results.map((r) => presentRow(preferredTable, r.data));
    },

    async delete(id) {
      const table = await tableOf();
      assertConfigured(`${table}.delete`);
      const { error } = await chemflowSupabase.from(table).delete().eq('id', id);
      throwIfError(error, `${table}.delete`);
      invalidateSelf();
      return true;
    },

    async deleteMany(query = {}) {
      const table = await tableOf();
      assertConfigured(`${table}.deleteMany`);
      assertBulkFilter(query, `${table}.deleteMany`);
      let builder = chemflowSupabase.from(table).delete();
      for (const [key, value] of Object.entries(query)) {
        builder = builder.eq(key, value);
      }
      const { error } = await builder;
      throwIfError(error, `${table}.deleteMany`);
      invalidateSelf();
      return true;
    },
  };
}

export const entities = {
  clientes: createEntity('01_clientes'),
  produtos: createEntity('01_cadastro_produtos'),
  /** Mestre único 01_cadastro_tanka (Ajuste 01). */
  isotanques: createEntity('01_cadastro_tanka'),
  descontaminacoes: createEntity('t_descontaminacoes'),
  entradas: createEntradaEntity(),
  estoque: createEstoqueEntity(),
  transbordos: createTransbordoEntity(),
  expedicoes: createExpedicaoEntity(),
  vasilhames: createTransbordoVasilhamesEntity(),
  estoqueAjustesManuais: createEntity('01_estoque_ajuste'),
  saidas: createEntity('t_saidas'),
  filtracoes: createEntity('t_filtracoes'),
  elementos_filtrantes: createEntity('t_elementos_filtrantes'),
  materialReservas: createEntity('t_material_reservas'),
  agendamentosCarregamento: createEntity('t_agendamentos_carregamento'),
  saidaLeituras: createEntity('t_saida_leituras'),
  validacaoLeituras: createEntity('t_validacao_leituras'),
  operadores: createEntity('01_config_operadores'),
  saidaDestinos: createEntity('01_config_destinos'),
  justificativasAtraso: createEntity('01_config_atraso'),
  misturadores: createEntity('01_config_misturadores'),
  etiquetaConfigs: createEntity('01_config_etiquetas'),
  checklistExpedicaoItens: createEntity('t_checklist_expedicao_itens'),
  checklistExpedicaoConfig: createEntity('t_checklist_expedicao_config'),
  checklistExpedicaoValidadeDestinos: createEntity('t_checklist_expedicao_validade_destinos'),
};
