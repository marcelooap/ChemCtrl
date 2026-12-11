/**
 * Constantes e mappers puros para a arquitetura unificada:
 *   - `01_transbordos` (Transbordo + Industrialização)
 *   - `01_expedicao`   (Expedições separadas)
 *
 * Sem dependência de Supabase — 100% testável unitariamente.
 */

export const TRANSBORDOS_TABLE = '01_transbordos';
export const EXPEDICAO_TABLE = '01_expedicao';

export const TRANSBORDO_ORIGEM_MODULO = Object.freeze({
  INDUSTRIALIZACAO: 'INDUSTRIALIZACAO',
  TRANSBORDO: 'TRANSBORDO',
});

export const TRANSBORDOS_SELECT_ALL =
  'id,codigo_transbordo,origem_modulo,data,cliente_id,cliente_nome,produto_id,produto_nome,produto_codigo,densidade,volume_total,massa_total,operadores,hr_inicia,hr_final,operador_usuario_id,observacoes,origens,destinos,validacao,validado_por_id,validado_por_nome,validado_em,created_by_id,criado_por_nome,created_at,updated_at';

export const EXPEDICAO_SELECT_ALL =
  'id,codigo_expedicao,transbordo_id,origem_modulo,data,cliente_id,cliente_nome,produto_id,produto_nome,produto_codigo,densidade,lote,placa,barril,motorista,tipo_embalagem,quantidade_embalagens,volume_por_embalagem,fracionado,volume_total,massa_total,tara,peso_liquido,peso_bruto,lacres,eslinga,gps,menor_teste,operadores,observacoes,origens,destinos,validacao,validado_por_id,validado_por_nome,validado_em,created_by_id,criado_por_nome,created_at,updated_at';

export const TRANSBORDOS_DB_COLUMNS = new Set(TRANSBORDOS_SELECT_ALL.split(','));
export const EXPEDICAO_DB_COLUMNS = new Set(EXPEDICAO_SELECT_ALL.split(','));

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function nullIfInvalidUuid(value) {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim();
  if (!raw || raw.toLowerCase().startsWith('ind-')) return null;
  return UUID_RE.test(raw) ? raw : null;
}

export function nullIfEmptyText(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

export function normalizeDateIso(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const s = String(value).trim();
  if (!s) return fallback;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return match ? match[1] : fallback;
}

/**
 * Converte string/número (incluindo vírgula decimal brasileira) para número
 * SEM arredondar. Retorna null quando vazio ou inválido.
 */
export function parseNumericSafe(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function normalizeOperadores(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v ?? '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = parseJsonArray(trimmed);
      if (parsed.length) {
        return parsed.map((v) => String(v ?? '').trim()).filter(Boolean);
      }
    }
    return [trimmed];
  }
  return [];
}

