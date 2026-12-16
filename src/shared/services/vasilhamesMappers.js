/**
 * Mapeadores puros (sem dependência de cliente Supabase) para `01_vasilhames`.
 * Compartilhados entre o serviço `vasilhames.js` e testes unitários em Node.
 */

export const VASILHAMES_TABLE = '01_vasilhames';

export const VASILHAME_ORIGEM = Object.freeze({
  INDUSTRIALIZACAO: 'INDUSTRIALIZACAO',
  TRANSBORDO: 'TRANSBORDO',
});

const VASILHAMES_SELECT_BASE =
  'id,id_registro,origem,tipo_origem_cadastro,numero_op,production_id,transbordo_id,' +
  'placa,barril,tipo,produto_id,produto_nome,produto_codigo,cliente_id,cliente_nome,lote,densidade,' +
  'volume,capacidade,tara,peso_liquido,peso_bruto,lacres,eslinga,gps,menor_teste,observacao,' +
  'status,data_saida,responsavel,fracionado,composicao,destino_index,original_package_qty,' +
  'package_exits,validacao,validado_por_id,validado_por_nome,validado_em,criado_por_nome,validacao_meta,' +
  'created_by_id,created_at,updated_at';

const VASILHAMES_SELECT_WITH_OMITIDA = VASILHAMES_SELECT_BASE.replace(
  'fracionado,composicao',
  'fracionado,filtracao_omitida,composicao'
);

/** Preferencial: inclui filtracao_omitida. Pode ser degradado se a coluna ainda não existir. */
export let VASILHAMES_SELECT_ALL = VASILHAMES_SELECT_WITH_OMITIDA;

export const DB_COLUMN_SET = new Set(VASILHAMES_SELECT_WITH_OMITIDA.split(','));

let filtracaoOmitidaSelectDegraded = false;

/** Remove filtracao_omitida do SELECT até a migração 100 ser aplicada. */
export function degradeFiltracaoOmitidaSelect() {
  if (filtracaoOmitidaSelectDegraded) return;
  filtracaoOmitidaSelectDegraded = true;
  VASILHAMES_SELECT_ALL = VASILHAMES_SELECT_BASE;
  console.warn(
    '[01_vasilhames] Coluna filtracao_omitida ausente — execute sql/100_01_vasilhames_filtracao_omitida.sql'
  );
}

export function isFiltracaoOmitidaSelectDegraded() {
  return filtracaoOmitidaSelectDegraded;
}

export function nullIfEmpty(val) {
  if (val === '' || val === undefined) return null;
  return val;
}

export function toNumberOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function ensureArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function generateClientUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function presentComposicaoItem(item, containerId, onRegisterOrigin) {
  if (!item || typeof item !== 'object') return null;
  const id = item.id || null;
  if (id && containerId && typeof onRegisterOrigin === 'function') {
    onRegisterOrigin(String(id), String(containerId));
  }
  const volAtual =
    item.volume_atual !== undefined
      ? Number(item.volume_atual) || 0
      : item.volume !== undefined
        ? Number(item.volume) || 0
        : Number(item.quantidade_l) || 0;
  const volInicial =
    item.volume_inicial !== undefined
      ? Number(item.volume_inicial) || 0
      : item.initial_volume !== undefined
        ? Number(item.initial_volume) || 0
        : volAtual;
  const numeroOp = item.numero_op ?? item.op_number ?? null;
  const lote = item.lote ?? item.lot ?? null;
  const operador = item.operador ?? item.operator ?? null;
  const createdAt = item.created_at ?? item.created_date ?? null;
  const updatedAt = item.updated_at ?? item.updated_date ?? null;

  return {
    ...item,
    id: id || `${containerId || 'c'}:${item.production_id || numeroOp || lote || '0'}`,
    container_id: containerId || item.container_id || null,
    production_id: item.production_id ?? null,
    op_number: numeroOp,
    numero_op: numeroOp,
    lot: lote,
    lote,
    volume: volAtual,
    volume_atual: volAtual,
    initial_volume: volInicial,
    volume_inicial: volInicial,
    operator: operador,
    operador,
    created_date: createdAt,
    created_at: createdAt,
    updated_date: updatedAt,
    updated_at: updatedAt,
  };
}

