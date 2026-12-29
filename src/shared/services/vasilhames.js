/**
 * Serviço unificado de acesso à tabela `01_vasilhames`.
 *
 * Centraliza todos os registros de vasilhames dos módulos:
 *   - Industrialização (`origem = 'INDUSTRIALIZACAO'`, incluindo composição JSONB)
 *   - Transbordo / ChemFlow (`origem = 'TRANSBORDO'`)
 *
 * Substitui operacionalmente `t_vasilhames`, `ind_lista_vasilhames` e
 * `ind_composicao_vasilhame`.
 */
import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { clampPageSize, pageRange } from '@shared/lib/pagination';
import { fetchPagedRanges } from '@shared/lib/fetchPagedRanges';
import { assertBulkFilter } from '@shared/lib/bulkFilter';
import {
  VASILHAMES_TABLE,
  VASILHAME_ORIGEM,
  VASILHAMES_SELECT_ALL,
  DB_COLUMN_SET,
  IND_TO_DB_FIELD,
  nullIfEmpty,
  ensureArray,
  presentComposicaoItem as mapComposicaoItem,
  toDbComposicaoItem,
  presentTransbordoVasilhame,
  toDbTransbordoPayload,
  presentIndContainer as mapIndContainer,
  toDbIndContainerPayload,
  normalizeContainerRealtimePayload as mapContainerRealtimePayload,
  normalizeContainerOriginRealtimePayload,
  degradeFiltracaoOmitidaSelect,
} from './vasilhamesMappers';
import { isCabecalhoHistoricoValidacao } from './validacaoUnificadaRules';

function semCabecalhoHistorico(rows) {
  return (rows || []).filter((row) => !isCabecalhoHistoricoValidacao(row));
}

export {
  VASILHAMES_TABLE,
  VASILHAME_ORIGEM,
  VASILHAMES_SELECT_ALL,
  toDbComposicaoItem,
  presentTransbordoVasilhame,
  normalizeContainerOriginRealtimePayload,
};

function isMissingFiltracaoOmitidaColumn(error) {
  return /filtracao_omitida/i.test(String(error?.message || ''));
}

function resolveVasilhamesSelect(select) {
  const requested = select || VASILHAMES_SELECT_ALL;
  if (
    typeof requested === 'string' &&
    requested.includes('filtracao_omitida') &&
    VASILHAMES_SELECT_ALL &&
    !VASILHAMES_SELECT_ALL.includes('filtracao_omitida')
  ) {
    return requested.replace(/,?filtracao_omitida/, '');
  }
  return requested;
}

function maybeDegradeFiltracaoOmitidaSelect(error) {
  if (!isMissingFiltracaoOmitidaColumn(error)) return false;
  degradeFiltracaoOmitidaSelect();
  return true;
}

/** Select com retry automático se a coluna filtracao_omitida ainda não existir. */
async function selectQueryWithFallback(buildQuery, context) {
  let result = await buildQuery(resolveVasilhamesSelect(VASILHAMES_SELECT_ALL));
  if (result.error && maybeDegradeFiltracaoOmitidaSelect(result.error)) {
    result = await buildQuery(resolveVasilhamesSelect(VASILHAMES_SELECT_ALL));
  }
  throwIfError(result.error, context);
  return result.data;
}

const LIST_BATCH_SIZE = 500;
const LIST_HARD_CAP = 20000;

/** Mapa interno originId -> vasilhameId para update/delete O(1) em composicao JSONB. */
const originContainerCache = new Map();

function registerOriginContainer(originId, containerId) {
  if (originId && containerId) {
    originContainerCache.set(String(originId), String(containerId));
  }
}

export function presentComposicaoItem(item, containerId) {
  return mapComposicaoItem(item, containerId, registerOriginContainer);
}

export function presentIndContainer(row) {
  return mapIndContainer(row, registerOriginContainer);
}

