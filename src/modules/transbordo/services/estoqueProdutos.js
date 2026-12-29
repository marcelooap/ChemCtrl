/**
 * Único acesso do aplicativo à tabela estoque_produtos.
 * Entrada, estoque de armazenagem e matéria-prima são a mesma tabela,
 * separadas por origem e pelo papel de cada tela.
 */
import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { parseDensidade } from '@transbordo/lib/format';
import { fetchPagedRanges } from '@shared/lib/fetchPagedRanges';
import { assertBulkFilter } from '@shared/lib/bulkFilter';

const TABLE = '01_estoque_produtos';

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[estoque_produtos:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function throwIfError(error, context) {
  if (error) {
    throw new Error(`[estoque_produtos:${context}] ${error.message || 'Erro no Supabase'}`);
  }
}

function nullIfEmpty(value) {
  if (value === '' || value === undefined) return null;
  return value;
}

/** Converte densidade exibida em PT-BR para numeric do Postgres. */
function densidadeForDb(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  if (!s || s === '-') return null;
  const n = parseDensidade(value);
  return Number.isFinite(n) ? n : null;
}

function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function origemCanon(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (raw === 'MATERIA_PRIMA' || raw === 'INDUSTRIALIZACAO') return 'MATERIA_PRIMA';
  if (!raw) return null;
  return 'ARMAZENAGEM';
}

function tipoRecebimentoCanon(value, embaladoFallback = false) {
  const raw = String(value || '').trim().toUpperCase();
  if (raw === 'EMBALADO' || raw === 'GRANEL' || raw === 'VASILHAME') return raw;
  if (embaladoFallback) return 'EMBALADO';
  return null;
}

export function resolveModalidadeSaldos({ origem, tipoRecebimento, vasilhameId, tankStorage, tanqueMp, saldoFinal }) {
  const total = Math.max(0, Number(saldoFinal) || 0);
  const tr = tipoRecebimentoCanon(tipoRecebimento);
  if (origemCanon(origem) === 'MATERIA_PRIMA') {
    const hasTanks = Boolean(tankStorage) || (Array.isArray(tanqueMp) && tanqueMp.length > 0);
    return hasTanks
      ? { saldo_embalado: 0, saldo_tanque: total, saldo_tanka: 0 }
      : { saldo_embalado: total, saldo_tanque: 0, saldo_tanka: 0 };
  }
  if (tr === 'EMBALADO') return { saldo_embalado: total, saldo_tanque: 0, saldo_tanka: 0 };
  if (tr === 'VASILHAME' || vasilhameId) return { saldo_embalado: 0, saldo_tanque: total, saldo_tanka: 0 };
  if (tr === 'GRANEL') return { saldo_embalado: 0, saldo_tanque: 0, saldo_tanka: total };
  return { saldo_embalado: total, saldo_tanque: 0, saldo_tanka: 0 };
}

function isSharedEntradaId(value) {
  return /^E[1-9]\d*$/.test(String(value || '').trim().toUpperCase());
}

function isMateriaPrimaRow(row) {
  return origemCanon(row?.origem) === 'MATERIA_PRIMA';
}

/** Quantidade recebida na entrada (saldo_inicial canônico). */
function receivedQty(row) {
  if (row?.saldo_inicial != null && row.saldo_inicial !== '') return row.saldo_inicial;
  // Legado pré-071 (aliases / colunas antigas ainda no payload)
  if (isMateriaPrimaRow(row) && row?.initial_stock != null && row.initial_stock !== '') {
    return row.initial_stock;
  }
  return row?.quantidade;
}

/** Resolve saldo_inicial a partir do payload (aceita aliases legados). */
function resolveSaldoInicial(payload, lote = {}) {
  const raw =
    payload?.saldo_inicial ??
    payload?.quantidade ??
    payload?.initial_stock ??
    lote?.quantidade ??
    lote?.saldo_inicial;
  return Number(raw) || 0;
}

/** Resolve saldo_final a partir do payload (aceita aliases legados). */
function resolveSaldoFinal(payload, lote = {}, fallbackInicial = 0) {
  const raw =
    payload?.saldo_final ??
    payload?.saldo_atual ??
    payload?.current_stock ??
    lote?.saldo_final ??
    lote?.saldo_atual;
  if (raw != null && raw !== '') return Number(raw) || 0;
  return fallbackInicial;
}

function loteIdentityKey(row) {
  return [
    String(row?.lote || '').trim().toLowerCase(),
    String(row?.produto_codigo || '').trim().toLowerCase(),
    String(row?.produto_nome || '').trim().toLowerCase(),
  ].join('|');
}

function findUnifiableMpRow(existing, hint) {
  const key = loteIdentityKey(hint);
  const candidates = (existing || []).filter((row) => {
    if (String(row.grupo_entrada || '').startsWith('TB')) return false;
    if (!isMateriaPrimaRow(row)) return false;
    return loteIdentityKey(row) === key;
  });
  if (candidates.length === 0 && !String(hint?.lote || '').trim()) {
    const onlyMp = (existing || []).filter(
      (row) => isMateriaPrimaRow(row) && !String(row.grupo_entrada || '').startsWith('TB')
    );
    return onlyMp.length === 1 ? onlyMp[0] : null;
  }
  return (
    candidates.find((row) => row.legacy_mp_id_text) ||
    candidates[0] ||
    null
  );
}

/**
 * Pares inválidos: linha de MP + espelho da mesma entrada/lote.
 * Vários itens de armazenagem com o mesmo lote (tanques/embalagens) não entram aqui.
 */
async function collapseMpMirrors(lines) {
  const byKey = new Map();
  for (const row of lines || []) {
    const key = loteIdentityKey(row);
    const list = byKey.get(key) || [];
    list.push(row);
    byKey.set(key, list);
  }
  const kept = [];
  for (const list of byKey.values()) {
    const mpRows = list.filter((row) => row.legacy_mp_id_text);
    const mirrors = list.filter((row) => !row.legacy_mp_id_text && isMateriaPrimaRow(row));
    if (mpRows.length !== 1 || mirrors.length === 0) {
      kept.push(...list);
      continue;
    }
    const keep = { ...mpRows[0] };
    for (const ghost of mirrors) {
      const patch = {};
      if (!keep.legacy_estoque_id && ghost.legacy_estoque_id) {
        patch.legacy_estoque_id = ghost.legacy_estoque_id;
      }
      if (!keep.vasilhame_id && ghost.vasilhame_id) {
        patch.vasilhame_id = ghost.vasilhame_id;
      }
      if (Object.keys(patch).length > 0) {
        if (ghost.legacy_estoque_id && patch.legacy_estoque_id) {
          const { error: clearError } = await chemflowSupabase
            .from(TABLE)
            .update(stamp({ legacy_estoque_id: null }))
            .eq('id', ghost.id);
          throwIfError(clearError, 'collapse.clear_estoque_id');
        }
        const { data, error } = await chemflowSupabase
          .from(TABLE)
          .update(stamp(patch))
          .eq('id', keep.id)
          .select()
          .single();
        throwIfError(error, 'collapse.keep');
        Object.assign(keep, data || patch);
      }
      const { error: deleteError } = await chemflowSupabase.from(TABLE).delete().eq('id', ghost.id);
      throwIfError(deleteError, 'collapse.delete');
    }
    kept.push(keep);
  }
  return kept;
}

function filterMpMirrorsInMemory(lines) {
  const mpKeys = new Set(
    (lines || []).filter((row) => row.legacy_mp_id_text).map(loteIdentityKey)
  );
  return (lines || []).filter((row) => {
    if (row.legacy_mp_id_text) return true;
    if (!isMateriaPrimaRow(row)) return true;
    return !mpKeys.has(loteIdentityKey(row));
  });
}

async function linesForEntrada(lines, { repair = false } = {}) {
  if (!repair) {
    return filterMpMirrorsInMemory(lines);
  }
  try {
    return await collapseMpMirrors(lines);
  } catch (err) {
    console.error('[estoque_produtos] collapse mirrors:', err);
    return filterMpMirrorsInMemory(lines);
  }
}

function mpBusinessKey(row) {
  const qty = Number(receivedQty(row)) || 0;
  return [
    String(row?.nota_fiscal || '').trim().toLowerCase(),
    loteIdentityKey(row),
    qty.toFixed(3),
  ].join('||');
}

function isUnusedMpStock(row) {
  const inicial = Number(receivedQty(row)) || 0;
  const atual = Number(row?.saldo_final) || 0;
  return Math.abs(inicial - atual) < 0.051;
}

/**
 * createGranelEntrada + createMpStockRows geravam várias entradas (E-codes distintos)
 * para o mesmo granel (retry / espelho). Remove:
 * 1) espelhos sem legacy_mp_id_text quando já há MP canônica equivalente;
 * 2) MPs canônicas extras sem consumo, mantendo a mais antiga (ou já enviada).
 */
async function purgeDuplicateMpEntradas(rows) {
  const mpLike = (rows || []).filter(
    (row) =>
      isMateriaPrimaRow(row) &&
      row.legacy_entrada_id &&
      !String(row.grupo_entrada || '').startsWith('TB')
  );
  if (mpLike.length < 2) return rows;

  const byKey = new Map();
  for (const row of mpLike) {
    const key = mpBusinessKey(row);
    const list = byKey.get(key) || [];
    list.push(row);
    byKey.set(key, list);
  }

  const deleteIds = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;

    const canons = list.filter((row) => row.legacy_mp_id_text);
    const ghosts = list.filter((row) => !row.legacy_mp_id_text);

    if (canons.length > 0) {
      for (const ghost of ghosts) deleteIds.push(ghost.id);

      if (canons.length > 1) {
        const ranked = [...canons].sort((a, b) => {
          const aSent = a.comunicacao_enviada ? 0 : 1;
          const bSent = b.comunicacao_enviada ? 0 : 1;
          if (aSent !== bSent) return aSent - bSent;
          const aUsed = isUnusedMpStock(a) ? 1 : 0;
          const bUsed = isUnusedMpStock(b) ? 1 : 0;
          if (aUsed !== bUsed) return aUsed - bUsed;
          return Number(a.id) - Number(b.id);
        });
        const keep = ranked[0];
        for (const extra of ranked.slice(1)) {
          if (!isUnusedMpStock(extra)) continue;
          if (String(extra.legacy_entrada_id) === String(keep.legacy_entrada_id)) {
            continue;
          }
          deleteIds.push(extra.id);
        }
      }
      continue;
    }

    // Só espelhos: mantém o mais antigo.
    const rankedGhosts = [...ghosts].sort((a, b) => Number(a.id) - Number(b.id));
    for (const ghost of rankedGhosts.slice(1)) deleteIds.push(ghost.id);
  }

  if (deleteIds.length === 0) return rows;

  const { error } = await chemflowSupabase.from(TABLE).delete().in('id', deleteIds);
  throwIfError(error, 'purge.duplicate_mp');

  const removed = new Set(deleteIds);
  return (rows || []).filter((row) => !removed.has(row.id));
}