export function toDbComposicaoItem(item, existing = null) {
  const nowIso = new Date().toISOString();
  const base = existing && typeof existing === 'object' ? { ...existing } : {};
  const src = item && typeof item === 'object' ? item : {};

  const volAtual =
    src.volume_atual !== undefined
      ? Number(src.volume_atual) || 0
      : src.volume !== undefined
        ? Number(src.volume) || 0
        : base.volume_atual !== undefined
          ? Number(base.volume_atual) || 0
          : 0;

  const volInicial =
    src.volume_inicial !== undefined
      ? Number(src.volume_inicial) || 0
      : src.initial_volume !== undefined
        ? Number(src.initial_volume) || 0
        : base.volume_inicial !== undefined
          ? Number(base.volume_inicial) || 0
          : volAtual;

  const out = {
    ...base,
    id: src.id || base.id || generateClientUuid(),
    production_id:
      src.production_id !== undefined ? nullIfEmpty(src.production_id) : (base.production_id ?? null),
    numero_op:
      src.numero_op !== undefined
        ? nullIfEmpty(src.numero_op)
        : src.op_number !== undefined
          ? nullIfEmpty(src.op_number)
          : (base.numero_op ?? null),
    lote:
      src.lote !== undefined
        ? nullIfEmpty(src.lote)
        : src.lot !== undefined
          ? nullIfEmpty(src.lot)
          : (base.lote ?? null),
    volume_inicial: volInicial,
    volume_atual: volAtual,
    operador:
      src.operador !== undefined
        ? nullIfEmpty(src.operador)
        : src.operator !== undefined
          ? nullIfEmpty(src.operator)
          : (base.operador ?? null),
    created_at: src.created_at || src.created_date || base.created_at || nowIso,
    updated_at: nowIso,
  };

  for (const fifoKey of [
    'origem_index',
    'origem_estoque_id',
    'origem_tanka_id',
    'quantidade_l',
    'quantidade_kg',
    'data',
    'entrada_id',
    'estoque_id',
    'transbordo_codigo',
    'lote_original',
    'lote_manual',
    'lote_historico',
    'data_validade',
    'data_fabricacao',
    'destino_index',
    'volume_por_embalagem',
    'quantidade_embalagens',
  ]) {
    if (src[fifoKey] !== undefined) out[fifoKey] = src[fifoKey];
  }

  return out;
}

export function presentTransbordoVasilhame(row) {
  if (!row) return row;
  const tipoCadastro =
    row.tipo_origem_cadastro || (row.transbordo_id ? 'transbordo' : 'manual');
  return {
    ...row,
    id_registro: row.id_registro ?? null,
    // Compatibilidade: no Transbordo, codigo equivalia a numero_op
    codigo: row.numero_op ?? null,
    origem_modulo: row.origem || VASILHAME_ORIGEM.TRANSBORDO,
    tipo_origem_cadastro: tipoCadastro,
    origem: tipoCadastro,
    composicao: ensureArray(row.composicao),
    package_exits: ensureArray(row.package_exits),
  };
}

export function toDbTransbordoPayload(payload, { isCreate = false } = {}) {
  const out = {};
  const src = payload && typeof payload === 'object' ? payload : {};

  for (const [k, v] of Object.entries(src)) {
    if (k === 'origem_modulo' || k === 'id_registro' || k === 'registration_id') continue;
    if (k === 'codigo') {
      if (out.numero_op === undefined && src.numero_op === undefined && v !== '' && v != null) {
        out.numero_op = v;
      }
      continue;
    }
    if (k === 'origem') {
      const lower = String(v || '').trim().toLowerCase();
      if (lower === 'manual' || lower === 'transbordo') {
        out.tipo_origem_cadastro = lower;
      }
      continue;
    }
    if (!DB_COLUMN_SET.has(k)) continue;
    if (k === 'tipo' && typeof v === 'string') {
      const normalizedTipo = v.trim() === 'IBC - 1.000 L' ? 'IBC – 1.000 L' : v.trim();
      out[k] = normalizedTipo === '' ? null : normalizedTipo;
      continue;
    }
    if (k === 'lote' && typeof v === 'string') {
      const cleanLote = v.replace(/[\t\r\n]+/g, ' ').trim();
      out[k] = cleanLote === '' ? null : cleanLote;
      continue;
    }
    out[k] = v === '' ? null : v;
  }

  if (isCreate) {
    out.origem = VASILHAME_ORIGEM.TRANSBORDO;
    if (!out.tipo_origem_cadastro) {
      out.tipo_origem_cadastro = out.transbordo_id ? 'transbordo' : 'manual';
    }
    if (out.volume === undefined || out.volume === null) out.volume = 0;
    if (!out.status) out.status = 'No Pátio';
    if (out.fracionado === undefined || out.fracionado === null) out.fracionado = false;
    // filtracao_omitida: só envia se veio no payload — default fica no banco (migração 100).
    if (!Array.isArray(out.composicao)) out.composicao = ensureArray(out.composicao);
    if (!Array.isArray(out.package_exits)) out.package_exits = ensureArray(out.package_exits);
    out.validacao =
      String(src.validacao || '').trim().toUpperCase() === 'PENDENTE'
        ? 'PENDENTE'
        : 'VALIDADO';
  }

  return out;
}