export function normalizeContainerRealtimePayload(payload) {
  return mapContainerRealtimePayload(payload, registerOriginContainer);
}

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[01_vasilhames:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function throwIfError(error, context) {
  if (error) {
    throw new Error(`[01_vasilhames:${context}] ${error.message || 'Erro no Supabase'}`);
  }
}

function normalizeSortField(sort, mapFn) {
  if (!sort) return { column: 'created_at', ascending: false };
  const ascending = !sort.startsWith('-');
  const raw = sort.replace(/^-/, '');
  const mapped = mapFn ? mapFn(raw) : raw;
  const column =
    mapped === 'created_date' ? 'created_at' : mapped === 'updated_date' ? 'updated_at' : mapped;
  return { column: DB_COLUMN_SET.has(column) ? column : 'created_at', ascending };
}

function applyQueryFilters(builder, query, mapKey) {
  if (!query || typeof query !== 'object') return builder;
  let b = builder;
  for (const [rawKey, value] of Object.entries(query)) {
    if (value === undefined) continue;
    const key = mapKey ? mapKey(rawKey) : rawKey;
    if (!key || !DB_COLUMN_SET.has(key)) continue;

    if (value === null) {
      b = b.is(key, null);
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      if (value.$neq !== undefined) b = b.neq(key, value.$neq);
      else if (Array.isArray(value.$in) && value.$in.length) b = b.in(key, value.$in);
      else if (Array.isArray(value.$notIn) && value.$notIn.length) {
        b = b.not(key, 'in', `(${value.$notIn.join(',')})`);
      } else if (value.$gte !== undefined) b = b.gte(key, value.$gte);
      else if (value.$lte !== undefined) b = b.lte(key, value.$lte);
      else if (value.$ilike !== undefined) b = b.ilike(key, `%${value.$ilike}%`);
    } else {
      b = b.eq(key, value);
    }
  }
  return b;
}

async function fetchAllPages({
  origem,
  select = VASILHAMES_SELECT_ALL,
  column = 'created_at',
  ascending = false,
  applyFilters,
  includePending = false,
  limit,
  offset = 0,
  signal,
  context,
}) {
  assertConfigured(context);
  const hardCap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LIST_HARD_CAP;
  const start = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;

  const fetchPage = async (from, size) => {
    const run = async (selectClause) => {
      let builder = chemflowSupabase
        .from(VASILHAMES_TABLE)
        .select(selectClause)
        .order(column, { ascending });
      if (origem) {
        builder = builder.eq('origem', origem);
      }
      if (!includePending) {
        builder = builder.neq('validacao', 'PENDENTE');
      }
      if (column !== 'id') {
        builder = builder.order('id', { ascending });
      }
      if (applyFilters) builder = applyFilters(builder);
      if (signal && typeof builder.abortSignal === 'function') {
        builder = builder.abortSignal(signal);
      }
      return builder.range(from, from + size - 1);
    };

    let selectClause = resolveVasilhamesSelect(select);
    let { data, error } = await run(selectClause);
    if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
      selectClause = resolveVasilhamesSelect(select);
      ({ data, error } = await run(selectClause));
    }
    throwIfError(error, context);
    return data || [];
  };

  return fetchPagedRanges(fetchPage, {
    start,
    batchSize: LIST_BATCH_SIZE,
    hardCap,
    isAborted: () => Boolean(signal?.aborted),
    onAborted: () => {
      throw new Error(`[01_vasilhames:${context}] requisição cancelada`);
    },
  });
}

// =============================================================================
// 1. Entity Transbordo (`entities.vasilhames`)
// =============================================================================

function mapTransbordoFilterKey(rawKey) {
  if (rawKey === 'origem') return 'tipo_origem_cadastro';
  if (rawKey === 'origem_modulo') return 'origem';
  if (rawKey === 'created_date') return 'created_at';
  if (rawKey === 'updated_date') return 'updated_at';
  return rawKey;
}