async function isIdEntradaEmUsoPorOutraEntrada(code, legacyEntradaId = null) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!isSharedEntradaId(normalized)) return false;
  const existing = await fetchAll(
    (q) => q.eq('id_entrada', normalized),
    { limit: 5, includePending: true }
  );
  if (existing.length === 0) return false;
  if (!legacyEntradaId) return true;
  return existing.some(
    (row) => row.legacy_entrada_id && String(row.legacy_entrada_id) !== String(legacyEntradaId)
  );
}

async function nextEntradaId() {
  assertConfigured('next_entrada_id');
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const { data, error } = await chemflowSupabase.rpc('next_entrada_id');
    throwIfError(error, 'next_entrada_id');
    const id = String(data || '').trim().toUpperCase();
    if (!isSharedEntradaId(id)) {
      throw new Error('Não foi possível gerar o id_entrada.');
    }
    const inUse = await isIdEntradaEmUsoPorOutraEntrada(id, null);
    if (!inUse) return id;
  }
  throw new Error('Não foi possível gerar um id_entrada único.');
}

function orderOf(sort, columnMap = {}) {
  if (!sort) return { column: 'created_at', ascending: false };
  const ascending = !String(sort).startsWith('-');
  const field = String(sort).replace(/^-/, '');
  const shared = { created_date: 'created_at', updated_date: 'updated_at' };
  return { column: columnMap[field] || shared[field] || field, ascending };
}

async function fetchAll(decorate, { limit, includePending = false, select = '*' } = {}) {
  assertConfigured('select');
  const pageSize = 1000;
  const cap = Number(limit) > 0 ? Number(limit) : Number.POSITIVE_INFINITY;
  return fetchPagedRanges(
    async (from, size) => {
      let base = chemflowSupabase.from(TABLE).select(select);
      if (!includePending) {
        // `neq` no PostgREST descarta NULL. Linhas antigas sem validação
        // continuam operacionais e precisam entrar na listagem.
        base = base.or('validacao.is.null,validacao.neq.PENDENTE');
      }
      const builder = decorate(base)
        .order('id', { ascending: true })
        .range(from, from + size - 1);
      const { data, error } = await builder;
      throwIfError(error, 'select');
      return data || [];
    },
    { batchSize: pageSize, hardCap: cap }
  );
}

/**
 * `estoque.list()` e `entradas.list()` leem a mesma tabela e costumam ser disparadas juntas
 * (Entrada, Vasilhames, Transbordo, Saída). A leitura do estoque é um subconjunto da leitura
 * de entradas (origem ARMAZENAGEM + legacy_estoque_id), então requisições CONCORRENTES com a
 * mesma ordenação compartilham uma única ida ao banco. Só entra na janela quem chega enquanto
 * a primeira ainda está em voo (nunca reaproveita resultado já concluído) e as gravações
 * limpam o compartilhamento via `invalidateSharedEstoqueRows`.
 */
const SHARED_ROWS_JOIN_WINDOW_MS = 400;
const sharedRowsInFlight = new Map();

export function invalidateSharedEstoqueRows() {
  sharedRowsInFlight.clear();
}

function cloneRows(rows) {
  return typeof structuredClone === 'function'
    ? structuredClone(rows)
    : rows.map((row) => ({ ...row }));
}

function sharedRowsKey(column, ascending) {
  return `${column}|${ascending ? 'asc' : 'desc'}`;
}

/** Promise da leitura ampla em voo (cópia própria das linhas) ou null se não houver. */
function joinSharedRowsInFlight(column, ascending) {
  const hit = sharedRowsInFlight.get(sharedRowsKey(column, ascending));
  if (!hit || Date.now() - hit.startedAt >= SHARED_ROWS_JOIN_WINDOW_MS) return null;
  // Cópia própria: cada consumidor mantém seu grafo de objetos independente.
  return hit.promise.then(cloneRows);
}

async function fetchSharedRows(column, ascending) {
  const key = sharedRowsKey(column, ascending);
  const now = Date.now();
  const joined = joinSharedRowsInFlight(column, ascending);
  if (joined) return joined;
  const promise = fetchAll((q) => q.order(column, { ascending }));
  sharedRowsInFlight.set(key, { startedAt: now, promise });
  const release = () => {
    if (sharedRowsInFlight.get(key)?.promise === promise) sharedRowsInFlight.delete(key);
  };
  promise.then(release, release);
  return promise;
}

function stamp(patch) {
  const next = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) next[key] = value;
  }
  next.updated_at = new Date().toISOString();
  return next;
}

function margem(value) {
  const raw = String(value || '').trim().toLowerCase();
  return raw === 'dentro' || raw === 'fora' ? raw : null;
}

async function vasilhamesById(ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  const map = new Map();
  if (unique.length === 0) return map;
  for (let i = 0; i < unique.length; i += 200) {
    const slice = unique.slice(i, i + 200);
    const { data, error } = await chemflowSupabase
      .from('01_vasilhames')
      .select('id, placa, barril, volume, tara, peso_liquido, lacres, eslinga, gps, menor_teste, fracionado, peso_bruto')
      .in('id', slice);
    throwIfError(error, 'vasilhames');
    for (const row of data || []) map.set(row.id, row);
  }
  return map;
}

/** Campos do lote que vêm do vasilhame vinculado (t_vasilhames). */
const TANK_LOTE_FIELDS = [
  'placa', 'barril', 'volume', 'tara', 'lacres',
  'eslinga', 'gps', 'menor_teste', 'fracionado', 'peso_bruto',
];

function tankFieldsFor(tank) {
  const out = {};
  for (const field of TANK_LOTE_FIELDS) out[field] = tank?.[field] ?? null;
  return out;
}

/**
 * Preenche os campos de tanque do 1º lote a partir de um mapa de vasilhames
 * já carregado. Permite listar estoque em paralelo com vasilhames
 * (`skipTankHydration: true`) e hidratar depois, sem query extra.
 */
export function hydrateEstoqueTankFields(items, tanksById) {
  if (!(tanksById instanceof Map) || tanksById.size === 0) return items || [];
  return (items || []).map((item) => {
    const tank = item?.vasilhame_id ? tanksById.get(item.vasilhame_id) : null;
    const lote = item?.lotes?.[0];
    if (!tank || !lote) return item;
    return {
      ...item,
      lotes: [
        {
          ...lote,
          ...tankFieldsFor(tank),
          peso_liquido: lote.peso_liquido ?? tank.peso_liquido ?? null,
        },
        ...item.lotes.slice(1),
      ],
    };
  });
}

function loteFromRow(row, tank) {
  const tipoRec = tipoRecebimentoCanon(row.tipo_recebimento);
  return {
    // Identidade do registro de estoque: o número do lote pode se repetir ou mudar.
    estoque_ref_id: row.legacy_estoque_id || row.legacy_mp_id_text || null,
    produto_id: row.produto_id,
    produto_nome: row.produto_nome,
    produto_codigo: row.produto_codigo,
    nota_fiscal: row.nota_fiscal,
    lote: row.lote,
    densidade: row.densidade,
    qtd_nota: row.qtd_nota ?? receivedQty(row),
    quantidade: receivedQty(row),
    unidade_medida: row.unidade_medida,
    data_fabricacao: row.data_fabricacao,
    data_validade: row.validade_indeterminada ? null : row.data_validade,
    validade_indeterminada: Boolean(row.validade_indeterminada),
    preco_unitario: row.preco_unitario,
    tipo_recebimento: tipoRec ? tipoRec.toLowerCase() : null,
    tipo_embalagem: row.tipo_embalagem,
    embalado: tipoRec === 'EMBALADO',
    capacidade_embalagem: row.capacidade_embalagem ?? null,
    peso_liquido: row.capacidade_embalagem ?? tank?.peso_liquido ?? null,
    quantidade_embalagens: row.quantidade_embalagens,
    local_armazenagem: row.local_armazenagem || null,
    qtd_paletes: row.qtd_paletes,
    ind_mp_id: row.origem === 'MATERIA_PRIMA' ? row.legacy_mp_id_text || null : null,
    vasilhame_id: row.vasilhame_id || null,
    ...tankFieldsFor(tank),
  };
}