export const IND_TO_DB_FIELD = Object.freeze({
  id: 'id',
  created_date: 'created_at',
  created_at: 'created_at',
  updated_date: 'updated_at',
  updated_at: 'updated_at',
  created_by_id: 'created_by_id',
  production_id: 'production_id',
  op_number: 'numero_op',
  numero_op: 'numero_op',
  container_number: 'placa',
  placa: 'placa',
  barril_number: 'barril',
  barril: 'barril',
  id_registro: 'id_registro',
  product: 'produto_nome',
  produto_nome: 'produto_nome',
  produto_id: 'produto_id',
  produto_codigo: 'produto_codigo',
  client: 'cliente_nome',
  cliente_nome: 'cliente_nome',
  cliente_id: 'cliente_id',
  lot: 'lote',
  lote: 'lote',
  type: 'tipo',
  tipo: 'tipo',
  volume: 'volume',
  capacidade: 'capacidade',
  tare: 'tara',
  tara: 'tara',
  net_weight: 'peso_liquido',
  peso_liquido: 'peso_liquido',
  gross_weight: 'peso_bruto',
  peso_bruto: 'peso_bruto',
  seals: 'lacres',
  lacres: 'lacres',
  sling: 'eslinga',
  eslinga: 'eslinga',
  gps: 'gps',
  min_test_date: 'menor_teste',
  menor_teste: 'menor_teste',
  operator: 'responsavel',
  responsavel: 'responsavel',
  status: 'status',
  departure_date: 'data_saida',
  data_saida: 'data_saida',
  is_fractional: 'fracionado',
  fracionado: 'fracionado',
  observacao: 'observacao',
  composicao: 'composicao',
  original_package_qty: 'original_package_qty',
  package_exits: 'package_exits',
  tipo_origem_cadastro: 'tipo_origem_cadastro',
  validacao: 'validacao',
  validado_por_id: 'validado_por_id',
  validado_por_nome: 'validado_por_nome',
  validado_em: 'validado_em',
  criado_por_nome: 'criado_por_nome',
  validacao_meta: 'validacao_meta',
});

export function presentIndContainer(row, onRegisterOrigin) {
  if (!row) return row;
  const rawComp = ensureArray(row.composicao);
  const compNormalized = rawComp
    .map((item) => presentComposicaoItem(item, row.id, onRegisterOrigin))
    .filter(Boolean);

  return {
    id: row.id,
    id_registro: row.id_registro ?? null,
    origem: row.origem || VASILHAME_ORIGEM.INDUSTRIALIZACAO,
    tipo_origem_cadastro: row.tipo_origem_cadastro ?? null,
    numero_op: row.numero_op ?? null,
    production_id: row.production_id ?? null,
    transbordo_id: row.transbordo_id ?? null,
    registration_id: row.id_registro ?? null,
    placa: row.placa ?? null,
    barril: row.barril ?? null,
    tipo: row.tipo ?? null,
    produto_id: row.produto_id ?? null,
    produto_nome: row.produto_nome ?? null,
    produto_codigo: row.produto_codigo ?? null,
    cliente_id: row.cliente_id ?? null,
    cliente_nome: row.cliente_nome ?? null,
    lote: row.lote ?? null,
    densidade: row.densidade ?? null,
    volume: row.volume ?? 0,
    capacidade: row.capacidade ?? null,
    tara: row.tara ?? null,
    peso_liquido: row.peso_liquido ?? null,
    peso_bruto: row.peso_bruto ?? null,
    lacres: row.lacres ?? null,
    eslinga: row.eslinga ?? null,
    gps: row.gps ?? null,
    menor_teste: row.menor_teste ?? null,
    observacao: row.observacao ?? null,
    status: row.status || 'No Pátio',
    data_saida: row.data_saida ?? null,
    responsavel: row.responsavel ?? null,
    fracionado: Boolean(row.fracionado),
    composicao: compNormalized,
    original_package_qty: row.original_package_qty ?? null,
    package_exits: ensureArray(row.package_exits),
    validacao: String(row.validacao || '').toUpperCase() === 'PENDENTE' ? 'PENDENTE' : 'VALIDADO',
    validado_por_id: row.validado_por_id ?? null,
    validado_por_nome: row.validado_por_nome ?? null,
    validado_em: row.validado_em ?? null,
    criado_por_nome: row.criado_por_nome ?? null,
    validacao_meta: row.validacao_meta ?? null,
    created_by_id: row.created_by_id ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,

    created_date: row.created_at ?? null,
    updated_date: row.updated_at ?? null,
    op_number: row.numero_op ?? null,
    container_number: row.placa ?? null,
    barril_number: row.barril ?? null,
    product: row.produto_nome ?? null,
    client: row.cliente_nome ?? null,
    lot: row.lote ?? null,
    type: row.tipo ?? null,
    tare: row.tara ?? null,
    net_weight: row.peso_liquido ?? null,
    gross_weight: row.peso_bruto ?? null,
    seals: row.lacres ?? null,
    sling: row.eslinga ?? null,
    min_test_date: row.menor_teste ?? null,
    operator: row.responsavel ?? null,
    departure_date: row.data_saida ?? null,
    is_fractional: Boolean(row.fracionado),
  };
}