export function createTransbordoVasilhamesEntity() {
  const ORIGEM = VASILHAME_ORIGEM.TRANSBORDO;

  return {
    async list(sort = '-created_at', limitOrOptions = {}) {
      const options =
        typeof limitOrOptions === 'number'
          ? { limit: limitOrOptions }
          : (limitOrOptions || {});
      const { column, ascending } = normalizeSortField(sort, mapTransbordoFilterKey);
      const rows = await fetchAllPages({
        origem: ORIGEM,
        select: options.select || VASILHAMES_SELECT_ALL,
        column,
        ascending,
        limit: options.limit,
        offset: options.offset,
        signal: options.signal,
        context: 'transbordo.list',
      });
      return semCabecalhoHistorico(rows.map(presentTransbordoVasilhame));
    },

    async listPage({
      page = 1,
      pageSize = 50,
      sort = '-created_at',
      select = VASILHAMES_SELECT_ALL,
      filters = null,
      count = true,
      signal,
    } = {}) {
      assertConfigured('transbordo.listPage');
      const { column, ascending } = normalizeSortField(sort, mapTransbordoFilterKey);
      const { from, to, page: safePage, pageSize: safeSize } = pageRange(
        page,
        clampPageSize(pageSize)
      );
      const runListPage = async (selectClause) => {
        let builder = chemflowSupabase
          .from(VASILHAMES_TABLE)
          .select(selectClause, count ? { count: 'exact' } : undefined)
          .eq('origem', ORIGEM)
          .order(column, { ascending });
        if (!filters?.validacao) {
          builder = builder.neq('validacao', 'PENDENTE');
        }
        if (column !== 'id') builder = builder.order('id', { ascending });
        if (filters && typeof filters === 'object') {
          for (const [rawKey, value] of Object.entries(filters)) {
            if (value === undefined || value === '' || value === 'all') continue;
            const key = mapTransbordoFilterKey(rawKey);
            if (!DB_COLUMN_SET.has(key)) continue;
            if (value === null) builder = builder.is(key, null);
            else if (typeof value === 'object' && value.ilike) builder = builder.ilike(key, value.ilike);
            else if (typeof value === 'object' && Array.isArray(value.in)) builder = builder.in(key, value.in);
            else if (typeof value === 'object' && value.gte !== undefined) builder = builder.gte(key, value.gte);
            else if (typeof value === 'object' && value.lte !== undefined) builder = builder.lte(key, value.lte);
            else builder = builder.eq(key, value);
          }
        }
        if (signal && typeof builder.abortSignal === 'function') {
          builder = builder.abortSignal(signal);
        }
        return builder.range(from, to);
      };
      let selectClause = resolveVasilhamesSelect(select);
      let { data, error, count: total } = await runListPage(selectClause);
      if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
        selectClause = resolveVasilhamesSelect(select);
        ({ data, error, count: total } = await runListPage(selectClause));
      }
      throwIfError(error, 'transbordo.listPage');
      const rows = semCabecalhoHistorico((data || []).map(presentTransbordoVasilhame));
      return {
        rows,
        total: typeof total === 'number' ? total : rows.length,
        page: safePage,
        pageSize: safeSize,
      };
    },

    async get(id) {
      assertConfigured('transbordo.get');
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase
            .from(VASILHAMES_TABLE)
            .select(selectClause)
            .eq('id', id)
            .maybeSingle(),
        'transbordo.get'
      );
      return presentTransbordoVasilhame(data);
    },

    async getByIds(ids, { select } = {}) {
      assertConfigured('transbordo.getByIds');
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (unique.length === 0) return [];
      const out = [];
      for (let i = 0; i < unique.length; i += 200) {
        const chunk = unique.slice(i, i + 200);
        let selectClause = resolveVasilhamesSelect(select || VASILHAMES_SELECT_ALL);
        let { data, error } = await chemflowSupabase
          .from(VASILHAMES_TABLE)
          .select(selectClause)
          .in('id', chunk);
        if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
          selectClause = resolveVasilhamesSelect(select || VASILHAMES_SELECT_ALL);
          ({ data, error } = await chemflowSupabase
            .from(VASILHAMES_TABLE)
            .select(selectClause)
            .in('id', chunk));
        }
        throwIfError(error, 'transbordo.getByIds');
        out.push(...(data || []));
      }
      return out.map(presentTransbordoVasilhame);
    },

    async filter(query = {}, sort = '-created_at', limitOrOptions = {}) {
      const options =
        typeof limitOrOptions === 'number'
          ? { limit: limitOrOptions }
          : (limitOrOptions || {});
      const { column, ascending } = normalizeSortField(sort, mapTransbordoFilterKey);
      const rows = await fetchAllPages({
        origem: ORIGEM,
        select: options.select || VASILHAMES_SELECT_ALL,
        column,
        ascending,
        includePending: Boolean(options.includePending || query?.validacao),
        applyFilters: (b) => applyQueryFilters(b, query, mapTransbordoFilterKey),
        limit: options.limit,
        offset: options.offset,
        signal: options.signal,
        context: 'transbordo.filter',
      });
      return semCabecalhoHistorico(rows.map(presentTransbordoVasilhame));
    },

    async create(payload) {
      assertConfigured('transbordo.create');
      const body = toDbTransbordoPayload(payload, { isCreate: true });
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase.from(VASILHAMES_TABLE).insert(body).select(selectClause).single(),
        'transbordo.create'
      );
      return presentTransbordoVasilhame(data);
    },

    async bulkCreate(payloads) {
      assertConfigured('transbordo.bulkCreate');
      if (!payloads || payloads.length === 0) return [];
      const bodies = payloads.map((p) => toDbTransbordoPayload(p, { isCreate: true }));
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase.from(VASILHAMES_TABLE).insert(bodies).select(selectClause),
        'transbordo.bulkCreate'
      );
      return (data || []).map(presentTransbordoVasilhame);
    },

    async update(id, payload) {
      assertConfigured('transbordo.update');
      const body = toDbTransbordoPayload(payload, { isCreate: false });
      let data;
      try {
        data = await selectQueryWithFallback(
          (selectClause) =>
            chemflowSupabase
              .from(VASILHAMES_TABLE)
              .update(body)
              .eq('id', id)
              .select(selectClause)
              .single(),
          'transbordo.update'
        );
      } catch (err) {
        // Update só de filtracao_omitida sem a coluna no banco.
        if (
          body.filtracao_omitida !== undefined &&
          isMissingFiltracaoOmitidaColumn(err)
        ) {
          degradeFiltracaoOmitidaSelect();
          throw err;
        }
        throw err;
      }
      return presentTransbordoVasilhame(data);
    },

    async bulkUpdate(records) {
      assertConfigured('transbordo.bulkUpdate');
      if (!records || records.length === 0) return [];
      const results = [];
      const CHUNK = 6;
      for (let i = 0; i < records.length; i += CHUNK) {
        const slice = records.slice(i, i + CHUNK);
        const batch = await Promise.all(
          slice.map(async ({ id, ...changes }) => {
            if (!id) return { error: { message: 'Registro sem id' } };
            const body = toDbTransbordoPayload(changes, { isCreate: false });
            let selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
            let { data, error } = await chemflowSupabase
              .from(VASILHAMES_TABLE)
              .update(body)
              .eq('id', id)
              .select(selectClause);
            if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
              selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
              ({ data, error } = await chemflowSupabase
                .from(VASILHAMES_TABLE)
                .update(body)
                .eq('id', id)
                .select(selectClause));
            }
            if (error) return { error };
            const row = Array.isArray(data) ? data[0] : data;
            if (!row) return { error: { message: `Registro não encontrado (${id})` } };
            return { data: row };
          })
        );
        results.push(...batch);
      }
      results.forEach((r) => throwIfError(r.error, 'transbordo.bulkUpdate'));
      return results.map((r) => presentTransbordoVasilhame(r.data));
    },

    async delete(id) {
      assertConfigured('transbordo.delete');
      const { error } = await chemflowSupabase.from(VASILHAMES_TABLE).delete().eq('id', id);
      throwIfError(error, 'transbordo.delete');
      return true;
    },

    async deleteMany(query = {}) {
      assertConfigured('transbordo.deleteMany');
      assertBulkFilter(query, 'vasilhames.deleteMany');
      let builder = chemflowSupabase.from(VASILHAMES_TABLE).delete().eq('origem', ORIGEM);
      builder = applyQueryFilters(builder, query, mapTransbordoFilterKey);
      const { error } = await builder;
      throwIfError(error, 'transbordo.deleteMany');
      return true;
    },
  };
}