function parseTankEntriesField(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mergeTankEntriesFromRows(rows) {
  const byTank = new Map();
  for (const row of rows || []) {
    const entries = parseTankEntriesField(row?.tanque_mp ?? row?.tank_entries);
    if (entries.length > 0) {
      for (const entry of entries) {
        const name = String(entry?.tank_name || '').trim();
        const volume = Number(entry?.volume) || 0;
        if (!name || !(volume > 0)) continue;
        const prev = byTank.get(name) || { volume: 0, mass: 0 };
        byTank.set(name, {
          volume: prev.volume + volume,
          mass: prev.mass + (Number(entry?.mass) || 0),
        });
      }
      continue;
    }
    const legacyName = String(row?.tank_name || '').trim();
    const legacyVolume = Number(row?.tank_volume) || 0;
    if (!legacyName || !(legacyVolume > 0)) continue;
    const prev = byTank.get(legacyName) || { volume: 0, mass: 0 };
    byTank.set(legacyName, {
      volume: prev.volume + legacyVolume,
      mass: prev.mass + (Number(row?.tank_mass) || 0),
    });
  }
  return Array.from(byTank.entries()).map(([tank_name, totals]) => ({
    tank_name,
    volume: totals.volume,
    mass: totals.mass,
  }));
}

function toEstoque(row, tanks) {
  const tank = row.vasilhame_id ? tanks.get(row.vasilhame_id) : null;
  const tankEntries = parseTankEntriesField(row.tanque_mp ?? row.tank_entries);
  const tipoRec = tipoRecebimentoCanon(row.tipo_recebimento);
  const saldoBaixado = row.saldo_baixado ?? row.expedido ?? 0;
  return {
    id: row.legacy_estoque_id || row.legacy_mp_id_text,
    codigo_estoque: row.id,
    entrada_id: row.legacy_entrada_id,
    entrada_codigo: row.id_entrada,
    grupo_entrada: row.id_entrada,
    cliente_id: row.cliente_id,
    cliente_nome: row.cliente_nome,
    produto_id: row.produto_id,
    produto_nome: row.produto_nome,
    produto_codigo: row.produto_codigo,
    nota_fiscal: row.nota_fiscal,
    nota_fiscal_troca: row.nota_fiscal_troca,
    qtd_nota: row.qtd_nota ?? row.saldo_inicial,
    lote: row.lote,
    densidade: row.densidade,
    densidade_legacy: row.densidade_legacy || null,
    data_fabricacao: row.data_fabricacao,
    data_validade: row.validade_indeterminada ? null : row.data_validade,
    validade_indeterminada: Boolean(row.validade_indeterminada),
    saldo_inicial: row.saldo_inicial,
    saldo_embalado: row.saldo_embalado ?? 0,
    saldo_tanque: row.saldo_tanque ?? 0,
    saldo_tanka: row.saldo_tanka ?? 0,
    unidade_medida: row.unidade_medida,
    saldo_final: row.saldo_final,
    saldo_baixado: saldoBaixado,
    expedido: saldoBaixado,
    // Aliases legados — consumidores ainda não migrados
    quantidade: row.saldo_inicial,
    saldo_atual: row.saldo_final,
    preco_unitario: row.preco_unitario,
    custo_total: row.custo_total,
    embalado: tipoRec === 'EMBALADO',
    capacidade_embalagem: row.capacidade_embalagem ?? null,
    peso_liquido: row.capacidade_embalagem ?? null,
    quantidade_embalagens: row.quantidade_embalagens,
    local_armazenagem: row.local_armazenagem || null,
    qtd_paletes: row.qtd_paletes,
    tipo_recebimento: tipoRec ? tipoRec.toLowerCase() : null,
    tipo_embalagem: row.tipo_embalagem,
    vasilhame_id: row.vasilhame_id,
    status_wms: row.status_wms,
    estoque_produtos_id: row.id,
    bloqueado: Boolean(row.bloqueado),
    bloqueio_motivo: row.bloqueio_motivo || null,
    bloqueado_em: row.bloqueado_em || null,
    bloqueado_por_id: row.bloqueado_por_id || null,
    bloqueado_por_nome: row.bloqueado_por_nome || null,
    tank_storage: Boolean(row.tank_storage) || tankEntries.length > 0,
    tanque_mp: tankEntries,
    tank_entries: tankEntries,
    lotes: [loteFromRow(row, tank)],
    origem: row.origem,
    granel_pesagem: row.granel_pesagem,
    granel_ticket: row.granel_ticket,
    granel_peso_bruto: row.granel_peso_bruto,
    granel_validacao_bruto: row.granel_validacao_bruto,
    granel_peso_liquido: row.granel_peso_liquido,
    granel_validacao_liquido: row.granel_validacao_liquido,
    granel_erro_admissivel: row.granel_erro_admissivel,
    granel_peso_minimo: row.granel_peso_minimo,
    granel_peso_maximo: row.granel_peso_maximo,
    granel_margem: row.granel_margem,
    data: row.data,
    fornecedor: row.fornecedor,
    comunicacao_enviada: row.comunicacao_enviada,
    public_token: row.public_token_entrada,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function mapEstoque(rows, options = {}) {
  let tanks = options.tanksById;
  if (!tanks && !options.skipTankHydration) {
    tanks = await vasilhamesById(rows.map((row) => row.vasilhame_id));
  }
  const tankMap = tanks instanceof Map ? tanks : new Map();
  return rows.map((row) => toEstoque(row, tankMap));
}

/**
 * Colunas lidas pelos KPIs de estoque da Home (saldo, custo, itens com saldo,
 * WMS pendente) e pelos filtros de MP/PA da Industrialização. `origem` e
 * `legacy_mp_id_text` ficam fora: o filtro fixa ARMAZENAGEM, e esses campos só
 * marcam matéria-prima quando a origem é MATERIA_PRIMA.
 */
const ESTOQUE_RESUMO_SELECT = [
  'id_entrada',
  'produto_codigo',
  'produto_nome',
  'cliente_nome',
  'saldo_final',
  'preco_unitario',
  'status_wms',
].join(',');

/**
 * Mesmas linhas de `estoque.list()` (filtros e ordenação), só com as colunas de
 * `ESTOQUE_RESUMO_SELECT`. Campos fora da projeção chegam `undefined`: use apenas
 * para resumos numéricos, nunca para telas que editam ou exibem o registro.
 * @returns {Promise<Array>}
 */
export async function listEstoqueResumo() {
  const rows = await fetchAll(
    (q) => q.eq('origem', 'ARMAZENAGEM').not('legacy_estoque_id', 'is', null).order('created_at', { ascending: false }),
    { select: ESTOQUE_RESUMO_SELECT }
  );
  return mapEstoque(rows, { skipTankHydration: true });
}

function codigoEntradaDaLinha(row) {
  const code = String(row?.id_entrada || '').trim().toUpperCase();
  return /^E[1-9]\d*$/.test(code) ? code : '';
}

function toEntrada(lines, tanks) {
  const ordered = [...lines].sort((a, b) => Number(a.id) - Number(b.id));
  const first = ordered[0];
  const codigo =
    ordered.map(codigoEntradaDaLinha).find(Boolean) || first.id_entrada;
  const lotes = ordered.map((row) => loteFromRow(row, row.vasilhame_id ? tanks.get(row.vasilhame_id) : null));
  const sum = (key) => ordered.reduce((acc, row) => acc + (Number(row[key]) || 0), 0);
  const sumQuantidade = ordered.reduce((acc, row) => acc + (Number(receivedQty(row)) || 0), 0);
  const tankEntries = mergeTankEntriesFromRows(ordered);
  return {
    id: first.legacy_entrada_id || codigo,
    id_entrada: codigo,
    cliente_id: first.cliente_id,
    cliente_nome: first.cliente_nome,
    produto_id: first.produto_id,
    produto_nome: first.produto_nome,
    produto_codigo: first.produto_codigo,
    nota_fiscal: first.nota_fiscal,
    lote: first.lote,
    densidade: first.densidade,
    data_fabricacao: first.data_fabricacao,
    data_validade: first.validade_indeterminada ? null : first.data_validade,
    validade_indeterminada: Boolean(first.validade_indeterminada),
    saldo_inicial: sumQuantidade,
    qtd_nota: sum('qtd_nota') || sumQuantidade,
    quantidade: sumQuantidade,
    unidade_medida: first.unidade_medida,
    preco_unitario: first.preco_unitario,
    custo_total: sum('custo_total'),
    saldo_embalado: sum('saldo_embalado'),
    saldo_tanque: sum('saldo_tanque'),
    saldo_tanka: sum('saldo_tanka'),
    saldo_final: sum('saldo_final'),
    saldo_atual: sum('saldo_final'),
    saldo_baixado: sum('saldo_baixado') || sum('expedido'),
    expedido: sum('saldo_baixado') || sum('expedido'),
    embalado: tipoRecebimentoCanon(first.tipo_recebimento) === 'EMBALADO',
    tipo_embalagem: first.tipo_embalagem || null,
    capacidade_embalagem: first.capacidade_embalagem ?? null,
    peso_liquido: first.capacidade_embalagem ?? null,
    quantidade_embalagens: first.quantidade_embalagens,
    local_armazenagem: first.local_armazenagem || null,
    qtd_paletes: first.qtd_paletes,
    status_wms: first.status_wms,
    granel_pesagem: first.granel_pesagem,
    granel_ticket: first.granel_ticket,
    granel_peso_bruto: first.granel_peso_bruto,
    granel_validacao_bruto: first.granel_validacao_bruto,
    granel_peso_liquido: first.granel_peso_liquido,
    granel_validacao_liquido: first.granel_validacao_liquido,
    granel_erro_admissivel: first.granel_erro_admissivel,
    granel_peso_minimo: first.granel_peso_minimo,
    granel_peso_maximo: first.granel_peso_maximo,
    granel_margem: first.granel_margem,
    grupo_entrada: codigo,
    tank_storage: tankEntries.length > 0 || ordered.some((row) => row.tank_storage),
    tanque_mp: tankEntries,
    tank_entries: tankEntries,
    lotes,
    origem: first.origem,
    fornecedor: first.fornecedor,
    comunicacao_enviada: first.comunicacao_enviada,
    data: first.data,
    public_token: first.public_token_entrada,
    created_at: first.created_at,
    updated_at: ordered.reduce(
      (max, row) => (row.updated_at > max ? row.updated_at : max),
      first.updated_at
    ),
  };
}

async function groupEntradas(rows, options = {}) {
  let cleaned = rows;
  if (options.repair) {
    try {
      cleaned = await purgeDuplicateMpEntradas(rows);
    } catch (err) {
      console.error('[estoque_produtos] purge duplicate mp:', err);
    }
  }
  let tanks;
  if (options.tanksById instanceof Map) {
    tanks = options.tanksById;
  } else if (Array.isArray(options.vasilhames)) {
    tanks = new Map(
      options.vasilhames.filter((v) => v?.id != null).map((v) => [v.id, v])
    );
  } else if (options.skipTankHydration) {
    tanks = new Map();
  } else {
    tanks = await vasilhamesById(cleaned.map((row) => row.vasilhame_id));
  }
  const groups = new Map();
  for (const row of cleaned) {
    const codigo = codigoEntradaDaLinha(row);
    const groupKey = row.legacy_entrada_id || (codigo ? `codigo:${codigo}` : '');
    if (!groupKey) continue;
    if (String(row.id_entrada || row.grupo_entrada || '').startsWith('TB')) continue;
    const list = groups.get(groupKey) || [];
    list.push(row);
    groups.set(groupKey, list);
  }
  const grouped = [];
  for (const lines of groups.values()) {
    grouped.push(toEntrada(await linesForEntrada(lines, { repair: Boolean(options.repair) }), tanks));
  }
  return grouped;
}

function firstLote(payload) {
  const lotes = payload?.lotes;
  if (Array.isArray(lotes) && lotes.length > 0) return lotes[0];
  if (lotes && typeof lotes === 'object') return lotes;
  return null;
}

function rowFromEstoquePayload(payload, ids) {
  const lote = firstLote(payload) || {};
  const origem = origemCanon(payload.origem) || 'ARMAZENAGEM';
  const tipoRec = tipoRecebimentoCanon(
    lote.tipo_recebimento ?? payload.tipo_recebimento,
    Boolean(lote.embalado ?? payload.embalado)
  );
  const saldoInicial = resolveSaldoInicial(payload, lote);
  const saldoFinal = resolveSaldoFinal(payload, lote, saldoInicial);
  const qtdNotaRaw = payload.qtd_nota ?? lote.qtd_nota ?? payload.quantidade_nf ?? lote.quantidade_nf;
  const qtdNota = qtdNotaRaw != null && qtdNotaRaw !== '' ? Number(qtdNotaRaw) || 0 : saldoInicial;
  const vasilhameId = nullIfEmpty(lote.vasilhame_id || lote.vasilhame_existente_id || payload.vasilhame_id);
  const saldos =
    payload.saldo_embalado != null || payload.saldo_tanque != null || payload.saldo_tanka != null
      ? {
          saldo_embalado: Math.max(0, Number(payload.saldo_embalado) || 0),
          saldo_tanque: Math.max(0, Number(payload.saldo_tanque) || 0),
          saldo_tanka: Math.max(0, Number(payload.saldo_tanka) || 0),
        }
      : resolveModalidadeSaldos({
          origem,
          tipoRecebimento: tipoRec,
          vasilhameId,
          tankStorage: payload.tank_storage,
          tanqueMp: payload.tanque_mp ?? payload.tank_entries,
          saldoFinal,
        });

  return {
    id_entrada: ids.idEntrada,
    origem,
    produto_id: nullIfEmpty(lote.produto_id || payload.produto_id),
    produto_nome: lote.produto_nome || payload.produto_nome || 'Produto sem nome',
    produto_codigo: nullIfEmpty(lote.produto_codigo || payload.produto_codigo),
    cliente_id: nullIfEmpty(payload.cliente_id),
    cliente_nome: payload.cliente_nome || null,
    data: payload.data || todayISO(),
    nota_fiscal: nullIfEmpty(lote.nota_fiscal ?? payload.nota_fiscal),
    nota_fiscal_troca: nullIfEmpty(payload.nota_fiscal_troca),
    qtd_nota: qtdNota,
    lote: nullIfEmpty(lote.lote ?? payload.lote),
    densidade: densidadeForDb(lote.densidade ?? payload.densidade),
    densidade_legacy: nullIfEmpty(lote.densidade_legacy ?? payload.densidade_legacy),
    data_fabricacao: nullIfEmpty(lote.data_fabricacao ?? payload.data_fabricacao),
    data_validade:
      lote.validade_indeterminada || payload.validade_indeterminada
        ? null
        : nullIfEmpty(lote.data_validade ?? payload.data_validade),
    validade_indeterminada: Boolean(
      lote.validade_indeterminada || payload.validade_indeterminada
    ),
    fornecedor: nullIfEmpty(payload.fornecedor),
    saldo_inicial: saldoInicial,
    ...saldos,
    unidade_medida: lote.unidade_medida || payload.unidade_medida || 'kg',
    preco_unitario: payload.preco_unitario ?? lote.preco_unitario ?? null,
    custo_total: payload.custo_total ?? null,
    capacidade_embalagem:
      lote.capacidade_embalagem ??
      payload.capacidade_embalagem ??
      payload.packaging_capacity ??
      lote.peso_liquido ??
      payload.peso_liquido ??
      null,
    quantidade_embalagens:
      lote.quantidade_embalagens ??
      payload.quantidade_embalagens ??
      payload.packaging_quantity ??
      null,
    local_armazenagem: nullIfEmpty(
      lote.local_armazenagem ?? payload.local_armazenagem
    ),
    qtd_paletes: lote.qtd_paletes ?? payload.qtd_paletes ?? null,
    tipo_recebimento: tipoRec,
    tipo_embalagem: nullIfEmpty(
      lote.tipo_embalagem ?? payload.tipo_embalagem ?? payload.packaging_type
    ),
    vasilhame_id: vasilhameId,
    status_wms: Boolean(payload.status_wms),
    granel_pesagem: Boolean(payload.granel_pesagem),
    granel_ticket: nullIfEmpty(payload.granel_ticket),
    granel_peso_bruto: payload.granel_peso_bruto ?? null,
    granel_validacao_bruto: payload.granel_validacao_bruto ?? null,
    granel_peso_liquido: payload.granel_peso_liquido ?? null,
    granel_validacao_liquido: payload.granel_validacao_liquido ?? null,
    granel_erro_admissivel: payload.granel_erro_admissivel ?? null,
    granel_peso_minimo: payload.granel_peso_minimo ?? null,
    granel_peso_maximo: payload.granel_peso_maximo ?? null,
    granel_margem: margem(payload.granel_margem),
    legacy_estoque_id: ids.legacyEstoqueId,
    legacy_entrada_id: ids.legacyEntradaId,
    comunicacao_enviada: Boolean(payload.comunicacao_enviada),
    public_token_entrada: nullIfEmpty(payload.public_token),
    validacao:
      String(payload.validacao || '').trim().toUpperCase() === 'PENDENTE'
        ? 'PENDENTE'
        : 'VALIDADO',
    criado_por_nome: nullIfEmpty(payload.criado_por_nome),
    numero_op: nullIfEmpty(payload.numero_op),
    production_id: nullIfEmpty(payload.production_id),
    transbordo_id: nullIfEmpty(payload.transbordo_id),
    validacao_meta: payload.validacao_meta ?? null,
  };
}

const HEADER_KEYS = [
  'cliente_id',
  'cliente_nome',
  'data',
  'fornecedor',
  'comunicacao_enviada',
  'status_wms',
  'granel_pesagem',
  'granel_ticket',
  'granel_peso_bruto',
  'granel_validacao_bruto',
  'granel_peso_liquido',
  'granel_validacao_liquido',
  'granel_erro_admissivel',
  'granel_peso_minimo',
  'granel_peso_maximo',
  'granel_margem',
];

function headerPatch(payload) {
  const patch = {};
  for (const key of HEADER_KEYS) {
    if (Object.prototype.hasOwnProperty.call(payload, key)) patch[key] = payload[key];
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'public_token')) {
    patch.public_token_entrada = nullIfEmpty(payload.public_token);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'cliente_id')) {
    patch.cliente_id = nullIfEmpty(payload.cliente_id);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'granel_margem')) {
    patch.granel_margem = margem(payload.granel_margem);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'granel_ticket')) {
    patch.granel_ticket = nullIfEmpty(payload.granel_ticket);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'fornecedor')) {
    patch.fornecedor = nullIfEmpty(payload.fornecedor);
  }
  const origem = origemCanon(payload.origem);
  if (origem && Object.prototype.hasOwnProperty.call(payload, 'origem')) patch.origem = origem;
  return patch;
}