export function toDbIndContainerPayload(payload, { isCreate = false } = {}) {
  const out = {};
  const src = payload && typeof payload === 'object' ? payload : {};

  for (const [k, v] of Object.entries(src)) {
    const dbCol = IND_TO_DB_FIELD[k];
    if (!dbCol || !DB_COLUMN_SET.has(dbCol)) continue;
    if (v === undefined) continue;
    if (dbCol === 'composicao') {
      out.composicao = ensureArray(v).map((item) => toDbComposicaoItem(item));
      continue;
    }
    if (dbCol === 'package_exits') {
      out.package_exits = ensureArray(v);
      continue;
    }
    if (dbCol === 'volume') {
      out.volume = toNumberOrNull(v) ?? 0;
      continue;
    }
    if (['tara', 'peso_liquido', 'peso_bruto', 'capacidade'].includes(dbCol)) {
      out[dbCol] = toNumberOrNull(v);
      continue;
    }
    if (dbCol === 'id_registro') continue;
    if (dbCol === 'original_package_qty') {
      const n = toNumberOrNull(v);
      out[dbCol] = n != null ? Math.trunc(n) : null;
      continue;
    }
    if (dbCol === 'tipo' && typeof v === 'string') {
      const normalizedTipo = v.trim() === 'IBC - 1.000 L' ? 'IBC – 1.000 L' : v.trim();
      out[dbCol] = normalizedTipo === '' ? null : normalizedTipo;
      continue;
    }
    if (dbCol === 'lote' && typeof v === 'string') {
      const cleanLote = v.replace(/[\t\r\n]+/g, ' ').trim();
      out[dbCol] = cleanLote === '' ? null : cleanLote;
      continue;
    }
    out[dbCol] = v === '' ? null : v;
  }

  if (isCreate) {
    out.origem = VASILHAME_ORIGEM.INDUSTRIALIZACAO;
    if (!out.tipo_origem_cadastro) {
      out.tipo_origem_cadastro = out.production_id || out.numero_op ? 'envase' : 'manual';
    }
    if (out.volume === undefined || out.volume === null) out.volume = 0;
    if (!out.status) out.status = 'No Pátio';
    if (out.fracionado === undefined || out.fracionado === null) out.fracionado = false;
    // filtracao_omitida: só envia se veio no payload — default fica no banco (migração 100).
    if (!Array.isArray(out.composicao)) out.composicao = [];
    if (!Array.isArray(out.package_exits)) out.package_exits = [];
    out.validacao =
      String(src.validacao || '').trim().toUpperCase() === 'PENDENTE'
        ? 'PENDENTE'
        : 'VALIDADO';
  }

  return out;
}

export function normalizeContainerRealtimePayload(payload, onRegisterOrigin) {
  if (!payload) return null;
  if (payload.eventType === 'REFRESH') return payload;
  const rawNew = payload.new || null;
  const rawOld = payload.old || null;
  const origem = rawNew?.origem || rawOld?.origem;
  if (origem && origem !== VASILHAME_ORIGEM.INDUSTRIALIZACAO) {
    return null;
  }
  // Registros PENDENTE não integram o controle operacional de vasilhames até validação.
  if (
    (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') &&
    String(rawNew?.validacao || '').toUpperCase() === 'PENDENTE'
  ) {
    return null;
  }
  return {
    ...payload,
    new: rawNew ? presentIndContainer(rawNew, onRegisterOrigin) : null,
    old: rawOld ? presentIndContainer(rawOld, onRegisterOrigin) : null,
  };
}

export function normalizeContainerOriginRealtimePayload(payload) {
  if (!payload) return null;
  if (payload.eventType === 'REFRESH') return payload;
  const origem = payload.new?.origem || payload.old?.origem;
  if (origem && origem !== VASILHAME_ORIGEM.INDUSTRIALIZACAO) {
    return null;
  }
  return { eventType: 'REFRESH' };
}
