// Supabase REST API client — v6 (explicit import+export to break Vite cache)
import { uploadFileToSupabase, getSignedFileUrl } from '@industrializacao/api/storage';
import { emitEntityChange } from '@industrializacao/lib/entityEvents';

export { uploadFileToSupabase, getSignedFileUrl };
import { getSessionId } from '@industrializacao/api/rpcClient';
import { rateLimitedFetch } from '@industrializacao/lib/rateLimitedFetch';
import { HttpError, parseRetryAfterHeader } from '@industrializacao/lib/HttpError';
import { withCache, invalidate } from '@industrializacao/lib/queryCache';
import { getCacheTtlForEntity } from '@industrializacao/lib/rateLimitConfig';
import { toast } from '@shared/components/ui/use-toast';
import { assertBulkFilter } from '@shared/lib/bulkFilter';
import { createMateriaPrimaEntity } from '@transbordo/services/estoqueProdutos';
import {
  createIndContainerEntity,
  createIndContainerOriginEntity,
} from '@shared/services/vasilhames';
import {
  createIndTransferUnifiedEntity,
  createExpedicaoEntity,
} from '@shared/services/transbordos';

const supabaseUrl = 'https://cpzibnwytukcgxeamfhp.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNwemlibnd5dHVrY2d4ZWFtZmhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE3NTcyMjksImV4cCI6MjA5NzMzMzIyOX0.28Y66Ba_u1GyQNnDpsdPXLiGHvcn_BkjGOyHsBPSqR0';
const restUrl = `${supabaseUrl}/rest/v1`;

export { supabaseUrl, supabaseAnonKey };
export { getSessionId } from '@industrializacao/api/rpcClient';

const getHeaders = (extra = {}) => {
  const sessionId = getSessionId();
  return {
    'apikey': supabaseAnonKey,
    'Authorization': `Bearer ${supabaseAnonKey}`,
    'Content-Type': 'application/json',
    ...(sessionId ? { 'x-session-id': sessionId } : {}),
    ...extra,
  };
};

const noCacheFetch = { cache: 'no-store' };

const entityTableMap = {
  Usuario: 'ind_lista_usuarios',
  Perfil: 'perfis',
  PerfilPermissao: 'perfil_permissoes',
  Production: '01_lista_producoes',
  RawMaterialStock: '01_estoque_produtos',
  // Mestre único 01_cadastro_tanka (Ajuste 01).
  Tank: '01_cadastro_tanka',
  // Tabelas unificadas 01_transbordos (Transbordo + Ind) e 01_expedicao (Expedições).
  Transfer: '01_transbordos',
  Expedicao: '01_expedicao',
  // Tabela unificada de vasilhames (Industrialização + Transbordo + composição JSONB).
  Container: '01_vasilhames',
  ContainerOrigin: '01_vasilhames',
  // Ajuste 01; resolvePhysicalTable faz fallback transitório.
  Order: '01_cadastro_pedidos_ind',
  // Ajuste 01; resolvePhysicalTable faz fallback transitório.
  Recipe: '01_receitas',
  // Pós-053: 1 linha por análise; a tela agrupa por resultado_id.
  // Ajuste 01; resolvePhysicalTable faz fallback transitório.
  QualityResult: '01_resultados_cq',
  // Ajuste 01; resolvePhysicalTable faz fallback transitório.
  QualityTest: '01_cadastro_analises',
  // Ajuste 01; resolvePhysicalTable faz fallback transitório.
  QualityAnalysis: '01_cadastro_analises_metodologia',
  // Pós-058: 1 linha por produto; a tela agrupa por inventario_id.
  // resolvePhysicalTable faz fallback para ind_lista_inventario.
  Inventory: 'inventario',
  StockMovement: 'ind_retornos_perdas',
  // Ajuste 01; resolvePhysicalTable faz fallback transitório.
  LabEquipment: '01_cadastro_equipamentoslab',
  ProductionChecklist: '01_checklist_op',
};
export { entityTableMap };

const parseSort = (sort) => {
  if (!sort) return null;
  const desc = sort.startsWith('-');
  const column = desc ? sort.slice(1) : sort;
  return { column, ascending: !desc };
};