async function resolveCodigo(legacyEntradaId, hinted) {
  if (legacyEntradaId) {
    const rows = await fetchAll(
      (q) => q.eq('legacy_entrada_id', legacyEntradaId).order('id', { ascending: true }),
      { limit: 1, includePending: true }
    );
    if (rows[0]?.id_entrada) return rows[0].id_entrada;
  }
  const code = String(hinted || '').trim().toUpperCase();
  if (isSharedEntradaId(code)) {
    const inUseByOther = await isIdEntradaEmUsoPorOutraEntrada(code, legacyEntradaId);
    if (!inUseByOther) return code;
  }
  return nextEntradaId();
}

/** Mesmo recorte usado por `estoque.deleteMany`. */
export function applyEstoqueFilter(builder, query) {
  const byEntrada = Boolean(query?.entrada_id || query?.entrada_codigo);
  let next = builder;
  if (!byEntrada) {
    next = next.eq('origem', 'ARMAZENAGEM').not('legacy_estoque_id', 'is', null);
  }
  for (const [key, value] of Object.entries(query || {})) {
    if (key === 'id') next = next.eq('legacy_estoque_id', value);
    else if (key === 'entrada_id') next = next.eq('legacy_entrada_id', value);
    else if (key === 'entrada_codigo') next = next.eq('id_entrada', value);
    else if (key === 'grupo_entrada') {
      const str = String(value || '');
      if (str.startsWith('TB:')) next = next.eq('transbordo_id', str.slice(3));
      else next = next.eq('id_entrada', str);
    } else if (key === 'origem') {
      if (!byEntrada) continue;
      const origem = origemCanon(value);
      if (origem) next = next.eq('origem', origem);
    } else next = next.eq(key, value);
  }
  return next;
}