// =============================================================================
// 2. Entity Industrialização — Container (`base44.entities.Container`)
// =============================================================================

function mapIndFilterKey(rawKey) {
  return IND_TO_DB_FIELD[rawKey] || rawKey;
}

export function createIndContainerEntity() {
  const ORIGEM = VASILHAME_ORIGEM.INDUSTRIALIZACAO;

  return {
    async list(sort = '-created_date', limit = 1000) {
      const { column, ascending } = normalizeSortField(sort, mapIndFilterKey);
      const rows = await fetchAllPages({
        origem: ORIGEM,
        select: VASILHAMES_SELECT_ALL,
        column,
        ascending,
        limit: Number.isFinite(limit) && limit > 0 ? limit : 1000,
        context: 'ind.Container.list',
      });
      return rows.map(presentIndContainer);
    },

    async listPage({
      page = 1,
      pageSize = 50,
      sort = '-created_date',
      filters = null,
      count = true,
    } = {}) {
      assertConfigured('ind.Container.listPage');
      const { column, ascending } = normalizeSortField(sort, mapIndFilterKey);
      const { from, to, page: safePage, pageSize: safeSize } = pageRange(
        page,
        clampPageSize(pageSize)
      );
      const runListPage = async (selectClause) => {
        let builder = chemflowSupabase
          .from(VASILHAMES_TABLE)
          .select(selectClause, count ? { count: 'exact' } : undefined)
          .eq('origem', ORIGEM)
          .order(column, { ascending });
        if (!filters?.validacao) {
          builder = builder.neq('validacao', 'PENDENTE');
        }
        if (column !== 'id') builder = builder.order('id', { ascending });
        builder = applyQueryFilters(builder, filters, mapIndFilterKey);
        return builder.range(from, to);
      };
      let selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
      let { data, error, count: total } = await runListPage(selectClause);
      if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
        selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
        ({ data, error, count: total } = await runListPage(selectClause));
      }
      throwIfError(error, 'ind.Container.listPage');
      const rows = (data || []).map(presentIndContainer);
      return {
        rows,
        total: typeof total === 'number' ? total : rows.length,
        page: safePage,
        pageSize: safeSize,
      };
    },

    async filter(queryObj = {}, sort = '-created_date', limit = 1000) {
      const { column, ascending } = normalizeSortField(sort, mapIndFilterKey);
      const rows = await fetchAllPages({
        origem: ORIGEM,
        select: VASILHAMES_SELECT_ALL,
        column,
        ascending,
        includePending: Boolean(queryObj?.validacao),
        applyFilters: (b) => applyQueryFilters(b, queryObj, mapIndFilterKey),
        limit: Number.isFinite(limit) && limit > 0 ? limit : 1000,
        context: 'ind.Container.filter',
      });
      return rows.map(presentIndContainer);
    },

    async get(id) {
      assertConfigured('ind.Container.get');
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase
            .from(VASILHAMES_TABLE)
            .select(selectClause)
            .eq('id', id)
            .maybeSingle(),
        'ind.Container.get'
      );
      return presentIndContainer(data);
    },

    async getByIds(ids) {
      assertConfigured('ind.Container.getByIds');
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (unique.length === 0) return [];
      const out = [];
      for (let i = 0; i < unique.length; i += 200) {
        const chunk = unique.slice(i, i + 200);
        let selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
        let { data, error } = await chemflowSupabase
          .from(VASILHAMES_TABLE)
          .select(selectClause)
          .in('id', chunk);
        if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
          selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
          ({ data, error } = await chemflowSupabase
            .from(VASILHAMES_TABLE)
            .select(selectClause)
            .in('id', chunk));
        }
        throwIfError(error, 'ind.Container.getByIds');
        out.push(...(data || []));
      }
      return out.map(presentIndContainer);
    },

    async create(payload) {
      assertConfigured('ind.Container.create');
      const body = toDbIndContainerPayload(payload, { isCreate: true });
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase.from(VASILHAMES_TABLE).insert(body).select(selectClause).single(),
        'ind.Container.create'
      );
      return presentIndContainer(data);
    },

    async update(id, payload) {
      assertConfigured('ind.Container.update');
      const body = toDbIndContainerPayload(payload, { isCreate: false });
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase
            .from(VASILHAMES_TABLE)
            .update(body)
            .eq('id', id)
            .select(selectClause)
            .single(),
        'ind.Container.update'
      );
      return presentIndContainer(data);
    },

    async delete(id) {
      assertConfigured('ind.Container.delete');
      const { error } = await chemflowSupabase.from(VASILHAMES_TABLE).delete().eq('id', id);
      throwIfError(error, 'ind.Container.delete');
      return {};
    },

    async bulkCreate(dataArray) {
      assertConfigured('ind.Container.bulkCreate');
      if (!dataArray || dataArray.length === 0) return [];
      const bodies = dataArray.map((d) => toDbIndContainerPayload(d, { isCreate: true }));
      const data = await selectQueryWithFallback(
        (selectClause) =>
          chemflowSupabase.from(VASILHAMES_TABLE).insert(bodies).select(selectClause),
        'ind.Container.bulkCreate'
      );
      return (data || []).map(presentIndContainer);
    },

    async bulkUpdate(items) {
      assertConfigured('ind.Container.bulkUpdate');
      if (!items || items.length === 0) return [];
      const results = [];
      const CHUNK = 6;
      for (let i = 0; i < items.length; i += CHUNK) {
        const slice = items.slice(i, i + CHUNK);
        const batch = await Promise.all(
          slice.map(async ({ id, ...updates }) => {
            const body = toDbIndContainerPayload(updates, { isCreate: false });
            let selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
            let { data, error } = await chemflowSupabase
              .from(VASILHAMES_TABLE)
              .update(body)
              .eq('id', id)
              .select(selectClause)
              .maybeSingle();
            if (error && maybeDegradeFiltracaoOmitidaSelect(error)) {
              selectClause = resolveVasilhamesSelect(VASILHAMES_SELECT_ALL);
              ({ data, error } = await chemflowSupabase
                .from(VASILHAMES_TABLE)
                .update(body)
                .eq('id', id)
                .select(selectClause)
                .maybeSingle());
            }
            throwIfError(error, 'ind.Container.bulkUpdate');
            if (!data) throw new Error(`Vasilhame não encontrado (${id}). Nada foi gravado nele.`);
            return presentIndContainer(data);
          })
        );
        results.push(...batch.filter(Boolean));
      }
      return results;
    },

    async updateMany(queryObj, update) {
      assertConfigured('ind.Container.updateMany');
      assertBulkFilter(queryObj, 'ind.Container.updateMany');
      const matches = await this.filter(queryObj, '-created_date', LIST_HARD_CAP);
      if (!matches.length) return { modified: 0, has_more: false };
      const patch = update?.$set || update || {};
      const body = toDbIndContainerPayload(patch, { isCreate: false });
      const ids = matches.map((m) => m.id);
      const { data, error } = await chemflowSupabase
        .from(VASILHAMES_TABLE)
        .update(body)
        .in('id', ids)
        .select('id');
      throwIfError(error, 'ind.Container.updateMany');
      return { modified: data?.length || 0, has_more: false };
    },

    async deleteMany(queryObj = {}) {
      assertConfigured('ind.Container.deleteMany');
      assertBulkFilter(queryObj, 'ind.Container.deleteMany');
      let builder = chemflowSupabase.from(VASILHAMES_TABLE).delete().eq('origem', ORIGEM);
      builder = applyQueryFilters(builder, queryObj, mapIndFilterKey);
      const { error } = await builder;
      throwIfError(error, 'ind.Container.deleteMany');
      return [];
    },

    subscribe: () => () => {},
    schema: () => ({ properties: {} }),
  };
}