const applyFilters = (params, queryObj) => {
  if (!queryObj) return params;
  Object.entries(queryObj).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    if (typeof value === 'object' && !Array.isArray(value)) {
      if (value.$neq !== undefined) params.set(key, `neq.${value.$neq}`);
      else if (Array.isArray(value.$in) && value.$in.length) {
        params.set(key, `in.(${value.$in.join(',')})`);
      } else if (Array.isArray(value.$notIn) && value.$notIn.length) {
        params.set(key, `not.in.(${value.$notIn.join(',')})`);
      } else if (value.$gte !== undefined) params.set(key, `gte.${value.$gte}`);
      else if (value.$lte !== undefined) params.set(key, `lte.${value.$lte}`);
      else if (value.$ilike !== undefined) params.set(key, `ilike.*${value.$ilike}*`);
    } else {
      params.set(key, `eq.${value}`);
    }
  });
  return params;
};

const tableColumnsCache = {};
// Descoberta de colunas é resolvida sob demanda. Este mapa garante que chamadas
// concorrentes para a mesma tabela compartilhem uma única requisição.
const tableColumnsInFlight = new Map();

/** Fallbacks durante rollout da migration 046 (rename de tabelas). */
const TABLE_FALLBACKS = {
  '01_receitas': ['01_receitas', 'receitas', 'ind_lista_receitas'],
  '01_cadastro_analises': ['01_cadastro_analises', 'cadastro_analises', 'ind_cq_esp_tec'],
  '01_cadastro_analises_metodologia': ['01_cadastro_analises_metodologia', 'cadastro_analises_metodologia', 'ind_lista_ensaios'],
  '01_resultados_cq': ['01_resultados_cq', 'resultados_cq', 'ind_cq_resultados'],
  '01_cadastro_equipamentoslab': ['01_cadastro_equipamentoslab', 'cadastro_equipamentolab', 'ind_lista_equipamentoslab'],
  '01_cadastro_pedidos_ind': ['01_cadastro_pedidos_ind', 'cadastro_pedidos_ind', 'ind_lista_pedidos'],
  '01_estoque_produtos': ['01_estoque_produtos'],
  inventario: ['inventario', 'ind_lista_inventario'],
  '01_cadastro_produtos': ['01_cadastro_produtos', 'cadastro_produtos', 't_produtos'],
  // Ajuste 01: mestre único com fallback transitório durante rollout.
  '01_cadastro_tanka': ['01_cadastro_tanka', 'cadastro_tanka'],
};
const physicalTableCache = new Map();
const physicalTableInFlight = new Map();

const probeTableExists = async (tableName) => {
  try {
    const resp = await rateLimitedFetch(
      `${restUrl}/${tableName}?select=id&limit=1`,
      { headers: getHeaders(), ...noCacheFetch },
      { kind: 'read' }
    );
    return resp.ok || resp.status === 206;
  } catch {
    return false;
  }
};

export const resolvePhysicalTable = async (preferredName) => {
  if (physicalTableCache.has(preferredName)) {
    return physicalTableCache.get(preferredName);
  }
  const pending = physicalTableInFlight.get(preferredName);
  if (pending) return pending;

  const request = (async () => {
    const candidates = TABLE_FALLBACKS[preferredName] || [preferredName];
    // Sem fallback não há necessidade de sonda HTTP na inicialização
    if (candidates.length === 1) {
      physicalTableCache.set(preferredName, candidates[0]);
      return candidates[0];
    }
    for (const name of candidates) {
      if (await probeTableExists(name)) {
        physicalTableCache.set(preferredName, name);
        return name;
      }
    }
    physicalTableCache.set(preferredName, preferredName);
    return preferredName;
  })().finally(() => {
    physicalTableInFlight.delete(preferredName);
  });

  physicalTableInFlight.set(preferredName, request);
  return request;
};

export const getEntityTableName = async (entityName) => {
  const preferred = entityTableMap[entityName];
  if (!preferred) return null;
  return resolvePhysicalTable(preferred);
};