export const ESTOQUE_CONFLITO = 'ESTOQUE_CONFLITO_VERSAO';
export const ESTOQUE_NAO_ENCONTRADO = 'ESTOQUE_NAO_ENCONTRADO';

function erroEstoque(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Com `expectedUpdatedAt`, só grava se a linha não mudou desde a leitura.
 * Linha alterada por outro usuário gera erro ESTOQUE_CONFLITO.
 */
async function updateByLegacyId(id, patch, context, { expectedUpdatedAt = null } = {}) {
  const run = async (column, value) => {
    let builder = chemflowSupabase
      .from(TABLE)
      .update(stamp(patch))
      .eq(column, value);
    if (expectedUpdatedAt) builder = builder.eq('updated_at', expectedUpdatedAt);
    const { data, error } = await builder.select().maybeSingle();
    throwIfError(error, context);
    return data || null;
  };
  const data =
    (await run('legacy_estoque_id', id)) ||
    (await run('legacy_mp_id_text', String(id)));
  if (data) return data;

  if (expectedUpdatedAt) {
    for (const [column, value] of [
      ['legacy_estoque_id', id],
      ['legacy_mp_id_text', String(id)],
    ]) {
      const { data: rows, error } = await chemflowSupabase
        .from(TABLE)
        .select('id')
        .eq(column, value)
        .limit(1);
      throwIfError(error, context);
      if (rows?.length) {
        throw erroEstoque(
          ESTOQUE_CONFLITO,
          'O saldo deste lote foi alterado por outro usuário durante a gravação.'
        );
      }
    }
  }
  throw erroEstoque(
    ESTOQUE_NAO_ENCONTRADO,
    'Registro de estoque não encontrado ou sem permissão. Nada foi gravado.'
  );
}

export function createEntradaEntity() {
  return {
    async list(sort, options = {}) {
      const { column, ascending } = orderOf(sort, { entrada_codigo: 'id_entrada', id: 'legacy_entrada_id' });
      const shareable = !options.origem && !options.cliente_nome && !(Number(options.limit) > 0);
      const rows = shareable
        ? await fetchSharedRows(column, ascending)
        : await fetchAll((q) => {
          let next = q;
          if (options.origem) next = next.eq('origem', origemCanon(options.origem));
          if (options.cliente_nome) next = next.eq('cliente_nome', options.cliente_nome);
          return next.order(column, { ascending });
        }, { limit: options.limit });
      const grouped = await groupEntradas(rows, options);
      grouped.sort((a, b) => {
        const av = a[column === 'id_entrada' ? 'id_entrada' : 'created_at'] || '';
        const bv = b[column === 'id_entrada' ? 'id_entrada' : 'created_at'] || '';
        return ascending ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
      });
      return grouped;
    },
    async get(id) {
      const rows = await fetchAll((q) => q.eq('legacy_entrada_id', id).order('id', { ascending: true }));
      const grouped = await groupEntradas(rows);
      return grouped[0] || null;
    },
    async filter(query = {}) {
      const columnOf = {
        id: 'legacy_entrada_id',
        id_entrada: 'id_entrada',
        cliente_id: 'cliente_id',
        public_token: 'public_token_entrada',
        produto_id: 'produto_id',
        produto_codigo: 'produto_codigo',
      };
      const rows = await fetchAll((q) => {
        let next = q;
        for (const [key, value] of Object.entries(query || {})) {
          if (key === 'origem' || key === 'grupo_entrada' || value == null) continue;
          const column = columnOf[key];
          if (column) next = next.eq(column, value);
        }
        return next;
      });
      const ids = [...new Set(rows.map((row) => row.legacy_entrada_id).filter(Boolean))];
      const full = [];
      for (let i = 0; i < ids.length; i += 100) {
        const slice = ids.slice(i, i + 100);
        full.push(...await fetchAll((q) => q.in('legacy_entrada_id', slice)));
      }
      const semLegacy = rows.filter((row) => !row.legacy_entrada_id);
      let grouped = await groupEntradas([...full, ...semLegacy]);
      if (query.origem) {
        const origem = origemCanon(query.origem);
        grouped = grouped.filter((row) => row.origem === origem);
      }
      if (query.grupo_entrada) {
        grouped = grouped.filter((row) => row.grupo_entrada === query.grupo_entrada);
      }
      return grouped;
    },
    async create(payload) {
      const id = payload.id || crypto.randomUUID();
      const id_entrada = await nextEntradaId();
      return {
        ...payload,
        id,
        id_entrada,
        origem: origemCanon(payload.origem) || 'ARMAZENAGEM',
        lotes: Array.isArray(payload.lotes) ? payload.lotes : [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    },
    async update(id, payload) {
      const patch = headerPatch(payload);
      if (Object.keys(patch).length > 0) {
        assertConfigured('entrada.update');
        const { data, error } = await chemflowSupabase
          .from(TABLE)
          .update(stamp(patch))
          .eq('legacy_entrada_id', id)
          .select('id');
        throwIfError(error, 'entrada.update');
        if (!data?.length) {
          throw erroEstoque(
            ESTOQUE_NAO_ENCONTRADO,
            'Entrada não encontrada ou sem permissão. Nada foi gravado.'
          );
        }
      }
      return this.get(id);
    },
    async delete(id) {
      assertConfigured('entrada.delete');
      const { error } = await chemflowSupabase.from(TABLE).delete().eq('legacy_entrada_id', id);
      throwIfError(error, 'entrada.delete');
      return true;
    },
    async bulkCreate(payloads) {
      const created = [];
      for (const payload of payloads || []) created.push(await this.create(payload));
      return created;
    },
    async bulkUpdate(records) {
      const updated = [];
      for (const record of records || []) {
        const { id, ...changes } = record;
        updated.push(await this.update(id, changes));
      }
      return updated;
    },
    async deleteMany(query = {}) {
      if (query.id) return this.delete(query.id);
      assertBulkFilter(query, 'entrada.deleteMany');
      const rows = await this.filter(query);
      for (const row of rows) await this.delete(row.id);
      return true;
    },
  };
}

export function createEstoqueEntity() {
  const estoqueOrder = {
    entrada_codigo: 'id_entrada',
    entrada_id: 'legacy_entrada_id',
    id: 'legacy_estoque_id',
    created_date: 'created_at',
  };

  return {
    async list(sort, options = {}) {
      const { column, ascending } = orderOf(sort, estoqueOrder);
      // Sem `limit`, se a leitura ampla das entradas já estiver em voo, deriva dela
      // (ordenação feita no banco; o filtro abaixo reproduz o .eq/.not da consulta própria).
      const joined = Number(options.limit) > 0 ? null : joinSharedRowsInFlight(column, ascending);
      const rows = joined
        ? (await joined).filter(
          (row) => row.origem === 'ARMAZENAGEM' && row.legacy_estoque_id != null
        )
        : await fetchAll(
          (q) => q.eq('origem', 'ARMAZENAGEM').not('legacy_estoque_id', 'is', null).order(column, { ascending }),
          { limit: options.limit }
        );
      return mapEstoque(rows, {
        skipTankHydration: options.skipTankHydration,
        tanksById: options.tanksById,
      });
    },
    async get(id) {
      let rows = await fetchAll((q) => q.eq('legacy_estoque_id', id), { limit: 1 });
      if (!rows[0]) {
        rows = await fetchAll((q) => q.eq('legacy_mp_id_text', String(id)), { limit: 1 });
      }
      const mapped = await mapEstoque(rows);
      return mapped[0] || null;
    },
    async filter(query = {}) {
      const rows = await fetchAll((q) => applyEstoqueFilter(q, query));
      const collapsed = query.entrada_id || query.entrada_codigo
        ? await linesForEntrada(rows)
        : rows;
      return mapEstoque(collapsed);
    },
    async create(payload) {
      const legacyEntradaId = payload.entrada_id || crypto.randomUUID();
      const legacyEstoqueId = payload.id || crypto.randomUUID();
      const idEntrada = await resolveCodigo(payload.entrada_id, payload.entrada_codigo);
      const lote = firstLote(payload) || {};
      const existing = legacyEntradaId
        ? await fetchAll((q) => q.eq('legacy_entrada_id', legacyEntradaId))
        : [];
      const reusable = findUnifiableMpRow(existing, {
        lote: lote.lote || payload.lote,
        produto_codigo: lote.produto_codigo || payload.produto_codigo,
        produto_nome: lote.produto_nome || payload.produto_nome,
      });
      assertConfigured('estoque.create');
      const body = rowFromEstoquePayload(payload, {
        idEntrada,
        legacyEntradaId,
        legacyEstoqueId,
      });
      if (reusable) {
        const { data, error } = await chemflowSupabase
          .from(TABLE)
          .update(stamp({
            ...body,
            origem: reusable.origem || body.origem,
            legacy_mp_id_text: reusable.legacy_mp_id_text,
            legacy_mp_entry_id: reusable.legacy_mp_entry_id,
            legacy_estoque_id: reusable.legacy_estoque_id || legacyEstoqueId,
          }))
          .eq('id', reusable.id)
          .select()
          .single();
        throwIfError(error, 'estoque.create');
        const mapped = await mapEstoque([data]);
        return mapped[0];
      }
      const { data, error } = await chemflowSupabase
        .from(TABLE)
        .insert(body)
        .select()
        .single();
      throwIfError(error, 'estoque.create');
      const mapped = await mapEstoque([data]);
      return mapped[0];
    },
    async bulkCreate(payloads) {
      if (!payloads?.length) return [];
      const created = [];
      for (const payload of payloads) created.push(await this.create(payload));
      return created;
    },
    async update(id, payload, options = {}) {
      const lote = firstLote(payload);
      const patch = {};
      const copy = [
        'produto_id', 'produto_nome', 'produto_codigo', 'cliente_id', 'cliente_nome',
        'nota_fiscal', 'nota_fiscal_troca', 'qtd_nota', 'lote', 'densidade', 'densidade_legacy',
        'data_fabricacao', 'data_validade', 'validade_indeterminada', 'saldo_inicial',
        'saldo_embalado', 'saldo_tanque', 'saldo_tanka', 'unidade_medida',
        'preco_unitario', 'custo_total', 'capacidade_embalagem', 'tipo_embalagem',
        'quantidade_embalagens', 'local_armazenagem', 'qtd_paletes', 'status_wms',
      ];
      for (const key of copy) {
        if (!Object.prototype.hasOwnProperty.call(payload, key)) continue;
        patch[key] = key === 'densidade' ? densidadeForDb(payload[key]) : payload[key];
      }
      if (Object.prototype.hasOwnProperty.call(payload, 'tipo_recebimento') || Object.prototype.hasOwnProperty.call(payload, 'embalado')) {
        patch.tipo_recebimento = tipoRecebimentoCanon(payload.tipo_recebimento, Boolean(payload.embalado));
      }
      if (!Object.prototype.hasOwnProperty.call(patch, 'capacidade_embalagem')) {
        if (Object.prototype.hasOwnProperty.call(payload, 'packaging_capacity')) {
          patch.capacidade_embalagem = payload.packaging_capacity;
        } else if (Object.prototype.hasOwnProperty.call(payload, 'peso_liquido')) {
          patch.capacidade_embalagem = payload.peso_liquido;
        }
      }
      if (!Object.prototype.hasOwnProperty.call(patch, 'tipo_embalagem') && Object.prototype.hasOwnProperty.call(payload, 'packaging_type')) {
        patch.tipo_embalagem = nullIfEmpty(payload.packaging_type);
      } else if (Object.prototype.hasOwnProperty.call(patch, 'tipo_embalagem')) {
        patch.tipo_embalagem = nullIfEmpty(patch.tipo_embalagem);
      }
      if (!Object.prototype.hasOwnProperty.call(patch, 'quantidade_embalagens') && Object.prototype.hasOwnProperty.call(payload, 'packaging_quantity')) {
        patch.quantidade_embalagens = payload.packaging_quantity;
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'local_armazenagem')) {
        patch.local_armazenagem = nullIfEmpty(patch.local_armazenagem);
      }
      if (
        Object.prototype.hasOwnProperty.call(patch, 'qtd_paletes') &&
        (patch.qtd_paletes === '' || patch.qtd_paletes === undefined)
      ) {
        patch.qtd_paletes = null;
      }
      // Aliases legados → colunas canônicas
      if (
        !Object.prototype.hasOwnProperty.call(patch, 'saldo_inicial') &&
        (Object.prototype.hasOwnProperty.call(payload, 'quantidade') ||
          Object.prototype.hasOwnProperty.call(payload, 'initial_stock'))
      ) {
        patch.saldo_inicial = resolveSaldoInicial(payload, lote || {});
      }
      const hasExplicitModalidade =
        Object.prototype.hasOwnProperty.call(patch, 'saldo_embalado') ||
        Object.prototype.hasOwnProperty.call(patch, 'saldo_tanque') ||
        Object.prototype.hasOwnProperty.call(patch, 'saldo_tanka');
      if (
        !hasExplicitModalidade &&
        (Object.prototype.hasOwnProperty.call(payload, 'saldo_final') ||
          Object.prototype.hasOwnProperty.call(payload, 'saldo_atual') ||
          Object.prototype.hasOwnProperty.call(payload, 'current_stock'))
      ) {
        const nextTotal = resolveSaldoFinal(
          payload,
          lote || {},
          patch.saldo_inicial ?? resolveSaldoInicial(payload, lote || {})
        );
        Object.assign(
          patch,
          resolveModalidadeSaldos({
            origem: payload.origem || 'ARMAZENAGEM',
            tipoRecebimento: patch.tipo_recebimento ?? lote?.tipo_recebimento,
            vasilhameId: patch.vasilhame_id ?? lote?.vasilhame_id,
            tankStorage: payload.tank_storage,
            tanqueMp: payload.tanque_mp ?? payload.tank_entries,
            saldoFinal: nextTotal,
          })
        );
      }
      Object.assign(patch, headerPatch(payload));
      if (lote) {
        if (lote.produto_nome) patch.produto_nome = lote.produto_nome;
        if (lote.lote != null) patch.lote = nullIfEmpty(lote.lote);
        if (lote.nota_fiscal != null) patch.nota_fiscal = nullIfEmpty(lote.nota_fiscal);
        if (lote.tipo_recebimento) {
          patch.tipo_recebimento = tipoRecebimentoCanon(lote.tipo_recebimento);
        }
        if (lote.vasilhame_id || lote.vasilhame_existente_id) {
          patch.vasilhame_id = nullIfEmpty(lote.vasilhame_id || lote.vasilhame_existente_id);
        }
        if (Object.prototype.hasOwnProperty.call(lote, 'validade_indeterminada')) {
          patch.validade_indeterminada = !!lote.validade_indeterminada;
          if (lote.validade_indeterminada) patch.data_validade = null;
        }
        if (
          !patch.validade_indeterminada &&
          Object.prototype.hasOwnProperty.call(lote, 'data_validade')
        ) {
          patch.data_validade = nullIfEmpty(lote.data_validade);
        }
        if (Object.prototype.hasOwnProperty.call(lote, 'data_fabricacao')) {
          patch.data_fabricacao = nullIfEmpty(lote.data_fabricacao);
        }
      }
      for (const key of ['produto_id', 'cliente_id', 'vasilhame_id']) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) patch[key] = nullIfEmpty(patch[key]);
      }
      if (
        Object.prototype.hasOwnProperty.call(payload, 'entrada_codigo') ||
        Object.prototype.hasOwnProperty.call(payload, 'id_entrada')
      ) {
        const code = String(payload.entrada_codigo || payload.id_entrada || '')
          .trim()
          .toUpperCase();
        if (/^E[1-9]\d*$/.test(code)) patch.id_entrada = code;
      }
      if (Object.prototype.hasOwnProperty.call(payload, 'legacy_entrada_id')) {
        const legacyId = String(payload.legacy_entrada_id || '').trim();
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(legacyId)) {
          patch.legacy_entrada_id = legacyId;
        }
      }
      // Nunca gravar colunas geradas ou excluídas
      delete patch.expedido;
      delete patch.saldo_baixado;
      delete patch.saldo_final;
      delete patch.grupo_entrada;
      delete patch.codigo_estoque;
      delete patch.embalado;
      delete patch.peso_liquido;
      assertConfigured('estoque.update');
      const data = await updateByLegacyId(id, patch, 'estoque.update', options);
      const mapped = await mapEstoque([data]);
      return mapped[0];
    },
    /**
     * `options.expectedUpdatedAtById` (Map id → updated_at) liga a gravação
     * condicional: as linhas em conflito são reunidas em `err.ids` e as demais
     * são gravadas normalmente.
     */
    async bulkUpdate(records, { expectedUpdatedAtById = null } = {}) {
      const updated = [];
      const conflitos = [];
      for (const record of records || []) {
        const { id, ...changes } = record;
        try {
          updated.push(
            await this.update(id, changes, {
              expectedUpdatedAt: expectedUpdatedAtById?.get(id) || null,
            })
          );
        } catch (err) {
          if (!expectedUpdatedAtById) throw err;
          if (err?.code === ESTOQUE_CONFLITO) conflitos.push(id);
          // Lote excluído durante o recálculo: não há mais saldo a gravar.
          else if (err?.code !== ESTOQUE_NAO_ENCONTRADO) throw err;
        }
      }
      if (conflitos.length > 0) {
        const err = erroEstoque(
          ESTOQUE_CONFLITO,
          'O saldo foi alterado por outro usuário durante a gravação.'
        );
        err.ids = conflitos;
        throw err;
      }
      return updated;
    },
    async delete(id) {
      assertConfigured('estoque.delete');
      const first = await chemflowSupabase
        .from(TABLE)
        .delete()
        .eq('legacy_estoque_id', id)
        .select('id');
      throwIfError(first.error, 'estoque.delete');
      if (first.data?.length) return true;
      const retry = await chemflowSupabase
        .from(TABLE)
        .delete()
        .eq('legacy_mp_id_text', String(id))
        .select('id');
      throwIfError(retry.error, 'estoque.delete');
      return true;
    },
    async deleteMany(query = {}) {
      assertConfigured('estoque.deleteMany');
      assertBulkFilter(query, 'estoque.deleteMany');
      let builder = chemflowSupabase.from(TABLE).delete();
      builder = applyEstoqueFilter(builder, query);
      const { error } = await builder;
      throwIfError(error, 'estoque.deleteMany');
      return true;
    },
  };
}