// =============================================================================
// 3. Entity Industrialização — ContainerOrigin (`01_vasilhames.composicao`)
//    Opera exclusivamente sobre a coluna JSONB `composicao` de `01_vasilhames`.
// =============================================================================

async function mutateComposicaoAtomic(vasilhameId, action, item = null, itemId = null) {
  assertConfigured(`composicao.${action}`);

  const { data: rpcData, error: rpcError } = await chemflowSupabase.rpc(
    'vasilhame_mutate_composicao',
    {
      p_vasilhame_id: vasilhameId,
      p_action: action,
      p_item: item,
      p_item_id: itemId,
    }
  );

  if (!rpcError) {
    return ensureArray(rpcData);
  }

  const MAX_RETRIES = 3;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const { data: row, error: readErr } = await chemflowSupabase
      .from(VASILHAMES_TABLE)
      .select('id, composicao, updated_at')
      .eq('id', vasilhameId)
      .maybeSingle();
    throwIfError(readErr, `composicao.${action}.read`);
    if (!row) return [];

    const current = ensureArray(row.composicao);
    let next;
    if (action === 'append') {
      // A RPC pode ter gravado antes de a resposta se perder.
      if (item?.id && current.some((elem) => String(elem?.id) === String(item.id))) {
        return current;
      }
      next = [...current, toDbComposicaoItem(item)];
    } else if (action === 'update') {
      const targetId = String(itemId || item?.id || '');
      next = current.map((elem) =>
        String(elem?.id || '') === targetId ? toDbComposicaoItem(item, elem) : elem
      );
    } else if (action === 'delete') {
      const targetId = String(itemId || item?.id || '');
      next = current.filter((elem) => String(elem?.id || '') !== targetId);
    } else if (action === 'clear') {
      next = [];
    } else {
      next = Array.isArray(item) ? item : [];
    }

    const { data: updated, error: writeErr } = await chemflowSupabase
      .from(VASILHAMES_TABLE)
      .update({ composicao: next })
      .eq('id', vasilhameId)
      .eq('updated_at', row.updated_at)
      .select('composicao');
    throwIfError(writeErr, `composicao.${action}.write`);
    if (updated && updated.length > 0) {
      return ensureArray(updated[0].composicao);
    }
  }

  throw new Error(`[01_vasilhames:composicao.${action}] Conflito de concorrência ao atualizar composição.`);
}