function normAccent(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function isExpedicaoDestination(dest) {
  if (!dest || typeof dest !== 'object') return false;
  const raw = dest.type || dest.tipo || dest.tipo_embalagem || '';
  return normAccent(raw).startsWith('expedi');
}

export function extractDominantLot(origins = []) {
  const list = parseJsonArray(origins);
  if (!list.length) return null;
  const totals = new Map();
  for (const o of list) {
    const rawLot = String(o?.lote ?? o?.lot ?? '')
      .replace(/[\r\n]+/g, '')
      .trim();
    if (!rawLot) continue;
    const vol =
      parseNumericSafe(o?.volume_used ?? o?.volume_retirado ?? o?.volume) || 0;
    totals.set(rawLot, (totals.get(rawLot) || 0) + vol);
  }
  let bestLot = null;
  let bestVol = -1;
  for (const [lot, vol] of totals.entries()) {
    if (vol > bestVol) {
      bestVol = vol;
      bestLot = lot;
    }
  }
  return bestLot;
}

/**
 * Calcula o próximo código global `T###` com base EXCLUSIVAMENTE nos códigos
 * `^T[0-9]+$` existentes, ignorando códigos históricos `TBxx`.
 */
export function computeNextGlobalTCode(existingList = []) {
  let max = 0;
  for (const item of existingList || []) {
    const code =
      typeof item === 'string'
        ? item
        : item?.codigo_transbordo || item?.transfer_number || '';
    const m = /^T(\d+)$/i.exec(String(code).trim());
    if (!m) continue;
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `T${String(max + 1).padStart(3, '0')}`;
}

/**
 * Calcula o próximo código operacional de expedição `EXP###` com base nos
 * códigos `^EXP[0-9]+$` existentes, ignorando códigos históricos `TBxx`.
 */
export function computeNextExpedicaoCode(existingList = []) {
  let max = 0;
  for (const item of existingList || []) {
    const code =
      typeof item === 'string'
        ? item
        : item?.codigo_expedicao || item?.transfer_number || '';
    const m = /^EXP(\d+)$/i.exec(String(code).trim());
    if (!m) continue;
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `EXP${String(max + 1).padStart(3, '0')}`;
}

/**
 * Separa destinos de Transbordo e Expedição de um payload da Industrialização
 * para garantir que expedições nunca sejam gravadas em `01_transbordos` e
 * transbordos nunca sejam gravados em `01_expedicao`, sem duplicar quantidades.
 */
export function splitIndFormPayload(payload = {}) {
  const origins = parseJsonArray(payload.origins ?? payload.origens);
  const destinations = parseJsonArray(payload.destinations ?? payload.destinos);
  const topDestType = payload.destination_type || '';

  const transbordoDests = [];
  const expedicaoDests = [];

  for (const d of destinations) {
    if (isExpedicaoDestination(d)) {
      expedicaoDests.push(d);
    } else {
      transbordoDests.push(d);
    }
  }

  const hasTransbordo =
    transbordoDests.length > 0 ||
    (destinations.length === 0 && !normAccent(topDestType).startsWith('expedi'));
  const hasExpedicao =
    expedicaoDests.length > 0 ||
    (destinations.length === 0 && normAccent(topDestType).startsWith('expedi'));

  return {
    origins,
    destinations,
    transbordoDests,
    expedicaoDests,
    hasTransbordo,
    hasExpedicao,
    isMixed: hasTransbordo && hasExpedicao,
  };
}

/**
 * Apresenta uma linha de `01_transbordos` para o módulo Transbordo / histórico unificado.
 */
export function presentTransbordoRow(row) {
  if (!row) return null;
  const origens = parseJsonArray(row.origens);
  const destinos = parseJsonArray(row.destinos);
  const operadores = normalizeOperadores(row.operadores);

  return {
    ...row,
    origem_modulo: row.origem_modulo || TRANSBORDO_ORIGEM_MODULO.TRANSBORDO,
    densidade: row.densidade != null ? String(row.densidade) : '',
    volume_total: parseNumericSafe(row.volume_total) ?? 0,
    massa_total: parseNumericSafe(row.massa_total) ?? 0,
    operadores,
    origens,
    destinos,
    validacao: row.validacao || 'VALIDADO',
    created_date: row.created_at || row.created_date || null,
    updated_date: row.updated_at || row.updated_date || null,
  };
}

/**
 * Converte um payload da aplicação para as colunas válidas de `01_transbordos`.
 */
export function toDbTransbordoPayload(
  payload = {},
  {
    isCreate = false,
    defaultOrigemModulo = TRANSBORDO_ORIGEM_MODULO.TRANSBORDO,
  } = {}
) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(payload, k);

  if (has('codigo_transbordo') || has('transfer_number')) {
    const code = nullIfEmptyText(
      payload.codigo_transbordo ?? payload.transfer_number
    );
    if (code) out.codigo_transbordo = code;
  }

  if (has('origem_modulo') || isCreate) {
    const rawOrigem = String(
      payload.origem_modulo || defaultOrigemModulo
    ).toUpperCase();
    out.origem_modulo =
      rawOrigem === TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO
        ? TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO
        : TRANSBORDO_ORIGEM_MODULO.TRANSBORDO;
  }

  if (has('data') || has('date') || isCreate) {
    const d = normalizeDateIso(
      payload.data ?? payload.date,
      isCreate ? new Date().toISOString().slice(0, 10) : null
    );
    if (d) out.data = d;
  }

  if (has('cliente_id')) {
    out.cliente_id = nullIfInvalidUuid(payload.cliente_id);
  }
  if (has('cliente_nome') || has('client')) {
    out.cliente_nome = nullIfEmptyText(payload.cliente_nome ?? payload.client);
  }

  if (has('produto_id')) {
    out.produto_id = nullIfInvalidUuid(payload.produto_id);
  }
  if (has('produto_nome') || has('product')) {
    out.produto_nome = nullIfEmptyText(payload.produto_nome ?? payload.product);
  }
  if (has('produto_codigo')) {
    out.produto_codigo = nullIfEmptyText(payload.produto_codigo);
  }
  if (has('densidade') || has('density')) {
    out.densidade = parseNumericSafe(payload.densidade ?? payload.density);
  }

  if (has('origens') || has('origins')) {
    out.origens = parseJsonArray(payload.origens ?? payload.origins);
  }
  if (has('destinos') || has('destinations')) {
    out.destinos = parseJsonArray(payload.destinos ?? payload.destinations);
  }

  if (has('volume_total') || has('volume')) {
    out.volume_total =
      parseNumericSafe(payload.volume_total ?? payload.volume) ?? 0;
  } else if (isCreate) {
    const dests = out.destinos || [];
    out.volume_total = dests.reduce(
      (s, d) =>
        s + (parseNumericSafe(d?.volume_total ?? d?.volume) ?? 0),
      0
    );
  }

  if (has('massa_total') || has('mass')) {
    out.massa_total = parseNumericSafe(payload.massa_total ?? payload.mass) ?? 0;
  } else if (isCreate) {
    const dests = out.destinos || [];
    out.massa_total = dests.reduce(
      (s, d) =>
        s +
        (parseNumericSafe(d?.peso_liquido ?? d?.mass ?? d?.net_weight) ?? 0),
      0
    );
  }

  if (has('operadores') || has('operator')) {
    out.operadores = normalizeOperadores(
      payload.operadores !== undefined ? payload.operadores : payload.operator
    );
  } else if (isCreate) {
    out.operadores = [];
  }

  if (has('hr_inicia')) {
    out.hr_inicia = nullIfEmptyText(payload.hr_inicia);
  }
  if (has('hr_final')) {
    out.hr_final = nullIfEmptyText(payload.hr_final);
  }

  if (has('operador_usuario_id')) {
    out.operador_usuario_id = nullIfEmptyText(payload.operador_usuario_id);
  }

  if (has('observacoes') || has('observations') || has('observacao')) {
    out.observacoes = nullIfEmptyText(
      payload.observacoes ?? payload.observations ?? payload.observacao
    );
  }

  if (has('validacao')) {
    out.validacao =
      String(payload.validacao || '').toUpperCase() === 'PENDENTE'
        ? 'PENDENTE'
        : 'VALIDADO';
  } else if (isCreate) {
    out.validacao = 'VALIDADO';
  }

  if (has('validado_por_id')) {
    out.validado_por_id = nullIfEmptyText(payload.validado_por_id);
  }
  if (has('validado_por_nome')) {
    out.validado_por_nome = nullIfEmptyText(payload.validado_por_nome);
  }
  if (has('validado_em')) {
    out.validado_em = payload.validado_em || null;
  }
  if (has('created_by_id')) {
    out.created_by_id = nullIfEmptyText(payload.created_by_id);
  }
  if (has('criado_por_nome')) {
    out.criado_por_nome = nullIfEmptyText(payload.criado_por_nome);
  }

  return out;
}

/**
 * Apresenta uma linha de `01_expedicao` no formato canônico.
 */
export function presentExpedicaoRow(row) {
  if (!row) return null;
  const origens = parseJsonArray(row.origens);
  const destinosRaw = parseJsonArray(row.destinos);
  const operadores = normalizeOperadores(row.operadores);

  const destinos =
    destinosRaw.length > 0
      ? destinosRaw
      : [
          {
            type: 'Expedição',
            placa: row.placa || '',
            barril: row.barril || '',
            driver: row.motorista || '',
            packaging_type: row.tipo_embalagem || '',
            volume: parseNumericSafe(row.volume_total) ?? 0,
            mass: parseNumericSafe(row.massa_total) ?? 0,
            tare: parseNumericSafe(row.tara) ?? 0,
            net_weight:
              parseNumericSafe(row.peso_liquido ?? row.massa_total) ?? 0,
            gross_weight: parseNumericSafe(row.peso_bruto) ?? 0,
            seals: row.lacres || '',
            sling: row.eslinga || '',
            gps: row.gps || '',
            min_test_date: row.menor_teste || '',
          },
        ];

  return {
    ...row,
    _entityTable: EXPEDICAO_TABLE,
    origem_modulo: row.origem_modulo || TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
    volume_total: parseNumericSafe(row.volume_total) ?? 0,
    massa_total: parseNumericSafe(row.massa_total) ?? 0,
    tara: parseNumericSafe(row.tara),
    peso_liquido: parseNumericSafe(row.peso_liquido),
    peso_bruto: parseNumericSafe(row.peso_bruto),
    operadores,
    origens,
    destinos,
    validacao: row.validacao || 'VALIDADO',
    created_date: row.created_at || row.created_date || null,
    updated_date: row.updated_at || row.updated_date || null,
  };
}

/**
 * Converte um payload de expedição (canônico ou formato formulário Ind)
 * para as colunas válidas de `01_expedicao`.
 */
export function toDbExpedicaoPayload(
  payload = {},
  {
    isCreate = false,
    defaultOrigemModulo = TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
  } = {}
) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(payload, k);

  const origensProvided = has('origens') || has('origins');
  const destinosProvided = has('destinos') || has('destinations');
  const origens = origensProvided
    ? parseJsonArray(payload.origens ?? payload.origins)
    : null;
  const destinos = destinosProvided
    ? parseJsonArray(payload.destinos ?? payload.destinations)
    : null;
  const firstDest = destinos && destinos.length > 0 ? destinos[0] : null;

  if (has('codigo_expedicao') || has('transfer_number')) {
    const code = nullIfEmptyText(
      payload.codigo_expedicao ?? payload.transfer_number
    );
    if (code) out.codigo_expedicao = code;
  }

  if (has('transbordo_id')) {
    out.transbordo_id = nullIfInvalidUuid(payload.transbordo_id);
  }

  if (has('origem_modulo') || isCreate) {
    const rawOrigem = String(
      payload.origem_modulo || defaultOrigemModulo
    ).toUpperCase();
    out.origem_modulo =
      rawOrigem === TRANSBORDO_ORIGEM_MODULO.TRANSBORDO
        ? TRANSBORDO_ORIGEM_MODULO.TRANSBORDO
        : TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO;
  }

  if (has('data') || has('date') || isCreate) {
    const d = normalizeDateIso(
      payload.data ?? payload.date,
      isCreate ? new Date().toISOString().slice(0, 10) : null
    );
    if (d) out.data = d;
  }

  if (has('cliente_id')) {
    out.cliente_id = nullIfInvalidUuid(payload.cliente_id);
  }
  if (has('cliente_nome') || has('client')) {
    out.cliente_nome = nullIfEmptyText(payload.cliente_nome ?? payload.client);
  }

  if (has('produto_id')) {
    out.produto_id = nullIfInvalidUuid(payload.produto_id);
  }
  if (has('produto_nome') || has('product')) {
    out.produto_nome = nullIfEmptyText(payload.produto_nome ?? payload.product);
  }
  if (has('produto_codigo')) {
    out.produto_codigo = nullIfEmptyText(payload.produto_codigo);
  }
  if (has('densidade') || has('density')) {
    out.densidade = parseNumericSafe(payload.densidade ?? payload.density);
  }

  if (has('lote') || has('lot')) {
    out.lote = nullIfEmptyText(payload.lote ?? payload.lot);
  } else if (origens) {
    out.lote = extractDominantLot(origens);
  }

  if (has('placa') || has('plate') || firstDest) {
    out.placa = nullIfEmptyText(
      payload.placa ?? payload.plate ?? firstDest?.placa ?? firstDest?.plate
    );
  }
  if (has('barril') || firstDest) {
    out.barril = nullIfEmptyText(payload.barril ?? firstDest?.barril);
  }
  if (has('motorista') || has('driver') || firstDest) {
    out.motorista = nullIfEmptyText(
      payload.motorista ?? payload.driver ?? firstDest?.driver ?? firstDest?.motorista
    );
  }
  if (has('tipo_embalagem') || has('packaging_type') || firstDest) {
    out.tipo_embalagem = nullIfEmptyText(
      payload.tipo_embalagem ??
        payload.packaging_type ??
        firstDest?.packaging_type ??
        firstDest?.tipo_embalagem
    );
  }
  if (has('quantidade_embalagens') || firstDest?.quantidade_embalagens !== undefined) {
    out.quantidade_embalagens = parseNumericSafe(
      payload.quantidade_embalagens ?? firstDest?.quantidade_embalagens
    );
  }
  if (has('volume_por_embalagem') || firstDest?.volume_por_embalagem !== undefined) {
    out.volume_por_embalagem = parseNumericSafe(
      payload.volume_por_embalagem ?? firstDest?.volume_por_embalagem
    );
  }
  if (has('fracionado') || firstDest?.fracionado !== undefined) {
    out.fracionado = Boolean(payload.fracionado ?? firstDest?.fracionado);
  } else if (isCreate) {
    out.fracionado = false;
  }

  if (has('volume_total') || has('volume')) {
    out.volume_total =
      parseNumericSafe(payload.volume_total ?? payload.volume) ?? 0;
  } else if (destinos) {
    out.volume_total = destinos.reduce(
      (s, d) => s + (parseNumericSafe(d?.volume_total ?? d?.volume) ?? 0),
      0
    );
  } else if (origens && isCreate) {
    out.volume_total = origens.reduce(
      (s, o) => s + (parseNumericSafe(o?.volume_used ?? o?.volume_retirado) ?? 0),
      0
    );
  } else if (isCreate) {
    out.volume_total = 0;
  }

  if (has('massa_total') || has('mass')) {
    out.massa_total = parseNumericSafe(payload.massa_total ?? payload.mass) ?? 0;
  } else if (destinos) {
    out.massa_total = destinos.reduce(
      (s, d) =>
        s +
        (parseNumericSafe(d?.mass ?? d?.peso_liquido ?? d?.net_weight) ?? 0),
      0
    );
  } else if (isCreate) {
    out.massa_total = 0;
  }

  if (has('tara') || has('tare') || firstDest) {
    out.tara = parseNumericSafe(
      payload.tara ?? payload.tare ?? firstDest?.tare ?? firstDest?.tara
    );
  }
  if (has('peso_liquido') || has('net_weight') || firstDest) {
    out.peso_liquido = parseNumericSafe(
      payload.peso_liquido ??
        payload.net_weight ??
        firstDest?.net_weight ??
        firstDest?.peso_liquido ??
        firstDest?.mass
    );
  }
  if (has('peso_bruto') || has('gross_weight') || firstDest) {
    out.peso_bruto = parseNumericSafe(
      payload.peso_bruto ??
        payload.gross_weight ??
        firstDest?.gross_weight ??
        firstDest?.peso_bruto
    );
  }
  if (has('lacres') || has('seals') || firstDest) {
    out.lacres = nullIfEmptyText(
      payload.lacres ?? payload.seals ?? firstDest?.seals ?? firstDest?.lacres
    );
  }
  if (has('eslinga') || has('sling') || firstDest) {
    out.eslinga = nullIfEmptyText(
      payload.eslinga ?? payload.sling ?? firstDest?.sling ?? firstDest?.eslinga
    );
  }
  if (has('gps') || firstDest) {
    out.gps = nullIfEmptyText(payload.gps ?? firstDest?.gps);
  }
  if (has('menor_teste') || has('min_test_date') || firstDest) {
    out.menor_teste = normalizeDateIso(
      payload.menor_teste ??
        payload.min_test_date ??
        firstDest?.min_test_date ??
        firstDest?.menor_teste
    );
  }

  if (has('operadores') || has('operator')) {
    out.operadores = normalizeOperadores(
      payload.operadores !== undefined ? payload.operadores : payload.operator
    );
  } else if (isCreate) {
    out.operadores = [];
  }

  if (has('observacoes') || has('observations') || has('observacao')) {
    out.observacoes = nullIfEmptyText(
      payload.observacoes ?? payload.observations ?? payload.observacao
    );
  }

  if (origensProvided) {
    out.origens = origens;
  } else if (isCreate) {
    out.origens = [];
  }

  if (destinosProvided) {
    out.destinos = destinos;
  } else if (isCreate) {
    out.destinos = [];
  }

  if (has('validacao')) {
    out.validacao =
      String(payload.validacao || '').toUpperCase() === 'PENDENTE'
        ? 'PENDENTE'
        : 'VALIDADO';
  } else if (isCreate) {
    out.validacao = 'VALIDADO';
  }

  if (has('validado_por_id')) {
    out.validado_por_id = nullIfEmptyText(payload.validado_por_id);
  }
  if (has('validado_por_nome')) {
    out.validado_por_nome = nullIfEmptyText(payload.validado_por_nome);
  }
  if (has('validado_em')) {
    out.validado_em = payload.validado_em || null;
  }
  if (has('created_by_id')) {
    out.created_by_id = nullIfEmptyText(payload.created_by_id);
  }
  if (has('criado_por_nome')) {
    out.criado_por_nome = nullIfEmptyText(payload.criado_por_nome);
  }

  return out;
}

/**
 * Adapta uma linha de `01_transbordos` para o ViewModel utilizado pelo módulo
 * Industrialização (Transbordo.jsx, TransferViewDialog.jsx, Vasilhames.jsx, etc.).
 */
export function presentIndTransferFromTransbordo(row) {
  if (!row) return null;
  const origins = parseJsonArray(row.origens);
  const destinations = parseJsonArray(row.destinos).map((d) => ({
    type: 'Transbordo',
    ...d,
  }));
  const operadores = normalizeOperadores(row.operadores);

  return {
    id: row.id,
    _entityTable: TRANSBORDOS_TABLE,
    origem_modulo: row.origem_modulo || TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
    transfer_number: row.codigo_transbordo || '',
    codigo_transbordo: row.codigo_transbordo || '',
    date: row.data || null,
    product: row.produto_nome || '',
    produto_id: row.produto_id || null,
    produto_codigo: row.produto_codigo || null,
    client: row.cliente_nome || '',
    cliente_id: row.cliente_id || null,
    operator: operadores.join(', '),
    operadores,
    hr_inicia: row.hr_inicia || null,
    hr_final: row.hr_final || null,
    observations: row.observacoes || '',
    origins,
    destinations,
    destination_type: 'Transbordo',
    volume: parseNumericSafe(row.volume_total) ?? 0,
    mass: parseNumericSafe(row.massa_total) ?? 0,
    driver: '',
    packaging_type: destinations[0]?.packaging_type || '',
    seals: destinations[0]?.seals || '',
    sling: destinations[0]?.sling || '',
    gps: destinations[0]?.gps || '',
    min_test_date: destinations[0]?.min_test_date || '',
    validacao: row.validacao || 'VALIDADO',
    validado_por_id: row.validado_por_id || null,
    validado_por_nome: row.validado_por_nome || null,
    validado_em: row.validado_em || null,
    created_by_id: row.created_by_id || null,
    criado_por_nome: row.criado_por_nome || null,
    created_date: row.created_at || null,
    updated_date: row.updated_at || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

/**
 * Adapta uma linha de `01_expedicao` para o ViewModel utilizado pelo módulo
 * Industrialização (mantendo separação física em `01_expedicao`).
 */
export function presentIndTransferFromExpedicao(row) {
  if (!row) return null;
  const presented = presentExpedicaoRow(row);
  const destinations = presented.destinos.map((d) => ({
    ...d,
    type: 'Expedição',
    placa: d.placa || presented.placa || '',
    barril: d.barril || presented.barril || '',
    driver: d.driver || d.motorista || presented.motorista || '',
    seals: d.seals || d.lacres || presented.lacres || '',
    volume: parseNumericSafe(d.volume ?? presented.volume_total) ?? 0,
    mass: parseNumericSafe(d.mass ?? presented.massa_total) ?? 0,
    tare: parseNumericSafe(d.tare ?? d.tara ?? presented.tara) ?? 0,
    net_weight:
      parseNumericSafe(d.net_weight ?? d.peso_liquido ?? presented.peso_liquido ?? presented.massa_total) ??
      0,
    gross_weight:
      parseNumericSafe(d.gross_weight ?? d.peso_bruto ?? presented.peso_bruto) ?? 0,
  }));

  return {
    id: presented.id,
    _entityTable: EXPEDICAO_TABLE,
    transbordo_id: presented.transbordo_id || null,
    origem_modulo: presented.origem_modulo,
    transfer_number: presented.codigo_expedicao || '',
    codigo_expedicao: presented.codigo_expedicao || '',
    date: presented.data || null,
    product: presented.produto_nome || '',
    produto_id: presented.produto_id || null,
    produto_codigo: presented.produto_codigo || null,
    client: presented.cliente_nome || '',
    cliente_id: presented.cliente_id || null,
    operator: presented.operadores.join(', '),
    operadores: presented.operadores,
    observations: presented.observacoes || '',
    origins: presented.origens,
    destinations,
    destination_type: 'Expedição',
    volume: presented.volume_total,
    mass: presented.massa_total,
    driver: presented.motorista || '',
    placa: presented.placa || '',
    packaging_type: presented.tipo_embalagem || '',
    seals: presented.lacres || '',
    sling: presented.eslinga || '',
    gps: presented.gps || '',
    min_test_date: presented.menor_teste || '',
    validacao: presented.validacao || 'VALIDADO',
    validado_por_id: presented.validado_por_id || null,
    validado_por_nome: presented.validado_por_nome || null,
    validado_em: presented.validado_em || null,
    created_by_id: presented.created_by_id || null,
    criado_por_nome: presented.criado_por_nome || null,
    created_date: presented.created_at || null,
    updated_date: presented.updated_at || null,
    created_at: presented.created_at || null,
    updated_at: presented.updated_at || null,
  };
}