function densityText(value) {
  return densidadeForDb(value);
}

function densityNumber(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const n = parseDensidade(value);
  return Number.isFinite(n) ? n : null;
}

function toMateriaPrima(row) {
  return {
    id: row.legacy_mp_id_text,
    created_date: row.created_at,
    updated_date: row.updated_at,
    created_by_id: row.created_by_id,
    entry_id: row.id_entrada,
    entry_date: row.data,
    // produto_codigo é a fonte oficial; mp_code na API é só o nome lógico legado.
    mp_code: row.produto_codigo,
    mp_name: row.produto_nome,
    client: row.cliente_nome,
    lot: row.lote,
    nota_fiscal: row.nota_fiscal,
    supplier: row.fornecedor,
    manufacture_date: row.data_fabricacao,
    expiry_date: row.data_validade,
    initial_stock: row.saldo_inicial,
    current_stock: row.saldo_final,
    unit: row.unidade_medida,
    unit_price: row.preco_unitario,
    density: densityNumber(row.densidade),
    status_wms: row.status_wms,
    estoque_produtos_id: row.id,
    legacy_estoque_id: row.legacy_estoque_id || null,
    legacy_entrada_id: row.legacy_entrada_id || null,
    bloqueado: Boolean(row.bloqueado),
    bloqueio_motivo: row.bloqueio_motivo || null,
    bloqueado_em: row.bloqueado_em || null,
    bloqueado_por_id: row.bloqueado_por_id || null,
    bloqueado_por_nome: row.bloqueado_por_nome || null,
    observations: row.observations,
    tank_storage: row.tank_storage,
    tanque_mp: row.tanque_mp ?? row.tank_entries,
    tank_entries: row.tanque_mp ?? row.tank_entries,
    tipo_embalagem: row.tipo_embalagem,
    packaging_type: row.tipo_embalagem,
    capacidade_embalagem: row.capacidade_embalagem,
    packaging_capacity: row.capacidade_embalagem,
    quantidade_embalagens: row.quantidade_embalagens,
    packaging_quantity: row.quantidade_embalagens,
    saldo_embalado: row.saldo_embalado ?? 0,
    saldo_tanque: row.saldo_tanque ?? 0,
    saldo_tanka: row.saldo_tanka ?? 0,
    saldo_baixado: row.saldo_baixado ?? row.expedido ?? 0,
    public_token: row.public_token,
    validacao: String(row.validacao || '').toUpperCase() === 'PENDENTE' ? 'PENDENTE' : 'VALIDADO',
    validado_por_id: row.validado_por_id || null,
    validado_por_nome: row.validado_por_nome || null,
    validado_em: row.validado_em || null,
    criado_por_nome: row.criado_por_nome || null,
    numero_op: row.numero_op || null,
    production_id: row.production_id || null,
    transbordo_id: row.transbordo_id || null,
    validacao_meta: row.validacao_meta ?? null,
  };
}