async function resolveContainerIdForOrigin(originId) {
  const key = String(originId || '');
  if (!key) return null;
  if (originContainerCache.has(key)) {
    return originContainerCache.get(key);
  }
  assertConfigured('composicao.resolveContainer');
  const { data, error } = await chemflowSupabase
    .from(VASILHAMES_TABLE)
    .select('id')
    .contains('composicao', [{ id: key }])
    .limit(1);
  throwIfError(error, 'composicao.resolveContainer');
  const containerId = data?.[0]?.id || null;
  if (containerId) originContainerCache.set(key, containerId);
  return containerId;
}

function flattenOriginsFromContainers(rows) {
  const out = [];
  for (const row of rows || []) {
    const items = ensureArray(row.composicao);
    for (const item of items) {
      const presented = presentComposicaoItem(item, row.id);
      if (presented) out.push(presented);
    }
  }
  return out;
}

export function createIndContainerOriginEntity() {
  const ORIGEM = VASILHAME_ORIGEM.INDUSTRIALIZACAO;

  return {
    async list(_sort = '-created_date', limit = 2000) {
      const rows = await fetchAllPages({
        origem: ORIGEM,
        select: 'id,composicao,created_at',
        column: 'created_at',
        ascending: false,
        limit: Number.isFinite(limit) && limit > 0 ? limit : 2000,
        context: 'ind.ContainerOrigin.list',
      });
      return flattenOriginsFromContainers(rows);
    },

    async filter(queryObj = {}, _sort = '-created_date', limit = 1000) {
      assertConfigured('ind.ContainerOrigin.filter');
      const q = queryObj || {};

      if (q.container_id && typeof q.container_id === 'string') {
        const { data, error } = await chemflowSupabase
          .from(VASILHAMES_TABLE)
          .select('id,composicao')
          .eq('id', q.container_id)
          .maybeSingle();
        throwIfError(error, 'ind.ContainerOrigin.filter.byContainer');
        if (!data) return [];
        let items = flattenOriginsFromContainers([data]);
        if (q.production_id) {
          items = items.filter((o) => String(o.production_id || '') === String(q.production_id));
        }
        if (q.op_number) {
          items = items.filter((o) => String(o.op_number || '') === String(q.op_number));
        }
        return items;
      }

      if (q.production_id && typeof q.production_id === 'string') {
        const { data, error } = await chemflowSupabase
          .from(VASILHAMES_TABLE)
          .select('id,composicao')
          .eq('origem', ORIGEM)
          .contains('composicao', [{ production_id: q.production_id }])
          .limit(limit);
        throwIfError(error, 'ind.ContainerOrigin.filter.byProduction');
        return flattenOriginsFromContainers(data).filter(
          (o) => String(o.production_id || '') === String(q.production_id)
        );
      }

      const all = await this.list('-created_date', limit);
      return all.filter((item) =>
        Object.entries(q).every(([k, v]) => {
          if (v === undefined) return true;
          return String(item[k] ?? '') === String(v ?? '');
        })
      );
    },

    async get(originId) {
      const containerId = await resolveContainerIdForOrigin(originId);
      if (!containerId) return null;
      const items = await this.filter({ container_id: containerId });
      return items.find((o) => String(o.id) === String(originId)) || null;
    },

    async create(payload) {
      const containerId = payload?.container_id;
      if (!containerId) {
        throw new Error('[01_vasilhames:ContainerOrigin.create] container_id obrigatório');
      }
      const dbItem = toDbComposicaoItem(payload);
      const nextList = await mutateComposicaoAtomic(containerId, 'append', dbItem);
      const saved =
        nextList.find((el) => String(el?.id) === String(dbItem.id)) ||
        nextList[nextList.length - 1] ||
        dbItem;
      return presentComposicaoItem(saved, containerId);
    },

    async update(originId, updates) {
      const containerId = updates?.container_id || (await resolveContainerIdForOrigin(originId));
      if (!containerId) return null;
      const patch = {};
      if (updates.volume !== undefined) patch.volume_atual = Number(updates.volume) || 0;
      if (updates.volume_atual !== undefined) patch.volume_atual = Number(updates.volume_atual) || 0;
      if (updates.initial_volume !== undefined) patch.volume_inicial = Number(updates.initial_volume) || 0;
      if (updates.volume_inicial !== undefined) patch.volume_inicial = Number(updates.volume_inicial) || 0;
      if (updates.op_number !== undefined) patch.numero_op = nullIfEmpty(updates.op_number);
      if (updates.numero_op !== undefined) patch.numero_op = nullIfEmpty(updates.numero_op);
      if (updates.lot !== undefined) patch.lote = nullIfEmpty(updates.lot);
      if (updates.lote !== undefined) patch.lote = nullIfEmpty(updates.lote);
      if (updates.production_id !== undefined) patch.production_id = nullIfEmpty(updates.production_id);
      if (updates.operator !== undefined) patch.operador = nullIfEmpty(updates.operator);
      if (updates.operador !== undefined) patch.operador = nullIfEmpty(updates.operador);

      const nextList = await mutateComposicaoAtomic(containerId, 'update', patch, String(originId));
      const saved = nextList.find((el) => String(el?.id) === String(originId));
      return saved ? presentComposicaoItem(saved, containerId) : null;
    },

    async delete(originId) {
      const containerId = await resolveContainerIdForOrigin(originId);
      if (!containerId) return {};
      await mutateComposicaoAtomic(containerId, 'delete', null, String(originId));
      originContainerCache.delete(String(originId));
      return {};
    },

    async deleteMany(queryObj = {}) {
      if (queryObj?.container_id) {
        await mutateComposicaoAtomic(queryObj.container_id, 'clear');
      }
      return [];
    },

    subscribe: () => () => {},
    schema: () => ({ properties: {} }),
  };
}
