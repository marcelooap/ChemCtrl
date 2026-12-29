/**
 * Regras puras e mapeadores da Validação Unificada (sem dependência de Supabase).
 *
 * Centraliza:
 *   - Valores canônicos da coluna `validacao`: 'PENDENTE' | 'VALIDADO'
 *   - Matriz obrigatória de origem → destino → tabela → estado inicial
 *   - Normalização de registros de `01_estoque_produtos`, `01_vasilhames` e
 *     `01_expedicao` para o modelo de visualização das telas de Validação
 *   - Predicados de elegibilidade de estoque/vasilhame disponível
 */

import { alinharLoteGranel } from '../lib/loteGranelValidacao.js';

export const VALIDACAO_STATUS = Object.freeze({
  PENDENTE: 'PENDENTE',
  VALIDADO: 'VALIDADO',
});

export const VALIDACAO_TABELA = Object.freeze({
  ESTOQUE: '01_estoque_produtos',
  VASILHAME: '01_vasilhames',
  EXPEDICAO: '01_expedicao',
});

export const VALIDACAO_MODULO = Object.freeze({
  INDUSTRIALIZACAO: 'INDUSTRIALIZACAO',
  TRANSBORDO: 'TRANSBORDO',
});

export const ORIGEM_OPERACAO = Object.freeze({
  ORDEM_TRANSBORDO: 'ORDEM_TRANSBORDO',
  ORDEM_PRODUCAO: 'ORDEM_PRODUCAO',
  RECEBIMENTO_LOGISTICA: 'RECEBIMENTO_LOGISTICA',
  ESTOQUE_MP_DIRETO: 'ESTOQUE_MP_DIRETO',
  ENTRADAS_DIRETO: 'ENTRADAS_DIRETO',
  VASILHAME_MANUAL: 'VASILHAME_MANUAL',
  TRANSBORDO_DIRETO: 'TRANSBORDO_DIRETO',
});

export const DESTINO_OPERACAO = Object.freeze({
  ESTOQUE_PRODUTOS: 'ESTOQUE_PRODUTOS',
  TANQUE_VASILHAME: 'TANQUE_VASILHAME',
  EXPEDICAO: 'EXPEDICAO',
});

const ORIGENS_QUE_EXIGEM_VALIDACAO = new Set([
  ORIGEM_OPERACAO.ORDEM_TRANSBORDO,
  ORIGEM_OPERACAO.ORDEM_PRODUCAO,
  ORIGEM_OPERACAO.RECEBIMENTO_LOGISTICA,
]);

/**
 * Normaliza qualquer entrada para o domínio estrito 'PENDENTE' | 'VALIDADO'.
 * Nunca retorna valores fora do padrão (como 'Pendente', 'APROVADO', etc.).
 */
export function normalizeValidacaoStatus(value, fallback = VALIDACAO_STATUS.VALIDADO) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (raw === VALIDACAO_STATUS.PENDENTE) return VALIDACAO_STATUS.PENDENTE;
  if (raw === VALIDACAO_STATUS.VALIDADO) return VALIDACAO_STATUS.VALIDADO;
  return fallback === VALIDACAO_STATUS.PENDENTE
    ? VALIDACAO_STATUS.PENDENTE
    : VALIDACAO_STATUS.VALIDADO;
}

/** True se o registro ainda aguarda aprovação (não pode compor estoque/pátio disponível). */
export function isValidacaoPendente(row) {
  return String(row?.validacao ?? '').trim().toUpperCase() === VALIDACAO_STATUS.PENDENTE;
}

/** True se o registro está liberado para integrar estoque/vasilhames operacionais. */
export function isValidacaoAprovada(row) {
  return !isValidacaoPendente(row);
}

/**
 * Cabeçalho da tela de Validação gravado em `01_vasilhames`.
 * Não é o tanque operacional: a unificação do pátio não pode apagá-lo.
 */