const getTableColumns = async (tableName) => {
  if (tableColumnsCache[tableName]) return tableColumnsCache[tableName];
  const pending = tableColumnsInFlight.get(tableName);
  if (pending) return pending;
  const request = fetchTableColumns(tableName).finally(() => {
    tableColumnsInFlight.delete(tableName);
  });
  tableColumnsInFlight.set(tableName, request);
  return request;
};

const invalidateTableColumns = (tableName) => {
  delete tableColumnsCache[tableName];
  tableColumnsInFlight.delete(tableName);
};

/**
 * Colunas permitidas em SELECT para tabelas sensíveis.
 * - `senha` (texto) é liberada para a tela Usuários (Mostrar Senhas), restrita por RLS/admin.
 * - `senha_hash` NUNCA entra no SELECT.
 */
const DEFAULT_SAFE_SELECT = Object.freeze({
  ind_lista_usuarios:
    'id,created_date,updated_date,created_by_id,nome_completo,usuario,senha,nivel_acesso,status,cargo,tipo,cliente,criado_por,preferred_language,perfil_id',
});

/** Colunas write-only permitidas em POST/PATCH além do SELECT seguro (ex.: fallback se select omitir senha). */
const WRITE_ONLY_COLUMNS = Object.freeze({
  ind_lista_usuarios: ['senha'],
});

const defaultSelectFor = (tableName, explicitSelect) => {
  if (explicitSelect && explicitSelect !== '*') return explicitSelect;
  return DEFAULT_SAFE_SELECT[tableName] || '*';
};

const fetchTableColumns = async (tableName) => {
  try {
    const safeSel = defaultSelectFor(tableName);
    const rowResp = await rateLimitedFetch(`${restUrl}/${tableName}?select=${encodeURIComponent(safeSel)}&limit=1`, { headers: getHeaders(), ...noCacheFetch }, { kind: 'read' });
    if (rowResp.ok) {
      const rowData = await rowResp.json();
      if (rowData && rowData.length > 0) {
        const extra = WRITE_ONLY_COLUMNS[tableName] || [];
        const cols = [...new Set([...Object.keys(rowData[0]), ...extra])];
        tableColumnsCache[tableName] = cols;
        return cols;
      }
    }
  } catch (_e) { /* fall through */ }
  tableColumnsCache[tableName] = null;
  return null;
};

const filterKnownColumns = (data, columns) => {
  if (!columns) return data;
  const filtered = {};
  for (const [key, value] of Object.entries(data)) {
    if (columns.includes(key)) filtered[key] = value;
  }
  return filtered;
};

const REGISTRO_NAO_GRAVADO =
  'Registro não encontrado ou sem permissão para alterar. Nada foi gravado. Atualize a página e tente novamente.';

/** Linha confirmada pelo banco; zero linhas significa que nada foi gravado. */
const requireUpdatedRow = (data) => {
  if (!Array.isArray(data) || data.length === 0) throw new Error(REGISTRO_NAO_GRAVADO);
  return data[0];
};

/**
 * Bancos com migração pendente recusam colunas novas. Remove só a coluna que o
 * banco apontou como inexistente; qualquer outro erro volta para quem chamou.
 * @returns {object|null} corpo sem a coluna, ou null quando não é esse o caso
 */
const bodyWithoutMissingColumns = (body, errText, tableName) => {
  const isMissingColumn =
    errText.includes('PGRST204') || /column .* does not exist/i.test(errText);
  if (!isMissingColumn) return null;
  const removed = Object.keys(body).filter(
    (k) => errText.includes(`'${k}'`) || errText.includes(`"${k}"`) || errText.includes(`\\"${k}\\"`)
  );
  if (removed.length === 0) return null;
  const safeBody = Object.fromEntries(
    Object.entries(body).filter(([k]) => !removed.includes(k))
  );
  if (Object.keys(safeBody).length === 0) return null;
  console.error(`[${tableName}] Colunas inexistentes no banco, não gravadas:`, removed);
  return { safeBody, removed };
};

const notifyDroppedColumns = (removed) => {
  toast({
    title: 'Parte dos dados não foi gravada',
    description: `O banco não possui o(s) campo(s): ${removed.join(', ')}. Avise o administrador.`,
    variant: 'destructive',
  });
};