/**
 * Converte payload realtime (linha crua de estoque_produtos) ou evento local
 * (já no formato API) para o shape de RawMaterialStock.
 * Espelhos de entrada (sem legacy_mp_id_text) e outras origens retornam null —
 * senão a tela de MP cria "linhas fantasma" ao sincronizar status_wms.
 */
export function normalizeMateriaPrimaRealtimeRecord(row) {
  if (!row) return null;

  // Eventos locais (entityEvents) já vêm no formato da API MP.
  const isApiShape =
    Object.prototype.hasOwnProperty.call(row, 'mp_name')
    || Object.prototype.hasOwnProperty.call(row, 'entry_id')
    || Object.prototype.hasOwnProperty.call(row, 'mp_code');
  if (isApiShape && row.legacy_mp_id_text == null && row.produto_nome == null) {
    return row.id ? row : null;
  }

  if (!row.legacy_mp_id_text) return null;
  if (row.origem != null && origemCanon(row.origem) !== 'MATERIA_PRIMA') return null;
  if (String(row.validacao || '').toUpperCase() === 'PENDENTE') return null;
  return toMateriaPrima(row);
}

/** Normaliza INSERT/UPDATE/DELETE de RawMaterialStock; null = ignorar o evento. */
export function normalizeMateriaPrimaRealtimePayload(payload) {
  if (!payload || payload.eventType === 'REFRESH') return payload;

  if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
    const record = normalizeMateriaPrimaRealtimeRecord(payload.new);
    if (!record?.id) return null;
    return { ...payload, new: record };
  }

  if (payload.eventType === 'DELETE') {
    const old = payload.old;
    if (!old) return null;
    if (old.legacy_mp_id_text) {
      return { ...payload, old: { ...old, id: old.legacy_mp_id_text } };
    }
    const isApiShape =
      Object.prototype.hasOwnProperty.call(old, 'mp_name')
      || Object.prototype.hasOwnProperty.call(old, 'entry_id');
    if (isApiShape && old.id) return payload;
    return null;
  }

  return payload;
}

function sanitizeLoteText(value) {
  if (value == null) return null;
  const cleaned = String(value).replace(/[\t\r\n]+/g, ' ').trim();
  return cleaned || null;
}

async function resolveProdutoIdForMp(payload) {
  const direct = nullIfEmpty(payload?.produto_id ?? payload?.product_id);
  if (direct) return direct;
  const code = String(payload?.mp_code || payload?.produto_codigo || '').trim();
  const name = String(payload?.mp_name || payload?.produto_nome || '').trim();
  if (!code && !name) return null;
  try {
    if (code) {
      const { data } = await chemflowSupabase
        .from('01_cadastro_produtos')
        .select('id')
        .ilike('codigo', code)
        .limit(1);
      if (data?.[0]?.id) return data[0].id;
    }
    if (name) {
      const { data } = await chemflowSupabase
        .from('01_cadastro_produtos')
        .select('id')
        .ilike('produto', name)
        .limit(1);
      if (data?.[0]?.id) return data[0].id;
    }
  } catch {
    /* fallback sem bloquear cadastro */
  }
  return null;
}

function rowFromMp(payload, ids) {
  const nome = payload.mp_name || payload.produto_nome || 'Matéria-prima sem nome';
  const saldoInicial = Number(payload.initial_stock ?? payload.current_stock) || 0;
  const saldoFinal = Number(payload.current_stock ?? payload.initial_stock) || 0;
  const tanqueMp = payload.tanque_mp ?? payload.tank_entries ?? null;
  const saldos = resolveModalidadeSaldos({
    origem: 'MATERIA_PRIMA',
    tankStorage: payload.tank_storage,
    tanqueMp,
    saldoFinal,
  });
  return {
    id_entrada: ids.idEntrada,
    origem: 'MATERIA_PRIMA',
    produto_id: saldoFinal > 0 ? nullIfEmpty(ids.produtoId ?? payload.produto_id ?? payload.product_id) : null,
    produto_nome: nome,
    produto_codigo: nullIfEmpty(payload.mp_code),
    cliente_nome: nullIfEmpty(payload.client),
    data: payload.entry_date || todayISO(),
    nota_fiscal: nullIfEmpty(payload.nota_fiscal),
    qtd_nota: Number(payload.qtd_nota ?? saldoInicial) || 0,
    lote: sanitizeLoteText(payload.lot),
    densidade: densityText(payload.density),
    data_fabricacao: nullIfEmpty(payload.manufacture_date),
    data_validade: nullIfEmpty(payload.expiry_date),
    fornecedor: nullIfEmpty(payload.supplier),
    saldo_inicial: saldoInicial,
    ...saldos,
    unidade_medida: payload.unit || 'kg',
    preco_unitario: payload.unit_price ?? null,
    status_wms: Boolean(payload.status_wms),
    observations: nullIfEmpty(payload.observations),
    tank_storage: payload.tank_storage ?? null,
    tanque_mp: tanqueMp,
    tipo_embalagem: nullIfEmpty(payload.tipo_embalagem ?? payload.packaging_type),
    capacidade_embalagem: payload.capacidade_embalagem ?? payload.packaging_capacity ?? null,
    quantidade_embalagens: payload.quantidade_embalagens ?? payload.packaging_quantity ?? null,
    public_token: nullIfEmpty(payload.public_token),
    legacy_entrada_id: ids.legacyEntradaId,
    legacy_estoque_id: ids.legacyEstoqueId || null,
    legacy_mp_id_text: ids.mpId,
    legacy_mp_entry_id: ids.idEntrada,
    created_by_id: nullIfEmpty(payload.created_by_id),
    validacao:
      String(payload.validacao || '').trim().toUpperCase() === 'PENDENTE'
        ? 'PENDENTE'
        : 'VALIDADO',
    criado_por_nome: nullIfEmpty(payload.criado_por_nome),
    numero_op: nullIfEmpty(payload.numero_op),
    production_id: nullIfEmpty(payload.production_id),
    transbordo_id: nullIfEmpty(payload.transbordo_id),
    validacao_meta: payload.validacao_meta ?? null,
  };
}

async function sharedEntradaUuid(idEntrada) {
  const rows = await fetchAll(
    (q) => q.eq('origem', 'MATERIA_PRIMA').eq('id_entrada', idEntrada).order('id', { ascending: true }),
    { limit: 1 }
  );
  return rows[0]?.legacy_entrada_id || crypto.randomUUID();
}

const MP_ORDER = {
  created_date: 'created_at',
  updated_date: 'updated_at',
  entry_date: 'data',
  entry_id: 'id_entrada',
  current_stock: 'saldo_final',
  initial_stock: 'saldo_inicial',
  mp_name: 'produto_nome',
  lot: 'lote',
  client: 'cliente_nome',
};

function applyMpFilter(builder, query) {
  let next = builder.eq('origem', 'MATERIA_PRIMA').not('legacy_mp_id_text', 'is', null);
  for (const [key, value] of Object.entries(query || {})) {
    if (key === 'id') next = next.eq('legacy_mp_id_text', value);
    else if (key === 'entry_id') next = next.eq('id_entrada', value);
    else if (key === 'client') next = next.eq('cliente_nome', value);
    else if (key === 'lot') next = next.eq('lote', value);
    else if (key === 'mp_name') next = next.eq('produto_nome', value);
    else if (key === 'mp_code') next = next.eq('produto_codigo', value);
    else if (key === 'supplier') next = next.eq('fornecedor', value);
    else next = next.eq(key, value);
  }
  return next;
}

