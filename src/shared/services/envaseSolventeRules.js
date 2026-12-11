/**
 * Regras puras e mapeadores da tabela `01_envase_solvente` (sem dependência de Supabase).
 *
 * Centraliza:
 *   - Predicado estrito para ativação do fluxo (Matéria-Prima + origem GRANEL)
 *   - Predicado do ViewModel da Validação para exibição exclusiva de `01_envase_solvente`
 *   - Mapeamento individual dos tanques/vasilhames de destino para o contrato de colunas
 */

export const ENVASE_SOLVENTE_TABLE = '01_envase_solvente';

export const ENVASE_SOLVENTE_COLUMNS = Object.freeze([
  'id',
  'id_entrada',
  'lote',
  'n_placa',
  'n_barril',
  'volume',
  'densidade',
  'densidade_tabelada',
  'massa',
  'lacres',
  'tara',
  'gps',
  'menor_teste',
  'created_at',
]);

function cleanText(value) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function parseOptionalNumeric(value, decimals = null) {
  if (value === null || value === undefined || value === '') return null;
  const raw =
    typeof value === 'number'
      ? value
      : Number(String(value).trim().replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(raw)) return null;
  return decimals != null ? roundTo(raw, decimals) : raw;
}

function parseOptionalDensity(value) {
  if (value === null || value === undefined || value === '') return null;
  const str = String(value).trim();
  if (!str || str === '-') return null;
  const normalized = str.includes(',')
    ? str.replace(/\./g, '').replace(',', '.')
    : str;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Determina se uma operação da Ordem de Transbordo atende SIMULTANEAMENTE às
 * duas condições obrigatórias para usar `01_envase_solvente`:
 *   1. O produto é uma Matéria-Prima (não PA, não Armazenagem).
 *   2. Sua origem na operação/cadastro está marcada como GRANEL.
 */
export function isMateriaPrimaGranel({
  isMateriaPrima = false,
  produtoAcabado = false,
  origemTipo = '',
  tipo = '',
  tipoRecebimento = '',
  origem = '',
} = {}) {
  if (produtoAcabado) return false;

  const isMp =
    Boolean(isMateriaPrima) ||
    String(origem || '').trim().toUpperCase() === 'MATERIA_PRIMA';
  if (!isMp) return false;

  const ot = String(origemTipo || '').trim().toUpperCase();
  const tr = String(tipoRecebimento || '').trim().toUpperCase();
  const tp = String(tipo || '').trim().toLowerCase();

  return ot === 'GRANEL' || tr === 'GRANEL' || tp === 'granel_transbordo';
}

/**
 * Determina se um ViewModel da tela de Validação representa uma entrada de
 * Matéria-Prima de origem GRANEL vinculada a `01_estoque_produtos`.
 */
export function isValidacaoMpGranel(validacao) {
  if (!validacao) return false;
  if (validacao._sourceTable !== '01_estoque_produtos') return false;

  const origem = String(validacao.origem || '').trim().toUpperCase();
  if (origem !== 'MATERIA_PRIMA') return false;

  const origemTipo = String(validacao.origem_tipo || '').trim().toUpperCase();
  const tipoRec = String(validacao.tipo_recebimento || '').trim().toUpperCase();
  const tipo = String(validacao.tipo || '').trim().toLowerCase();

  return (
    origemTipo === 'GRANEL' ||
    tipoRec === 'GRANEL' ||
    tipo === 'granel_transbordo'
  );
}

/**
 * Mapeia um destino individual da tela de Nova Ordem para o contrato exato de
 * colunas da tabela `01_envase_solvente`.
 */
export function mapDestinoToEnvaseSolventeRow(
  destino,
  {
    idEntrada = null,
    loteEntrada = null,
    densidadePadrao = null,
    densidadeTabelada = false,
  } = {}
) {
  if (!destino || typeof destino !== 'object') {
    throw new Error('Destino de envase inválido.');
  }

  const volumeRaw = destino.volume_total ?? destino.volume;
  const volume = parseOptionalNumeric(volumeRaw, 3);

  const densidade =
    parseOptionalDensity(destino.densidade) ??
    parseOptionalDensity(densidadePadrao);

  const massaRaw = destino.peso_liquido ?? destino.massa;
  const massa = parseOptionalNumeric(massaRaw, 2);

  const tara = parseOptionalNumeric(destino.tara, 2);

  const nPlaca =
    cleanText(destino.n_placa) ??
    cleanText(destino.placa) ??
    cleanText(destino.tanka_codigo);

  const nBarril =
    cleanText(destino.n_barril) ??
    cleanText(destino.barril);

  const lote = cleanText(destino.lote) ?? cleanText(loteEntrada);

  const densTab =
    typeof destino.densidade_tabelada === 'boolean'
      ? destino.densidade_tabelada
      : Boolean(densidadeTabelada);

  const row = {
    lote,
    n_placa: nPlaca,
    n_barril: nBarril,
    volume,
    densidade,
    densidade_tabelada: densTab,
    massa,
    lacres: cleanText(destino.lacres),
    tara,
    gps: cleanText(destino.gps),
    menor_teste: cleanText(destino.menor_teste),
  };

  if (idEntrada !== null && idEntrada !== undefined && idEntrada !== '') {
    row.id_entrada = Number(idEntrada);
  }

  return row;
}

/**
 * Converte a lista de destinos da Ordem de Transbordo em linhas individuais
 * para inserção em `01_envase_solvente`.
 */
export function buildEnvaseSolventeRows(destinos = [], context = {}) {
  const list = Array.isArray(destinos) ? destinos : [];
  if (list.length === 0) {
    throw new Error(
      'Informe ao menos um tanque ou vasilhame de destino para registrar o envase a granel.'
    );
  }
  return list.map((destino) => mapDestinoToEnvaseSolventeRow(destino, context));
}

/** Normaliza identificador de tanque (placa ou barril) para comparação exata. */
export function normalizeTanqueKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

function normalizeTanqueAlnum(value) {
  return normalizeTanqueKey(value).replace(/[^A-Z0-9]/g, '');
}

function extractTanquePrimaryToken(value) {
  const norm = normalizeTanqueKey(value);
  if (!norm) return '';
  return norm.split(/[\s(/\\-]/)[0] || norm;
}

function sortByCreatedAtDesc(rows) {
  return [...rows].sort((a, b) => {
    const ta = Date.parse(a?.created_at || 0) || 0;
    const tb = Date.parse(b?.created_at || 0) || 0;
    return tb - ta;
  });
}

function formatMenorTesteForDateInput(value) {
  if (!value) return '';
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  return str.slice(0, 10);
}

function toFormNumberString(value) {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : String(value).trim();
}

/**
 * Filtra os registros de `01_envase_solvente` correspondentes ao tanque informado
 * (por `n_placa` ou `n_barril`) e retorna SEMPRE o último registro de envase
 * (mais recente por `created_at DESC`).
 */
export function pickLatestEnvaseSolventeByTanque(rows = [], tanqueNumero = '') {
  const key = normalizeTanqueKey(tanqueNumero);
  if (!key || !Array.isArray(rows) || rows.length === 0) return null;

  const exactMatches = rows.filter(
    (row) =>
      row &&
      (normalizeTanqueKey(row.n_placa) === key ||
        normalizeTanqueKey(row.n_barril) === key)
  );
  if (exactMatches.length > 0) {
    return sortByCreatedAtDesc(exactMatches)[0];
  }

  const keyAlnum = normalizeTanqueAlnum(key);
  const relaxedMatches = rows.filter((row) => {
    if (!row) return false;
    const placa = row.n_placa;
    const barril = row.n_barril;
    return (
      (keyAlnum &&
        (normalizeTanqueAlnum(placa) === keyAlnum ||
          normalizeTanqueAlnum(barril) === keyAlnum)) ||
      extractTanquePrimaryToken(placa) === key ||
      extractTanquePrimaryToken(barril) === key
    );
  });

  if (relaxedMatches.length === 0) return null;
  return sortByCreatedAtDesc(relaxedMatches)[0];
}

/**
 * Converte um registro de `01_envase_solvente` para os campos do formulário
 * de Envase de Produção do módulo Industrialização (`EnvaseDialog`).
 */
export function mapEnvaseSolventeToEnvaseFormFields(row) {
  if (!row) return null;
  return {
    barril: row.n_barril != null ? String(row.n_barril).trim() : '',
    volume: toFormNumberString(row.volume),
    tare: toFormNumberString(row.tara),
    seals: row.lacres != null ? String(row.lacres) : '',
    gps: row.gps != null ? String(row.gps) : '',
    min_test_date: formatMenorTesteForDateInput(row.menor_teste),
    source: 'envase_solvente',
  };
}