export function isCabecalhoValidacaoVasilhame(row) {
  const meta = row?.validacao_meta;
  const parsed =
    meta && typeof meta === 'object'
      ? meta
      : typeof meta === 'string'
        ? (() => {
            try {
              const value = JSON.parse(meta);
              return value && typeof value === 'object' ? value : null;
            } catch {
              return null;
            }
          })()
        : null;
  if (!parsed) return false;
  return Boolean(
    parsed.tipo ||
      parsed.transbordo_payload ||
      parsed.granel_payload ||
      parsed.entrada_payload
  );
}

/**
 * Cabeçalho que já foi materializado ou restaurado.
 * Continua na Validação e sai das listas operacionais do pátio.
 */
export function isCabecalhoHistoricoValidacao(row) {
  if (!isCabecalhoValidacaoVasilhame(row)) return false;
  const meta = row.validacao_meta;
  const parsed = meta && typeof meta === 'object' ? meta : null;
  return parsed?.cabecalho_historico === true || parsed?.restaurado === true;
}

/**
 * Resolve automaticamente a tabela de destino e o valor inicial da coluna `validacao`
 * segundo a Matriz Obrigatória da arquitetura unificada:
 *
 *   - Ordem de Transbordo / Ordem de Produção / Recebimento Logística:
 *       destino Estoque de produtos -> 01_estoque_produtos (PENDENTE)
 *       destino Tanque / Vasilhame  -> 01_vasilhames       (PENDENTE)
 *       destino Expedição           -> 01_expedicao        (PENDENTE)
 *   - Estoque MP -> Novo Produto    -> 01_estoque_produtos (VALIDADO)
 *   - Entradas   -> Nova Entrada    -> 01_estoque_produtos (VALIDADO)
 *   - Cadastro manual Vasilhame     -> 01_vasilhames       (VALIDADO)
 *   - Transbordo direto             -> tabela de destino   (VALIDADO)
 */
export function resolveDestinoEValidacao({ origemOperacao, destinoOperacao }) {
  const origem = String(origemOperacao || '').trim().toUpperCase();
  const destino = String(destinoOperacao || '').trim().toUpperCase();

  let tabela = VALIDACAO_TABELA.ESTOQUE;
  if (destino === DESTINO_OPERACAO.TANQUE_VASILHAME) {
    tabela = VALIDACAO_TABELA.VASILHAME;
  } else if (destino === DESTINO_OPERACAO.EXPEDICAO) {
    tabela = VALIDACAO_TABELA.EXPEDICAO;
  }

  const validacao = ORIGENS_QUE_EXIGEM_VALIDACAO.has(origem)
    ? VALIDACAO_STATUS.PENDENTE
    : VALIDACAO_STATUS.VALIDADO;

  return { tabela, validacao };
}

/**
 * Identifica se os destinos de uma Ordem de Transbordo / Recebimento apontam
 * para tanque/vasilhame (`01_vasilhames`) ou para estoque de produtos (`01_estoque_produtos`).
 */
const TIPOS_DESTINO_VASILHAME = new Set([
  'vasilhame',
  'tanka',
  'tankagem',
  'isotanque',
  'contentor',
  'tanque',
]);

export function inferDestinoOperacao({
  tipo,
  origemTipo,
  transbordoPayload = null,
  entradaPayload = null,
} = {}) {
  const t = String(tipo || '').trim().toLowerCase();
  if (t === 'expedicao') return DESTINO_OPERACAO.EXPEDICAO;

  const destinos = Array.isArray(transbordoPayload?.destinos)
    ? transbordoPayload.destinos
    : Array.isArray(transbordoPayload?.destinations)
      ? transbordoPayload.destinations
      : [];

  if (destinos.length > 0) {
    const hasVasilhame = destinos.some((d) => {
      const te = String(d?.tipo_embalagem || d?.type || '').trim().toLowerCase();
      return TIPOS_DESTINO_VASILHAME.has(te);
    });
    if (hasVasilhame) return DESTINO_OPERACAO.TANQUE_VASILHAME;
    return DESTINO_OPERACAO.ESTOQUE_PRODUTOS;
  }

  const ot = String(origemTipo || '').trim().toLowerCase();
  if (ot === 'vasilhame' || ot === 'tanka' || ot === 'tanque') {
    return DESTINO_OPERACAO.TANQUE_VASILHAME;
  }

  const lotes = Array.isArray(entradaPayload?.lotes) ? entradaPayload.lotes : [];
  if (lotes.length > 0) {
    const firstTipo = String(lotes[0]?.tipo_recebimento || '').trim().toLowerCase();
    if (firstTipo === 'vasilhame') return DESTINO_OPERACAO.TANQUE_VASILHAME;
  }

  return DESTINO_OPERACAO.ESTOQUE_PRODUTOS;
}