async function syncEntradaMirrorsFromMp(canonical, patch) {
  if (!canonical?.legacy_entrada_id || !patch || Object.keys(patch).length === 0) return;
  const mirrors = await fetchAll(
    (q) => q.eq('legacy_entrada_id', canonical.legacy_entrada_id).is('legacy_mp_id_text', null)
  );
  const siblings = (mirrors || []).filter((row) => Number(row.id) !== Number(canonical.id));
  if (siblings.length === 0) return;
  const lote = String(canonical.lote || '').trim();
  const targets = siblings.filter((row) => {
    if (siblings.length === 1) return true;
    return String(row.lote || '').trim() === lote;
  });
  if (targets.length === 0) return;
  const mirrorPatch = {};
  for (const key of [
    'produto_nome', 'produto_codigo', 'cliente_nome', 'nota_fiscal', 'lote',
    'densidade', 'data_fabricacao', 'data_validade', 'fornecedor',
    'saldo_inicial', 'saldo_embalado', 'saldo_tanque', 'saldo_tanka',
    'unidade_medida', 'preco_unitario', 'status_wms',
  ]) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) mirrorPatch[key] = patch[key];
  }
  if (Object.keys(mirrorPatch).length === 0) return;
  const { error } = await chemflowSupabase
    .from(TABLE)
    .update(stamp(mirrorPatch))
    .in('id', targets.map((row) => row.id));
  throwIfError(error, 'mp.sync_mirrors');
}

export function createMateriaPrimaEntity() {
  return {
    async list(sort, limit) {
      const { column, ascending } = orderOf(sort, MP_ORDER);
      const rows = await fetchAll(
        (q) => q.eq('origem', 'MATERIA_PRIMA').not('legacy_mp_id_text', 'is', null).order(column, { ascending }),
        { limit }
      );
      return rows.map(toMateriaPrima);
    },
    async filter(query = {}, sort, limit) {
      const { column, ascending } = orderOf(sort, MP_ORDER);
      const rows = await fetchAll(
        (q) => applyMpFilter(q, query).order(column, { ascending }),
        { limit }
      );
      return rows.map(toMateriaPrima);
    },
    async get(id) {
      const rows = await fetchAll((q) => q.eq('legacy_mp_id_text', String(id)), { limit: 1 });
      if (!rows[0]) throw new Error('Registro não encontrado');
      return toMateriaPrima(rows[0]);
    },
    async getByIds(ids = []) {
      const unique = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
      if (unique.length === 0) return [];
      assertConfigured('mp.getByIds');
      const all = [];
      const CHUNK = 150;
      for (let i = 0; i < unique.length; i += CHUNK) {
        const slice = unique.slice(i, i + CHUNK);
        const { data, error } = await chemflowSupabase
          .from(TABLE)
          .select('*')
          .in('legacy_mp_id_text', slice);
        throwIfError(error, 'mp.getByIds');
        if (Array.isArray(data)) all.push(...data);
      }
      return all.map(toMateriaPrima);
    },
    async create(payload) {
      const hinted = String(payload.entry_id || '').trim().toUpperCase();
      const idEntrada = isSharedEntradaId(hinted) ? hinted : await nextEntradaId();
      const legacyEntradaId = await sharedEntradaUuid(idEntrada);
      const mpId = payload.id || crypto.randomUUID();
      const legacyEstoqueId = crypto.randomUUID();
      const existing = await fetchAll((q) => q.eq('legacy_entrada_id', legacyEntradaId));
      const reusable = findUnifiableMpRow(existing, {
        lote: payload.lot,
        produto_codigo: payload.mp_code,
        produto_nome: payload.mp_name || payload.produto_nome,
      });
      assertConfigured('mp.create');
      const resolvedProdutoId = await resolveProdutoIdForMp(payload);
      const body = rowFromMp(payload, {
        idEntrada,
        legacyEntradaId,
        mpId: reusable?.legacy_mp_id_text || mpId,
        legacyEstoqueId: reusable?.legacy_estoque_id || legacyEstoqueId,
        produtoId: resolvedProdutoId,
      });
      if (reusable) {
        const { data, error } = await chemflowSupabase
          .from(TABLE)
          .update(stamp(body))
          .eq('id', reusable.id)
          .select()
          .single();
        throwIfError(error, 'mp.create');
        return toMateriaPrima(data);
      }
      const { data, error } = await chemflowSupabase
        .from(TABLE)
        .insert(body)
        .select()
        .single();
      throwIfError(error, 'mp.create');
      return toMateriaPrima(data);
    },
    async bulkCreate(payloads) {
      const created = [];
      for (const payload of payloads || []) created.push(await this.create(payload));
      return created;
    },
    async update(id, payload) {
      const patch = {};
      if (payload.mp_name != null) patch.produto_nome = payload.mp_name;
      if (payload.mp_code != null) {
        patch.produto_codigo = nullIfEmpty(payload.mp_code);
      }
      if (payload.client != null) patch.cliente_nome = nullIfEmpty(payload.client);
      if (payload.entry_date != null) patch.data = payload.entry_date;
      if (payload.nota_fiscal != null) patch.nota_fiscal = nullIfEmpty(payload.nota_fiscal);
      if (payload.lot != null) patch.lote = nullIfEmpty(payload.lot);
      if (payload.density != null) patch.densidade = densityText(payload.density);
      if (payload.manufacture_date != null) patch.data_fabricacao = nullIfEmpty(payload.manufacture_date);
      if (payload.expiry_date != null) patch.data_validade = nullIfEmpty(payload.expiry_date);
      if (payload.supplier != null) patch.fornecedor = nullIfEmpty(payload.supplier);
      if (payload.initial_stock != null) {
        // saldo_inicial é o estoque recebido; Entradas lê via receivedQty/saldo_inicial.
        patch.saldo_inicial = payload.initial_stock;
      }
      if (payload.unit != null) patch.unidade_medida = payload.unit || 'kg';
      if (payload.unit_price != null) patch.preco_unitario = payload.unit_price;
      if (payload.current_stock != null) {
        Object.assign(
          patch,
          resolveModalidadeSaldos({
            origem: 'MATERIA_PRIMA',
            tankStorage: payload.tank_storage,
            tanqueMp: payload.tanque_mp ?? payload.tank_entries,
            saldoFinal: payload.current_stock,
          })
        );
      }
      if (payload.status_wms != null) patch.status_wms = Boolean(payload.status_wms);
      if (payload.observations != null) patch.observations = nullIfEmpty(payload.observations);
      if (payload.tank_storage != null) patch.tank_storage = payload.tank_storage;
      if (payload.tanque_mp != null || payload.tank_entries != null) {
        patch.tanque_mp = payload.tanque_mp ?? payload.tank_entries;
      }
      if (payload.tipo_embalagem != null || payload.packaging_type != null) {
        patch.tipo_embalagem = nullIfEmpty(payload.tipo_embalagem ?? payload.packaging_type);
      }
      if (payload.capacidade_embalagem != null || payload.packaging_capacity != null) {
        patch.capacidade_embalagem = payload.capacidade_embalagem ?? payload.packaging_capacity;
      }
      if (payload.quantidade_embalagens != null || payload.packaging_quantity != null) {
        patch.quantidade_embalagens = payload.quantidade_embalagens ?? payload.packaging_quantity;
      }
      if (payload.public_token != null) patch.public_token = nullIfEmpty(payload.public_token);
      assertConfigured('mp.update');
      const { data, error } = await chemflowSupabase
        .from(TABLE)
        .update(stamp(patch))
        .eq('legacy_mp_id_text', String(id))
        .select()
        .maybeSingle();
      throwIfError(error, 'mp.update');
      if (!data) throw new Error('Registro não encontrado');
      await syncEntradaMirrorsFromMp(data, patch);
      return toMateriaPrima(data);
    },
    async bulkUpdate(items) {
      const updated = [];
      for (const item of items || []) {
        const { id, ...changes } = item;
        updated.push(await this.update(id, changes));
      }
      return updated;
    },
    async delete(id) {
      assertConfigured('mp.delete');
      const { error } = await chemflowSupabase
        .from(TABLE)
        .delete()
        .eq('legacy_mp_id_text', String(id));
      throwIfError(error, 'mp.delete');
      return true;
    },
    async deleteMany(query = {}) {
      assertConfigured('mp.deleteMany');
      assertBulkFilter(query, 'mp.deleteMany');
      let builder = chemflowSupabase.from(TABLE).delete();
      builder = applyMpFilter(builder, query);
      const { error } = await builder;
      throwIfError(error, 'mp.deleteMany');
      return [];
    },
    subscribe: () => () => {},
    schema: () => ({ properties: {} }),
  };
}

/**
 * Transferência transacional interna entre modalidades ('embalado' | 'tanque' | 'tanka').
 * Preserva saldo_final e saldo_baixado.
 */
export async function transferirModalidadeEstoque(estoqueProdutosId, de, para, quantidade) {
  assertConfigured('transferir_modalidade');
  const { data, error } = await chemflowSupabase.rpc('ep_transferir_modalidade', {
    p_estoque_produtos_id: estoqueProdutosId,
    p_de: de,
    p_para: para,
    p_quantidade: quantidade,
  });
  throwIfError(error, 'transferir_modalidade');
  return data;
}

/**
 * Baixa transacional atômica por modalidade ('embalado' | 'tanque' | 'tanka').
 */
export async function baixarSaldoEstoque(estoqueProdutosId, modalidade, quantidade) {
  assertConfigured('baixar_saldo');
  const { data, error } = await chemflowSupabase.rpc('ep_baixar_saldo', {
    p_estoque_produtos_id: estoqueProdutosId,
    p_modalidade: modalidade,
    p_quantidade: quantidade,
  });
  throwIfError(error, 'baixar_saldo');
  return data;
}