const cleanData = (data) => {
  const cleaned = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === '') {
      cleaned[key] = null;
    } else if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
      cleaned[key] = JSON.stringify(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
};

/** Tables introduced by later migrations — list/filter must not break core flows if absent. */
const OPTIONAL_TABLES = new Set();

const isMissingTableError = (code, msg) => {
  const m = String(msg || '');
  return code === 'PGRST205'
    || m.includes('schema cache')
    || /Could not find the (table|relation)/i.test(m);
};

const handleResponse = async (resp, { allowMissingTable = false } = {}) => {
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    let code = null;
    try {
      const body = await resp.json();
      msg = body.message || body.error || msg;
      code = body.code || null;
    } catch (_e) { /* ignore */ }
    if (allowMissingTable && isMissingTableError(code, msg)) return [];
    throw new HttpError(resp.status, msg, { code, retryAfterSec: parseRetryAfterHeader(resp) });
  }
  const text = await resp.text();
  if (!text) return [];
  try { return JSON.parse(text); } catch { return []; }
};

const createEntity = (entityName, preferredTableName) => {
  const cacheTtl = getCacheTtlForEntity(entityName);
  const tableOf = async () => resolvePhysicalTable(preferredTableName);

  return {
  list: async (sort, limit, options = {}) => {
    const tableName = await tableOf();
    const params = new URLSearchParams();
    const select = defaultSelectFor(tableName, options.select);
    params.set('select', select);
    const sortInfo = parseSort(sort);
    if (sortInfo) params.set('order', `${sortInfo.column}.${sortInfo.ascending ? 'asc' : 'desc'}`);
    if (limit) params.set('limit', String(limit));
    if (Number.isFinite(options.offset) && options.offset > 0) {
      params.set('offset', String(options.offset));
    }
    const cacheKey = `${entityName}:list:${sort || ''}:${limit || ''}:${options.offset || 0}:${select}`;
    return withCache(cacheKey, cacheTtl, async () => {
      const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, { headers: getHeaders(), ...noCacheFetch }, { kind: 'read' });
      return handleResponse(resp, { allowMissingTable: OPTIONAL_TABLES.has(preferredTableName) });
    });
  },
  /** Listagem paginada (from/to inclusivo PostgREST via Range header). */
  listPage: async ({
    sort,
    page = 1,
    pageSize = 50,
    select = '*',
    filters = {},
    ilike = {},
  } = {}) => {
    const tableName = await tableOf();
    const size = Math.min(200, Math.max(1, Number(pageSize) || 50));
    const p = Math.max(1, Number(page) || 1);
    const from = (p - 1) * size;
    const to = from + size - 1;
    const params = new URLSearchParams();
    params.set('select', defaultSelectFor(tableName, select));
    applyFilters(params, filters);
    Object.entries(ilike || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return;
      params.set(key, `ilike.*${value}*`);
    });
    const sortInfo = parseSort(sort);
    if (sortInfo) params.set('order', `${sortInfo.column}.${sortInfo.ascending ? 'asc' : 'desc'}`);
    const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
      headers: getHeaders({
        Range: `${from}-${to}`,
        Prefer: 'count=exact',
      }),
      ...noCacheFetch,
    }, { kind: 'read' });
    const rows = await handleResponse(resp, { allowMissingTable: OPTIONAL_TABLES.has(preferredTableName) });
    const contentRange = resp.headers.get('content-range') || '';
    const totalMatch = contentRange.match(/\/(\d+|\*)/);
    const total = totalMatch && totalMatch[1] !== '*' ? Number(totalMatch[1]) : null;
    return { rows: rows || [], page: p, pageSize: size, total };
  },
  filter: async (queryObj, sort, limit, options = {}) => {
    const tableName = await tableOf();
    const params = new URLSearchParams();
    const select = defaultSelectFor(tableName, options.select);
    params.set('select', select);
    applyFilters(params, queryObj);
    const sortInfo = parseSort(sort);
    if (sortInfo) params.set('order', `${sortInfo.column}.${sortInfo.ascending ? 'asc' : 'desc'}`);
    if (limit) params.set('limit', String(limit));
    const cacheKey = `${entityName}:filter:${JSON.stringify(queryObj || {})}:${sort || ''}:${limit || ''}:${select}`;
    return withCache(cacheKey, cacheTtl, async () => {
      const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, { headers: getHeaders(), ...noCacheFetch }, { kind: 'read' });
      return handleResponse(resp, { allowMissingTable: OPTIONAL_TABLES.has(preferredTableName) });
    });
  },
  get: async (id) => {
    const tableName = await tableOf();
    const params = new URLSearchParams();
    params.set('select', defaultSelectFor(tableName));
    params.set('id', `eq.${id}`);
    const cacheKey = `${entityName}:get:${id}`;
    return withCache(cacheKey, cacheTtl, async () => {
      const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, { headers: getHeaders(), ...noCacheFetch }, { kind: 'read' });
      const data = await handleResponse(resp, { allowMissingTable: OPTIONAL_TABLES.has(preferredTableName) });
      if (!data || data.length === 0) throw new Error('Registro não encontrado');
      return data[0];
    });
  },
  getByIds: async (ids = [], options = {}) => {
    const unique = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
    if (unique.length === 0) return [];
    const tableName = await tableOf();
    const select = defaultSelectFor(tableName, options.select);
    const all = [];
    const CHUNK = 150;
    for (let i = 0; i < unique.length; i += CHUNK) {
      const slice = unique.slice(i, i + CHUNK);
      const params = new URLSearchParams();
      params.set('select', select);
      params.set('id', `in.(${slice.join(',')})`);
      const cacheKey = `${entityName}:getByIds:${select}:${slice.join(',')}`;
      const batch = await withCache(cacheKey, cacheTtl, async () => {
        const resp = await rateLimitedFetch(
          `${restUrl}/${tableName}?${params.toString()}`,
          { headers: getHeaders(), ...noCacheFetch },
          { kind: 'read' }
        );
        return handleResponse(resp, { allowMissingTable: OPTIONAL_TABLES.has(preferredTableName) });
      });
      if (Array.isArray(batch)) all.push(...batch);
    }
    return all;
  },
  create: async (itemData) => {
    const tableName = await tableOf();
    const cols = await getTableColumns(tableName);
    const body = cleanData(filterKnownColumns(itemData, cols));
    const safeSel = DEFAULT_SAFE_SELECT[tableName];
    const createUrl = safeSel
      ? `${restUrl}/${tableName}?select=${encodeURIComponent(safeSel)}`
      : `${restUrl}/${tableName}`;
    const resp = await rateLimitedFetch(createUrl, {
      method: 'POST',
      headers: getHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(body),
    }, { kind: 'write' });
    if (!resp.ok) {
      const errText = await resp.text();
      const reduced = bodyWithoutMissingColumns(body, errText, tableName);
      if (reduced) {
        const { safeBody, removed } = reduced;
        invalidateTableColumns(tableName);
        const retry = await rateLimitedFetch(createUrl, {
          method: 'POST',
          headers: getHeaders({ 'Prefer': 'return=representation' }),
          body: JSON.stringify(safeBody),
        }, { kind: 'write' });
        const data = await handleResponse(retry);
        notifyDroppedColumns(removed);
        invalidate(entityName);
        if (data[0]) emitEntityChange(entityName, { eventType: 'INSERT', new: data[0], old: null });
        return data[0];
      }
      throw new HttpError(resp.status, errText, { retryAfterSec: parseRetryAfterHeader(resp) });
    }
    const data = await handleResponse(resp);
    invalidate(entityName);
    if (data[0]) emitEntityChange(entityName, { eventType: 'INSERT', new: data[0], old: null });
    return data[0];
  },
  update: async (id, itemData) => {
    const tableName = await tableOf();
    const hasComplex = Object.values(itemData).some(v => Array.isArray(v) || (typeof v === 'object' && v !== null));
    let body;
    if (hasComplex) {
      const cols = await getTableColumns(tableName);
      body = cleanData(filterKnownColumns(itemData, cols));
    } else {
      body = cleanData(itemData);
    }
    const params = new URLSearchParams();
    params.set('id', `eq.${id}`);
    if (DEFAULT_SAFE_SELECT[tableName]) {
      params.set('select', DEFAULT_SAFE_SELECT[tableName]);
    }
    const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
      method: 'PATCH',
      headers: getHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(body),
    }, { kind: 'write' });
    if (!resp.ok) {
      const errText = await resp.text();
      const reduced = bodyWithoutMissingColumns(body, errText, tableName);
      if (reduced) {
        const { safeBody, removed } = reduced;
        invalidateTableColumns(tableName);
        const retry = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
          method: 'PATCH',
          headers: getHeaders({ 'Prefer': 'return=representation' }),
          body: JSON.stringify(safeBody),
        }, { kind: 'write' });
        const updated = requireUpdatedRow(await handleResponse(retry));
        notifyDroppedColumns(removed);
        invalidate(entityName);
        emitEntityChange(entityName, { eventType: 'UPDATE', new: updated, old: null });
        return updated;
      }
      throw new HttpError(resp.status, errText, { retryAfterSec: parseRetryAfterHeader(resp) });
    }
    const updated = requireUpdatedRow(await handleResponse(resp));
    invalidate(entityName);
    emitEntityChange(entityName, { eventType: 'UPDATE', new: updated, old: null });
    return updated;
  },
  delete: async (id) => {
    const tableName = await tableOf();
    const params = new URLSearchParams();
    params.set('id', `eq.${id}`);
    const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
      method: 'DELETE',
      headers: getHeaders({ 'Prefer': 'return=representation' }),
    }, { kind: 'write' });
    const data = await handleResponse(resp);
    if (!data || data.length === 0) {
      // Já excluído por outro usuário: resultado igual ao pedido. Ainda existe: foi recusado.
      const check = await rateLimitedFetch(
        `${restUrl}/${tableName}?select=id&id=eq.${encodeURIComponent(id)}`,
        { headers: getHeaders(), ...noCacheFetch },
        { kind: 'read' }
      );
      const remaining = await handleResponse(check);
      if (remaining?.length > 0) {
        throw new Error('O registro não foi excluído: sem permissão ou bloqueado pelo banco.');
      }
    }
    const old = (data && data[0]) || { id };
    invalidate(entityName);
    emitEntityChange(entityName, { eventType: 'DELETE', new: null, old });
    return true;
  },
  bulkCreate: async (dataArray) => {
    const tableName = await tableOf();
    const cols = await getTableColumns(tableName);
    const resp = await rateLimitedFetch(`${restUrl}/${tableName}`, {
      method: 'POST',
      headers: getHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(dataArray.map(d => cleanData(filterKnownColumns(d, cols)))),
    }, { kind: 'write' });
    const data = await handleResponse(resp);
    invalidate(entityName);
    data.forEach((record) => emitEntityChange(entityName, { eventType: 'INSERT', new: record, old: null }));
    return data;
  },
  bulkUpdate: async (items) => {
    const tableName = await tableOf();
    const cols = await getTableColumns(tableName);
    const results = [];
    const CHUNK = 6;
    for (let i = 0; i < (items || []).length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = await Promise.all(
        slice.map(async (item) => {
          const { id, ...updates } = item;
          const params = new URLSearchParams();
          params.set('id', `eq.${id}`);
          const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
            method: 'PATCH',
            headers: getHeaders({ 'Prefer': 'return=representation' }),
            body: JSON.stringify(cleanData(filterKnownColumns(updates, cols))),
          }, { kind: 'write' });
          const data = await handleResponse(resp);
          return requireUpdatedRow(data);
        })
      );
      for (const row of batch) {
        if (row) {
          results.push(row);
          emitEntityChange(entityName, { eventType: 'UPDATE', new: row, old: null });
        }
      }
    }
    invalidate(entityName);
    return results;
  },
  updateMany: async (queryObj, update) => {
    assertBulkFilter(queryObj, `${entityName}.updateMany`);
    const tableName = await tableOf();
    const cols = await getTableColumns(tableName);
    const updates = update.$set || update;
    // Filtro direto no PATCH: uma única gravação, sem o corte de linhas da pré-leitura.
    const params = new URLSearchParams();
    params.set('select', 'id');
    applyFilters(params, queryObj);
    const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
      method: 'PATCH',
      headers: getHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(cleanData(filterKnownColumns(updates, cols))),
    }, { kind: 'write' });
    const data = await handleResponse(resp);
    invalidate(entityName);
    emitEntityChange(entityName, { eventType: 'REFRESH' });
    return { modified: data?.length || 0, has_more: false };
  },
  deleteMany: async (queryObj) => {
    assertBulkFilter(queryObj, `${entityName}.deleteMany`);
    const tableName = await tableOf();
    const params = new URLSearchParams();
    applyFilters(params, queryObj);
    const resp = await rateLimitedFetch(`${restUrl}/${tableName}?${params.toString()}`, {
      method: 'DELETE',
      headers: getHeaders({ 'Prefer': 'return=representation' }),
    }, { kind: 'write' });
    const data = await handleResponse(resp);
    invalidate(entityName);
    if (data && data.length > 0) {
      data.forEach((record) => emitEntityChange(entityName, { eventType: 'DELETE', new: null, old: record }));
    } else {
      emitEntityChange(entityName, { eventType: 'REFRESH' });
    }
    return [];
  },
  subscribe: () => () => {},
  schema: () => ({ properties: {} }),
  };
};