function asObject(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * A entrada de granel gravada ao efetivar um transbordo para tanque já está
 * na linha de `01_vasilhames`. Essa entrada não é uma segunda validação.
 */
export function omitEstoqueMaterializadoPorTransbordo(items) {
  const list = Array.isArray(items) ? items : [];
  const entradaIds = new Set();
  for (const item of list) {
    if (item?._sourceTable !== VALIDACAO_TABELA.VASILHAME) continue;
    const entradaId = item?.validacao_meta?.entrada_id;
    if (entradaId) entradaIds.add(String(entradaId));
  }
  if (entradaIds.size === 0) return list;
  return list.filter((item) => {
    if (item?._sourceTable !== VALIDACAO_TABELA.ESTOQUE) return true;
    const legacy = item?.legacy_entrada_id;
    if (!legacy) return true;
    return !entradaIds.has(String(legacy));
  });
}

/** Aplica o lote efetivo às cópias expostas no ViewModel (sem tocar em `validacao_meta`). */
function comLoteGranelAlinhado(view) {
  const { lote, granel, transbordo } = alinharLoteGranel({
    tipo: view.tipo,
    lote: view.lote,
    granel: view.granel_payload,
    transbordo: view.transbordo_payload,
  });
  if (lote === view.lote && granel === view.granel_payload && transbordo === view.transbordo_payload) {
    return view;
  }
  return { ...view, lote, granel_payload: granel, entrada_payload: granel, transbordo_payload: transbordo };
}

function uiStatusFromValidacao(validacao) {
  return normalizeValidacaoStatus(validacao) === VALIDACAO_STATUS.PENDENTE
    ? 'pendente'
    : 'validado';
}

function parseNumericNumero(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const digits = String(value || '').match(/(\d+)/);
  return digits ? Number(digits[1]) : 0;
}

/**
 * Converte uma linha de `01_estoque_produtos` no ViewModel unificado de Validação.
 */
export function presentEstoqueAsValidacao(row) {
  if (!row) return null;
  const meta = asObject(row.validacao_meta) || {};
  const validacao = normalizeValidacaoStatus(row.validacao);
  const granelPayload = asObject(meta.granel_payload) || asObject(meta.entrada_payload) || null;
  const transbordoPayload = asObject(meta.transbordo_payload) || null;
  const tipo =
    meta.tipo ||
    (transbordoPayload ? (granelPayload ? 'granel_transbordo' : 'transbordo') : 'entrada');

  const quantidade =
    Number(row.saldo_inicial ?? row.qtd_nota ?? row.saldo_final) || 0;

  return comLoteGranelAlinhado({
    id: String(row.id),
    _recordId: String(row.id),
    _sourceTable: VALIDACAO_TABELA.ESTOQUE,
    _destinoTipo: DESTINO_OPERACAO.ESTOQUE_PRODUTOS,
    numero: parseNumericNumero(row.id_entrada) || Number(row.id) || 0,
    codigo_referencia: row.id_entrada || String(row.id),
    numero_op: row.numero_op || meta.numero_op || null,
    production_id: row.production_id || meta.production_id || null,
    transbordo_id: row.transbordo_id || null,
    legacy_entrada_id: row.legacy_entrada_id || null,
    tipo,
    validacao,
    status: uiStatusFromValidacao(validacao),
    data: row.data || null,
    cliente_id: row.cliente_id || null,
    cliente_nome: row.cliente_nome || null,
    produto_id: row.produto_id || null,
    produto_nome: row.produto_nome || null,
    produto_codigo: row.produto_codigo || null,
    lote: row.lote || null,
    quantidade,
    unidade_medida: row.unidade_medida || 'kg',
    origem: row.origem || null,
    tipo_recebimento: row.tipo_recebimento || null,
    origem_tipo:
      meta.origem_tipo ||
      (row.tipo_recebimento ? String(row.tipo_recebimento).toLowerCase() : null),
    observacao: row.observations || meta.observacao || null,
    nota_fiscal: row.nota_fiscal || null,
    granel_payload: granelPayload,
    entrada_payload: granelPayload,
    transbordo_payload: transbordoPayload,
    validacao_meta: meta,
    criado_por_id: row.created_by_id || null,
    criado_por_nome: row.criado_por_nome || meta.criado_por_nome || null,
    validado_por_id: row.validado_por_id || null,
    validado_por_nome: row.validado_por_nome || null,
    validado_em: row.validado_em || null,
    created_at: row.created_at || null,
    created_date: row.created_at || null,
    updated_at: row.updated_at || null,
  });
}

/**
 * Converte uma linha de `01_vasilhames` no ViewModel unificado de Validação.
 */
export function presentVasilhameAsValidacao(row) {
  if (!row) return null;
  const meta = asObject(row.validacao_meta) || {};
  const validacao = normalizeValidacaoStatus(row.validacao);
  const granelPayload = asObject(meta.granel_payload) || asObject(meta.entrada_payload) || null;
  const transbordoPayload = asObject(meta.transbordo_payload) || null;
  const isFromOp = Boolean(row.production_id || row.numero_op) && row.origem === 'INDUSTRIALIZACAO';
  const tipo =
    meta.tipo ||
    (isFromOp
      ? 'producao'
      : transbordoPayload
        ? granelPayload
          ? 'granel_transbordo'
          : 'transbordo'
        : 'entrada');

  return comLoteGranelAlinhado({
    id: String(row.id),
    _recordId: String(row.id),
    _sourceTable: VALIDACAO_TABELA.VASILHAME,
    _destinoTipo: DESTINO_OPERACAO.TANQUE_VASILHAME,
    numero:
      Number(row.id_registro) ||
      parseNumericNumero(row.numero_op) ||
      0,
    codigo_referencia:
      row.numero_op ||
      (row.id_registro != null ? `#${row.id_registro}` : row.placa || String(row.id)),
    numero_op: row.numero_op || null,
    production_id: row.production_id || null,
    transbordo_id: row.transbordo_id || null,
    tipo,
    validacao,
    status: uiStatusFromValidacao(validacao),
    status_operacional: row.status || 'No Pátio',
    data:
      meta.data ||
      (row.created_at ? String(row.created_at).slice(0, 10) : null),
    cliente_id: row.cliente_id || null,
    cliente_nome: row.cliente_nome || null,
    produto_id: row.produto_id || null,
    produto_nome: row.produto_nome || null,
    produto_codigo: row.produto_codigo || null,
    lote: row.lote || null,
    quantidade: Number(row.volume) || 0,
    unidade_medida: 'L',
    origem: row.origem || null,
    origem_tipo:
      meta.origem_tipo ||
      (isFromOp ? 'producao' : row.tipo_origem_cadastro || 'vasilhame'),
    placa: row.placa || null,
    barril: row.barril || null,
    tipo_vasilhame: row.tipo || null,
    observacao: row.observacao || null,
    granel_payload: granelPayload,
    entrada_payload: granelPayload,
    transbordo_payload: transbordoPayload,
    validacao_meta: meta,
    criado_por_id: row.created_by_id || null,
    criado_por_nome: row.criado_por_nome || row.responsavel || meta.criado_por_nome || null,
    validado_por_id: row.validado_por_id || null,
    validado_por_nome: row.validado_por_nome || null,
    validado_em: row.validado_em || null,
    created_at: row.created_at || null,
    created_date: row.created_at || null,
    updated_at: row.updated_at || null,
  });
}

/**
 * Converte uma linha de `01_expedicao` no ViewModel unificado de Validação.
 */
export function presentExpedicaoAsValidacao(row) {
  if (!row) return null;
  const validacao = normalizeValidacaoStatus(row.validacao);
  const origins = Array.isArray(row.origens)
    ? row.origens
    : Array.isArray(row.origins)
      ? row.origins
      : [];
  const rawDestinations = Array.isArray(row.destinos)
    ? row.destinos
    : Array.isArray(row.destinations)
      ? row.destinations
      : [];
  const destinations =
    rawDestinations.length > 0
      ? rawDestinations
      : [
          {
            type: 'Expedição',
            placa: row.placa || '',
            barril: row.barril || '',
            driver: row.motorista || row.driver || '',
            volume: Number(row.volume_total ?? row.volume) || 0,
            mass: Number(row.massa_total ?? row.mass) || 0,
            tare: Number(row.tara) || 0,
            net_weight: Number(row.peso_liquido ?? row.massa_total) || 0,
            gross_weight: Number(row.peso_bruto) || 0,
            seals: row.lacres || '',
          },
        ];

  const totalVol =
    Number(row.volume_total ?? row.volume) ||
    destinations.reduce((s, d) => s + (Number(d?.volume) || 0), 0) ||
    origins.reduce((s, o) => s + (Number(o?.volume_used ?? o?.volume_retirado) || 0), 0);

  const lote =
    row.lote ||
    origins
      .map((o) => o?.lote || o?.lot)
      .filter(Boolean)
      .join(' / ') ||
    null;

  const codigo = row.codigo_expedicao || row.transfer_number || String(row.id);
  const dataOp = row.data || row.date || null;
  const produtoNome = row.produto_nome || row.product || null;
  const clienteNome = row.cliente_nome || row.client || null;
  const observacao = row.observacoes ?? row.observations ?? null;
  const operadores = Array.isArray(row.operadores)
    ? row.operadores
    : row.operator
      ? [row.operator]
      : [];
  const createdAt = row.created_at || row.created_date || null;
  const updatedAt = row.updated_at || row.updated_date || null;

  return {
    id: String(row.id),
    _recordId: String(row.id),
    _sourceTable: VALIDACAO_TABELA.EXPEDICAO,
    _destinoTipo: DESTINO_OPERACAO.EXPEDICAO,
    numero: parseNumericNumero(codigo) || 0,
    codigo_referencia: codigo,
    numero_op: null,
    production_id: null,
    transbordo_id: row.transbordo_id ? String(row.transbordo_id) : String(row.id),
    expedicao_id: String(row.id),
    tipo: 'expedicao',
    validacao,
    status: uiStatusFromValidacao(validacao),
    data: dataOp ? String(dataOp).slice(0, 10) : null,
    cliente_id: row.cliente_id || null,
    cliente_nome: clienteNome,
    produto_id: row.produto_id || null,
    produto_nome: produtoNome,
    produto_codigo: row.produto_codigo || null,
    lote,
    quantidade: totalVol,
    unidade_medida: 'L',
    origem: row.origem_modulo || 'INDUSTRIALIZACAO',
    origem_tipo: 'expedicao',
    observacao,
    granel_payload: null,
    entrada_payload: null,
    transbordo_payload: {
      modo: 'expedicao',
      destination_type: 'Expedição',
      product: produtoNome,
      client: clienteNome,
      date: dataOp ? String(dataOp).slice(0, 10) : null,
      operator: operadores[0] || row.operator || null,
      operadores,
      observations: observacao || '',
      origins,
      destinations,
      transfer_number: codigo,
      codigo_expedicao: codigo,
      transbordo_id: row.transbordo_id || null,
    },
    validacao_meta: null,
    criado_por_id: row.created_by_id || null,
    criado_por_nome: row.criado_por_nome || operadores[0] || row.operator || null,
    validado_por_id: row.validado_por_id || null,
    validado_por_nome: row.validado_por_nome || null,
    validado_em: row.validado_em || null,
    created_at: createdAt,
    created_date: createdAt,
    updated_at: updatedAt,
  };
}