function wrappedCustomEntity(entityName, api) {
  const touch = (eventType, record, old) => {
    invalidate(entityName);
    emitEntityChange(entityName, { eventType, new: record || null, old: old || null });
  };
  return {
    list: (...args) => api.list(...args),
    ...(api.listPage ? { listPage: (...args) => api.listPage(...args) } : {}),
    filter: (...args) => api.filter(...args),
    get: (...args) => api.get(...args),
    ...(api.getByIds ? { getByIds: (...args) => api.getByIds(...args) } : {}),
    create: async (payload) => {
      const row = await api.create(payload);
      touch('INSERT', row);
      return row;
    },
    update: async (id, payload) => {
      const row = await api.update(id, payload);
      touch('UPDATE', row);
      return row;
    },
    delete: async (id) => {
      const ok = await api.delete(id);
      touch('DELETE', null, { id });
      return ok;
    },
    ...(api.bulkCreate
      ? {
          bulkCreate: async (rows) => {
            const created = await api.bulkCreate(rows);
            created.forEach((row) => touch('INSERT', row));
            return created;
          },
        }
      : {}),
    ...(api.bulkUpdate
      ? {
          bulkUpdate: async (rows) => {
            const updated = await api.bulkUpdate(rows);
            updated.forEach((row) => touch('UPDATE', row));
            return updated;
          },
        }
      : {}),
    ...(api.updateMany
      ? {
          updateMany: async (query, patch) => {
            const result = await api.updateMany(query, patch);
            touch('REFRESH');
            return result;
          },
        }
      : {}),
    deleteMany: async (query) => {
      const result = await api.deleteMany(query);
      touch('REFRESH');
      return result;
    },
    subscribe: api.subscribe,
    schema: api.schema,
  };
}

function materiaPrimaEntity(entityName) {
  return wrappedCustomEntity(entityName, createMateriaPrimaEntity());
}

export const createSupabaseEntities = () => {
  const entities = {};
  Object.entries(entityTableMap).forEach(([entityName, tableName]) => {
    // As colunas são descobertas na primeira escrita que precisar delas (getTableColumns),
    // e não no boot — evita 22 requisições antes do primeiro render.
    if (entityName === 'RawMaterialStock') {
      entities[entityName] = materiaPrimaEntity(entityName);
    } else if (entityName === 'Container') {
      entities[entityName] = wrappedCustomEntity(entityName, createIndContainerEntity());
    } else if (entityName === 'ContainerOrigin') {
      entities[entityName] = wrappedCustomEntity(entityName, createIndContainerOriginEntity());
    } else if (entityName === 'Transfer') {
      entities[entityName] = wrappedCustomEntity(entityName, createIndTransferUnifiedEntity());
    } else if (entityName === 'Expedicao') {
      entities[entityName] = wrappedCustomEntity(entityName, createExpedicaoEntity());
    } else {
      entities[entityName] = createEntity(entityName, tableName);
    }
  });
  return entities;
};