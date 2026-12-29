import { chemflowSupabase } from "@/services/supabase/chemflow";
import { base44 } from "@industrializacao/api/base44Client";
import { buildMpStockPayload } from "@industrializacao/lib/mpStockForm";
import {
  lotesLabelFromOrigens,
  persistOperacaoFromValidacao,
  resumoQuantidadeValidacao,
} from "@transbordo/lib/validacaoTransbordo";
import { resolveProdutoHeaderPatch } from "@transbordo/lib/validacaoProduto";
import { sincronizarLoteGranelEditado } from "@shared/lib/loteGranelValidacao";
import { allocateMpEntryIds } from "@industrializacao/lib/allocateMpEntryId";
import {
  createEntradaFromMpRows,
  deleteEntradaLinkedToMp,
  granelPesagemFields,
  linkExistingEntradaToMp,
} from "@industrializacao/lib/syncMpEntradaTransbordo";
import {
  applyTankagemDestinosToIndContainers,
  applyTankEntriesToMpRows,
} from "@industrializacao/lib/syncIndTankagemFromValidacao";
import {
  buildVasilhamesTankagemPa,
  isProdutoAcabadoDaOrdem,
  isValidacaoPaGranel,
  saveVasilhamesTankagemPa,
} from "@industrializacao/lib/paValidacaoOrdem";
import {
  isExpedicaoValidacao,
  persistIndExpedicaoFromValidacao,
  resumoQuantidadeExpedicao,
} from "@industrializacao/lib/persistIndExpedicaoFromValidacao";
import { parseArr } from "@industrializacao/lib/indTransferEffects";
import {
  ORIGEM_INDUSTRIALIZACAO,
  produtoIdentityKey,
} from "@transbordo/lib/cadastroProdutosCentral";
import {
  VALIDACAO_MODULO,
  VALIDACAO_STATUS,
  VALIDACAO_TABELA,
  ORIGEM_OPERACAO,
  inferDestinoOperacao,
  resolveDestinoEValidacao,
  getValidacaoUnificadaById,
  aprovarRegistroValidacaoAtomico,
  excluirValidacaoUnificada,
  presentEstoqueAsValidacao,
  presentVasilhameAsValidacao,
  presentExpedicaoAsValidacao,
} from "@shared/services/validacaoUnificada";
import {
  atualizarEnvasesPendentes,
  buildEnvaseSolventeRows,
  excluirEntradaGranelPendente,
  isMateriaPrimaGranel,
  isValidacaoMpGranel,
  registrarEntradaGranelComEnvases,
} from "@shared/services/envaseSolvente";

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

function asObject(v) {
  if (v == null) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }
  return typeof v === "object" ? v : null;
}

function resumoFromPayload(payload) {
  const data = asObject(payload) || payload || {};
  const lotes = Array.isArray(data?.lotes) && data.lotes.length
    ? data.lotes
    : data?.lote
      ? [data]
      : [];
  const first = lotes[0] || {};
  const quantidade = lotes.reduce((s, l) => s + (Number(l.quantidade) || 0), 0);
  return {
    lote: first.lote || data?.lote || "",
    quantidade,
    unidade_medida: first.unidade_medida || data?.unidade_medida || "",
  };
}

export function parseEntradaPayload(payload) {
  return asObject(payload) || payload || null;
}

function buildIndProdutoIndex({ produtosInd = [], produtosArmazenagemOnly = [] } = {}) {
  const toKeys = (list) =>
    new Set(
      list
        .map((p) => produtoIdentityKey(p.codigo, p.produto))
        .filter((k) => k !== "|")
    );
  return {
    armOnly: toKeys(produtosArmazenagemOnly || []),
    // Cadastro puro de Industrialização (matéria-prima / PA Ind).
    indKeys: toKeys(
      (produtosInd || []).filter(
        (p) => String(p?.origem || "").toUpperCase() === ORIGEM_INDUSTRIALIZACAO
      )
    ),
  };
}

function isVisivelNaValidacaoInd(validacao, codigo, nome, { armOnly, indKeys }) {
  // Expedição da Ordem sempre fila na Validação da Industrialização.
  if (isExpedicaoValidacao(validacao) || validacao.tipo === "expedicao") {
    return true;
  }
  if (isValidacaoPaGranel(validacao.tipo, asObject(validacao.transbordo_payload))) {
    return true;
  }
  const key = produtoIdentityKey(codigo, nome);
  if (key !== "|" && armOnly.has(key)) return false;
  if (key !== "|" && indKeys.has(key)) return true;

  // AMBOS / legado: só entra se o payload marcar destino Industrialização/MP.
  const payload = parseEntradaPayload(validacao.entrada_payload);
  const payloadOrigem = String(payload?.origem || "").toLowerCase();
  return (
    payloadOrigem === "industrializacao" || payloadOrigem === "materia_prima"
  );
}

/**
 * Validação da Industrialização: só matéria-prima / produtos do módulo Ind.
 * Produtos cadastrados apenas em Armazenagem (Transbordo) ficam de fora —
 * devem aparecer só em /chemflow/validacao.
 */
export function belongsToValidacaoIndustrializacao(validacao, options = {}) {
  if (!validacao) return false;
  return isVisivelNaValidacaoInd(
    validacao,
    validacao.produto_codigo,
    validacao.produto_nome,
    buildIndProdutoIndex(options)
  );
}

export function filterValidacoesIndustrializacao(
  validacoes,
  { produtosInd = [], produtosArmazenagemOnly = [] } = {}
) {
  return (validacoes || []).filter((v) =>
    belongsToValidacaoIndustrializacao(v, {
      produtosInd,
      produtosArmazenagemOnly,
    })
  );
}

/**
 * Produtos que podem substituir o da validação sem tirá-la da fila da
 * Industrialização nem misturar matéria-prima com produto acabado.
 */
export function produtosEditaveisValidacaoInd(
  validacao,
  { produtosInd = [], produtosArmazenagemOnly = [], produtosMp = [], produtosPa = [], recipes = [] } = {}
) {
  if (!validacao) return [];
  const transbordo = asObject(validacao.transbordo_payload);
  const paKeys = new Set(produtosPa.map((p) => produtoIdentityKey(p.codigo, p.produto)));
  const atualKey = produtoIdentityKey(validacao.produto_codigo, validacao.produto_nome);
  const atualSemCodigoPa =
    !validacao.produto_codigo &&
    produtosPa.some(
      (p) => produtoIdentityKey("", p.produto) === atualKey && atualKey !== "|"
    );
  const usaPa =
    isExpedicaoValidacao(validacao) ||
    validacao.tipo === "producao" ||
    isValidacaoPaGranel(validacao.tipo, transbordo) ||
    paKeys.has(atualKey) ||
    atualSemCodigoPa ||
    isProdutoAcabadoDaOrdem(
      {
        codigo: validacao.produto_codigo,
        nome: validacao.produto_nome,
        cliente: validacao.cliente_nome,
      },
      recipes
    );
  const index = buildIndProdutoIndex({ produtosInd, produtosArmazenagemOnly });
  let candidates = produtosPa;
  if (!usaPa) {
    const cadastroMp = produtosInd.filter(
      (p) => !paKeys.has(produtoIdentityKey(p.codigo, p.produto))
    );
    candidates = [...produtosMp, ...cadastroMp];
  }
  return candidates.filter((p) =>
    isVisivelNaValidacaoInd(validacao, p.codigo, p.produto, index)
  );
}

export function isValidacaoIndEntrada(validacao) {
  return !validacao?.tipo || validacao.tipo === "entrada";
}

export function toValidacaoViewModel(validacao) {
  if (!validacao) return null;
  const tipo = validacao.tipo || "entrada";
  return {
    ...validacao,
    tipo,
    granel_payload: parseEntradaPayload(validacao.entrada_payload),
    transbordo_payload: parseEntradaPayload(validacao.transbordo_payload),
  };
}

export function resumoQuantidadeValidacaoInd(validacao) {
  if (isValidacaoIndEntrada(validacao)) {
    return resumoFromPayload(validacao?.entrada_payload);
  }
  if (isExpedicaoValidacao(validacao) || validacao?.tipo === "expedicao") {
    return resumoQuantidadeExpedicao(validacao);
  }
  return resumoQuantidadeValidacao(toValidacaoViewModel(validacao));
}

export function entradaPayloadToMpRows(payload) {
  const data = asObject(payload) || payload || {};
  const lotes = Array.isArray(data?.lotes) && data.lotes.length
    ? data.lotes
    : [];
  return lotes.map((lote) => {
    const tipo = lote.tipo_recebimento || (lote.embalado ? "embalado" : "");
    const qty = Number(lote.quantidade) || 0;
    const qtdNf = (() => {
      const nf = Number(lote.quantidade_nf ?? lote.quantidade_declarada);
      return Number.isFinite(nf) && nf > 0 ? nf : null;
    })();
    const form = {
      mp_name: lote.produto_nome || data.produto_nome || "",
      mp_code: lote.produto_codigo || data.produto_codigo || "",
      client: data.cliente_nome || "",
      lot: lote.lote || "",
      nota_fiscal: lote.nota_fiscal || "",
      supplier: lote.fornecedor || data.fornecedor || "",
      unit: lote.unidade_medida || "kg",
      unit_price: lote.preco_unitario || 0,
      entry_date: data.data || null,
      manufacture_date: lote.data_fabricacao || data.data_fabricacao || "",
      expiry_date: lote.data_validade || data.data_validade || "",
      initial_stock: qty,
      current_stock: qty,
      density: parseFloat(lote.densidade) || 0,
      observations: "",
      tank_storage: false,
      tank_entries: [],
      packaging_type: tipo === "embalado" ? "embalado" : tipo === "vasilhame" ? "vasilhame" : "",
      packaging_capacity: tipo === "embalado" ? lote.peso_liquido || "" : "",
      packaging_quantity: tipo === "embalado" ? lote.quantidade_embalagens || 0 : 0,
      status_wms: !!data.status_wms,
      ...(qtdNf != null
        ? { quantidade_nf: qtdNf, quantidade_declarada: qtdNf }
        : {}),
    };
    return buildMpStockPayload(form, { isEditing: false });
  });
}

function mpRowsFromOperacao(validacao) {
  const granel = asObject(validacao?.entrada_payload) || validacao?.entrada_payload;
  const fromGranel = entradaPayloadToMpRows(granel);
  if (fromGranel.length > 0) return fromGranel;

  const transbordo = asObject(validacao?.transbordo_payload) || {};
  const view = toValidacaoViewModel(validacao);
  const resumo = resumoQuantidadeValidacaoInd(view);
  const origem = transbordo?.origens?.[0] || {};
  const qty = Number(resumo.quantidade) || Number(validacao?.quantidade) || 0;
  return [
    buildMpStockPayload(
      {
        mp_name: validacao?.produto_nome || transbordo?.produto_nome || "",
        mp_code: validacao?.produto_codigo || transbordo?.produto_codigo || "",
        client: validacao?.cliente_nome || transbordo?.cliente_nome || "",
        lot: validacao?.lote || origem.lote || "",
        nota_fiscal: origem.nota_fiscal || "",
        supplier: granel?.fornecedor || "",
        unit: resumo.unidade_medida || "kg",
        unit_price: 0,
        entry_date: validacao?.data || null,
        manufacture_date: granel?.data_fabricacao || "",
        expiry_date: granel?.data_validade || "",
        initial_stock: qty,
        current_stock: qty,
        density: transbordo?.densidade || "",
        observations: "",
        tank_storage: false,
        tank_entries: [],
        packaging_type: "",
        packaging_capacity: "",
        packaging_quantity: 0,
        status_wms: false,
      },
      { isEditing: false }
    ),
  ];
}

function isDuplicateMpEntryId(err) {
  const msg = String(err?.message || err || "");
  return (
    msg.includes("uq_estoque_mp_entry_id") ||
    msg.includes("uq_ind_estoque_mp_entry_id") ||
    msg.includes("duplicate key")
  );
}

function approxQty(a, b) {
  return Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.051;
}

/** Reusa MP já criada (retry de validação / edição) em vez de gerar novo E-code. */
async function findExistingMpForPayload(payload) {
  const lot = String(payload?.lot || "").trim();
  const code = String(payload?.mp_code || "").trim();
  const name = String(payload?.mp_name || "").trim();
  const nf = String(payload?.nota_fiscal || "").trim();
  if (!lot && !nf) return null;

  const query = {};
  if (lot) query.lot = lot;
  if (code) query.mp_code = code;
  if (nf) query.nota_fiscal = nf;

  let matches = [];
  try {
    matches = await base44.entities.RawMaterialStock.filter(query);
  } catch {
    return null;
  }

  const qty = Number(payload?.initial_stock ?? payload?.current_stock) || 0;
  const candidates = (matches || []).filter((row) => {
    if (!row?.id) return false;
    if (name && String(row.mp_name || "").trim() !== name && !code) return false;
    if (nf && String(row.nota_fiscal || "").trim() !== nf) return false;
    if (lot && String(row.lot || "").trim() !== lot) return false;
    return approxQty(row.initial_stock ?? row.current_stock, qty);
  });
  if (candidates.length === 0) return null;

  return [...candidates].sort((a, b) => {
    const da = new Date(a.created_date || a.created_at || 0).getTime();
    const db = new Date(b.created_date || b.created_at || 0).getTime();
    return da - db;
  })[0];
}

/**
 * @returns {Promise<{ rows: object[], createdIds: string[] }>}
 */
async function createMpStockRows(payloads, criadoPor) {
  const reused = [];
  const toCreate = [];
  const createIndex = [];

  for (let i = 0; i < (payloads || []).length; i += 1) {
    const existing = await findExistingMpForPayload(payloads[i]);
    if (existing) {
      reused[i] = existing;
    } else {
      createIndex.push(i);
      toCreate.push(payloads[i]);
    }
  }

  if (toCreate.length === 0) {
    return { rows: reused.filter(Boolean), createdIds: [] };
  }

  let lastErr;
  let createdBatch = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const entryIds = await allocateMpEntryIds(
      base44.entities.RawMaterialStock,
      toCreate.length,
      { offset: attempt * toCreate.length }
    );
    const rows = toCreate.map((row, i) => {
      const { id: _omitId, entry_id: _omitEntry, ...rest } = row;
      return {
        ...rest,
        entry_id: entryIds[i],
        created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
      };
    });
    try {
      const created = await base44.entities.RawMaterialStock.bulkCreate(rows);
      createdBatch = (created || []).map((row, i) => ({ ...rows[i], ...row }));
      break;
    } catch (err) {
      lastErr = err;
      if (!isDuplicateMpEntryId(err) || attempt === 3) throw err;
    }
  }
  if (!createdBatch) throw lastErr;

  const result = new Array(payloads.length);
  for (let i = 0; i < payloads.length; i += 1) {
    if (reused[i]) result[i] = reused[i];
  }
  createIndex.forEach((payloadIdx, batchIdx) => {
    result[payloadIdx] = createdBatch[batchIdx];
  });
  return {
    rows: result.filter(Boolean),
    createdIds: createdBatch.map((row) => row?.id).filter(Boolean),
  };
}

async function rollbackMpRows(rows) {
  for (const row of rows || []) {
    if (!row?.id) continue;
    try {
      await deleteEntradaLinkedToMp(row.id);
    } catch (err) {
      console.error("[validacaoIndustrializacao] rollback entrada:", err);
    }
    try {
      await base44.entities.RawMaterialStock.delete(row.id);
    } catch (err) {
      console.error("[validacaoIndustrializacao] rollback mp:", err);
    }
  }
}

export async function criarValidacaoIndustrializacao({
  tipo = "entrada",
  header,
  origemTipo,
  entradaPayload = null,
  granelPayload = null,
  transbordoPayload = null,
  criadoPor = null,
  isMateriaPrima = true,
  densidadeTabelada = false,
}) {
  const granel = granelPayload || entradaPayload;
  if ((tipo === "entrada" || tipo === "granel_transbordo") && !granel) {
    throw new Error("entradaPayload obrigatório");
  }
  if ((tipo === "transbordo" || tipo === "expedicao") && !transbordoPayload) {
    throw new Error("transbordoPayload obrigatório");
  }

  const view = {
    tipo,
    origem_tipo: origemTipo,
    granel_payload: granel,
    transbordo_payload: transbordoPayload,
  };
  const resumo =
    tipo === "expedicao"
      ? resumoQuantidadeExpedicao(view)
      : isValidacaoIndEntrada(view)
        ? resumoFromPayload(granel)
        : resumoQuantidadeValidacao(view);
  const lote =
    (tipo === "entrada" || tipo === "granel_transbordo") && granel
      ? granel.lote || granel.lotes?.[0]?.lote || resumo.lote
      : tipo === "expedicao"
        ? transbordoPayload?.origins?.[0]?.lot ||
          transbordoPayload?.origens?.[0]?.lote ||
          resumo.lote ||
          ""
        : transbordoPayload?.origens?.[0]?.lote || resumo.lote || "";

  const validacaoMetaBase = {
    tipo,
    origem_tipo: origemTipo || null,
    data: header?.data || granel?.data || transbordoPayload?.data || null,
    entrada_payload: granel || null,
    granel_payload: granel || null,
    transbordo_payload: transbordoPayload || null,
    criado_por_nome: criadoPor?.nome || null,
  };

  // Fluxo exclusivo: Matéria-Prima com origem GRANEL + destinos na Ordem de Transbordo.
  // Grava atomicamente:
  //   1) Registro principal da entrada em `01_estoque_produtos` (PENDENTE)
  //   2) N registros individuais em `01_envase_solvente` vinculados ao mesmo `id_entrada`
  const mpGranelFlow = isMateriaPrimaGranel({
    isMateriaPrima,
    produtoAcabado: Boolean(transbordoPayload?.produto_acabado_industrializacao),
    origemTipo,
    tipo,
    tipoRecebimento: granel?.tipo_recebimento,
  });

  if (mpGranelFlow && tipo === "granel_transbordo") {
    const destinos = Array.isArray(transbordoPayload?.destinos)
      ? transbordoPayload.destinos
      : [];
    const mappedRows = granel ? entradaPayloadToMpRows(granel) : mpRowsFromOperacao(view);
    const baseMp = (mappedRows.length > 0 ? mappedRows : mpRowsFromOperacao(view))[0] || {};
    const firstLote = Array.isArray(granel?.lotes) && granel.lotes.length > 0
      ? granel.lotes[0]
      : granel || {};

    const saldoInicial =
      Number(baseMp.initial_stock ?? granel?.saldo_inicial ?? granel?.quantidade ?? resumo.quantidade) || 0;
    const qtdNota =
      Number(firstLote?.quantidade_nf ?? firstLote?.quantidade_declarada ?? saldoInicial) || saldoInicial;
    const precoUnitario =
      firstLote?.preco_unitario ?? granel?.preco_unitario ?? baseMp.unit_price ?? null;
    const custoTotal =
      granel?.custo_total ??
      (Number(precoUnitario) > 0 && saldoInicial > 0
        ? Number(precoUnitario) * saldoInicial
        : null);

    const densidadePadrao =
      transbordoPayload?.densidade ||
      granel?.densidade ||
      firstLote?.densidade ||
      baseMp.density ||
      null;
    const densTabeladaEfetiva = Boolean(
      densidadeTabelada || granel?.densidade_tabelada
    );

    const envaseRows = buildEnvaseSolventeRows(destinos, {
      loteEntrada: lote || baseMp.lot || null,
      densidadePadrao,
      densidadeTabelada: densTabeladaEfetiva,
    });

    const entradaPayloadRpc = {
      origem: "MATERIA_PRIMA",
      tipo_recebimento: "GRANEL",
      produto_id: header?.produto_id || granel?.produto_id || null,
      produto_codigo:
        header?.produto_codigo || baseMp.mp_code || granel?.produto_codigo || null,
      produto_nome:
        header?.produto_nome || baseMp.mp_name || granel?.produto_nome || "Matéria-prima",
      cliente_id: header?.cliente_id || granel?.cliente_id || null,
      cliente_nome:
        header?.cliente_nome || baseMp.client || granel?.cliente_nome || null,
      fornecedor: baseMp.supplier || granel?.fornecedor || null,
      data:
        header?.data ||
        baseMp.entry_date ||
        granel?.data ||
        new Date().toISOString().split("T")[0],
      nota_fiscal: baseMp.nota_fiscal || granel?.nota_fiscal || null,
      qtd_nota: qtdNota,
      unidade_medida: baseMp.unit || granel?.unidade_medida || "kg",
      lote: lote || baseMp.lot || null,
      data_fabricacao: baseMp.manufacture_date || granel?.data_fabricacao || null,
      data_validade: baseMp.expiry_date || granel?.data_validade || null,
      validade_indeterminada: Boolean(
        firstLote?.validade_indeterminada || granel?.validade_indeterminada
      ),
      densidade: densidadePadrao,
      preco_unitario: precoUnitario,
      custo_total: custoTotal,
      status_wms: Boolean(baseMp.status_wms || granel?.status_wms),
      granel_pesagem: Boolean(granel?.granel_pesagem ?? true),
      granel_ticket: granel?.granel_ticket || null,
      granel_peso_bruto: granel?.granel_peso_bruto ?? null,
      granel_validacao_bruto: granel?.granel_validacao_bruto ?? null,
      granel_peso_liquido: granel?.granel_peso_liquido ?? null,
      granel_validacao_liquido: granel?.granel_validacao_liquido ?? null,
      granel_erro_admissivel: granel?.granel_erro_admissivel ?? null,
      granel_peso_minimo: granel?.granel_peso_minimo ?? null,
      granel_peso_maximo: granel?.granel_peso_maximo ?? null,
      granel_margem: granel?.granel_margem || null,
      saldo_inicial: saldoInicial,
      saldo_embalado: saldoInicial,
      saldo_tanque: 0,
      saldo_tanka: 0,
      observations: baseMp.observations || transbordoPayload?.observacoes || null,
      tank_storage: false,
      tanque_mp: null,
      created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
      criado_por_nome: criadoPor?.nome || null,
      numero_op: header?.numero_op || null,
      production_id: header?.production_id || null,
      validacao: VALIDACAO_STATUS.PENDENTE,
      validacao_meta: validacaoMetaBase,
    };

    const { entrada } = await registrarEntradaGranelComEnvases({
      entradaPayload: entradaPayloadRpc,
      destinos: envaseRows,
    });
    return presentEstoqueAsValidacao(entrada);
  }

  const destinoOperacao = inferDestinoOperacao({
    tipo,
    origemTipo,
    transbordoPayload,
    entradaPayload: granel,
  });
  const origemOperacao =
    tipo === "entrada"
      ? ORIGEM_OPERACAO.RECEBIMENTO_LOGISTICA
      : ORIGEM_OPERACAO.ORDEM_TRANSBORDO;
  const { tabela, validacao } = resolveDestinoEValidacao({
    origemOperacao,
    destinoOperacao,
  });

  // 1. Expedição -> grava diretamente em 01_expedicao com validacao = 'PENDENTE'
  if (tabela === VALIDACAO_TABELA.EXPEDICAO || tipo === "expedicao") {
    const origins = parseArr(transbordoPayload?.origins);
    const destinations = parseArr(transbordoPayload?.destinations);
    const expedicaoRecord = {
      origem_modulo: "INDUSTRIALIZACAO",
      data:
        header?.data ||
        transbordoPayload?.date ||
        transbordoPayload?.data ||
        new Date().toISOString().split("T")[0],
      produto_nome:
        header?.produto_nome ||
        transbordoPayload?.product ||
        transbordoPayload?.produto_nome ||
        "Produto",
      produto_id: header?.produto_id || transbordoPayload?.produto_id || null,
      produto_codigo:
        header?.produto_codigo || transbordoPayload?.produto_codigo || null,
      cliente_nome:
        header?.cliente_nome ||
        transbordoPayload?.client ||
        transbordoPayload?.cliente_nome ||
        null,
      cliente_id: header?.cliente_id || transbordoPayload?.cliente_id || null,
      operadores: criadoPor?.nome
        ? [criadoPor.nome]
        : transbordoPayload?.operator
          ? [transbordoPayload.operator]
          : [],
      observacoes:
        transbordoPayload?.observations || transbordoPayload?.observacao || null,
      origens: origins,
      destinos: destinations,
      volume_total: Number(resumo.quantidade) || 0,
      created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
      criado_por_nome: criadoPor?.nome || null,
      validacao,
    };
    const created = await base44.entities.Expedicao.create(expedicaoRecord);
    return presentExpedicaoAsValidacao(created);
  }

  const validacaoMeta = {
    tipo,
    origem_tipo: origemTipo || null,
    data: header?.data || granel?.data || transbordoPayload?.data || null,
    entrada_payload: granel || null,
    granel_payload: granel || null,
    transbordo_payload: transbordoPayload || null,
    criado_por_nome: criadoPor?.nome || null,
  };

  // 2. Destino Tanque / Vasilhame -> grava diretamente em 01_vasilhames (PENDENTE)
  if (tabela === VALIDACAO_TABELA.VASILHAME) {
    const destinos = Array.isArray(transbordoPayload?.destinos)
      ? transbordoPayload.destinos
      : [];
    const firstDest = destinos[0] || {};
    const created = await base44.entities.Container.create({
      op_number: header?.numero_op || transbordoPayload?.numero_op || null,
      production_id: header?.production_id || transbordoPayload?.production_id || null,
      container_number: firstDest.placa || firstDest.tanka_codigo || null,
      barril_number: firstDest.barril || null,
      product:
        header?.produto_nome ||
        granel?.produto_nome ||
        transbordoPayload?.produto_nome ||
        "Produto",
      produto_codigo:
        header?.produto_codigo ||
        granel?.produto_codigo ||
        transbordoPayload?.produto_codigo ||
        null,
      client:
        header?.cliente_nome ||
        granel?.cliente_nome ||
        transbordoPayload?.cliente_nome ||
        null,
      lot: lote || null,
      type: firstDest.tipo_embalagem || "Vasilhame",
      volume:
        Number(firstDest.volume_total ?? firstDest.volume ?? resumo.quantidade) || 0,
      tare: firstDest.tara ?? null,
      net_weight: firstDest.peso_liquido ?? null,
      gross_weight: firstDest.peso_bruto ?? null,
      seals: firstDest.lacres || null,
      sling: firstDest.eslinga || null,
      gps: firstDest.gps || null,
      min_test_date: firstDest.menor_teste || null,
      observacao: firstDest.observacao || transbordoPayload?.observacoes || null,
      operator: criadoPor?.nome || null,
      status: "No Pátio",
      is_fractional: Boolean(firstDest.fracionado),
      tipo_origem_cadastro: tipo === "entrada" ? "recebimento" : "transbordo",
      created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
      criado_por_nome: criadoPor?.nome || null,
      validacao,
      validacao_meta: validacaoMeta,
    });
    return presentVasilhameAsValidacao(created);
  }

  // 3. Destino Estoque de produtos -> grava diretamente em 01_estoque_produtos (PENDENTE)
  const mappedRows = granel ? entradaPayloadToMpRows(granel) : mpRowsFromOperacao(view);
  const rowsToInsert = (mappedRows.length > 0 ? mappedRows : mpRowsFromOperacao(view)).map(
    (row) => ({
      ...row,
      created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
      criado_por_nome: criadoPor?.nome || null,
      numero_op: header?.numero_op || null,
      production_id: header?.production_id || null,
      validacao,
      validacao_meta: validacaoMeta,
    })
  );

  const created =
    rowsToInsert.length === 1
      ? [await base44.entities.RawMaterialStock.create(rowsToInsert[0])]
      : await base44.entities.RawMaterialStock.bulkCreate(rowsToInsert);

  const first = created[0];
  const rowId = first?.estoque_produtos_id || first?.id;
  if (rowId && chemflowSupabase) {
    const { data: rawRow } = await chemflowSupabase
      .from(VALIDACAO_TABELA.ESTOQUE)
      .select("*")
      .eq("id", rowId)
      .maybeSingle();
    if (rawRow) return presentEstoqueAsValidacao(rawRow);
  }
  return presentEstoqueAsValidacao({
    ...first,
    id: rowId,
    origem: "MATERIA_PRIMA",
    validacao,
    validacao_meta: validacaoMeta,
  });
}

export async function atualizarValidacaoIndustrializacao({
  id,
  tabela = null,
  entradaPayload,
  transbordoPayload,
  header = null,
}) {
  if (!id) throw new Error("id obrigatório");
  const atual = await getValidacaoUnificadaById({
    id,
    tabela,
    modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
  });
  if (!atual) throw new Error("Validação não encontrada");
  if (atual.validacao !== VALIDACAO_STATUS.PENDENTE) {
    throw new Error("Não é possível editar uma validação já processada");
  }

  const anterior = parseEntradaPayload(atual.transbordo_payload);
  const entradaEditada =
    entradaPayload !== undefined
      ? entradaPayload
      : parseEntradaPayload(atual.entrada_payload);
  const transbordoEditado =
    transbordoPayload !== undefined ? transbordoPayload : anterior;
  const loteSync = sincronizarLoteGranelEditado(atual, {
    lote: header?.lote,
    granel: entradaEditada,
    transbordo: transbordoEditado,
  });
  const nextEntrada = loteSync ? loteSync.granel : entradaEditada;
  const nextTransbordo = loteSync ? loteSync.transbordo : transbordoEditado;

  const view = toValidacaoViewModel({
    ...atual,
    entrada_payload: nextEntrada,
    transbordo_payload: nextTransbordo,
  });
  const resumo = resumoQuantidadeValidacaoInd(view);
  const lote =
    loteSync?.lote ||
    header?.lote ||
    ((atual.tipo === "entrada" || atual.tipo === "granel_transbordo") && nextEntrada
      ? nextEntrada.lote || nextEntrada.lotes?.[0]?.lote || resumo.lote
      : lotesLabelFromOrigens(nextTransbordo?.origens) ||
        nextTransbordo?.origens?.[0]?.lote ||
        resumo.lote ||
        atual.lote);

  const nowIso = new Date().toISOString();
  const produtoPatch = resolveProdutoHeaderPatch(header);
  const produtoColumns = produtoPatch || {
    produto_nome:
      nextTransbordo?.produto_nome ||
      nextEntrada?.produto_nome ||
      atual.produto_nome,
    produto_codigo:
      nextTransbordo?.produto_codigo ||
      nextEntrada?.produto_codigo ||
      atual.produto_codigo,
  };
  const nextMeta = {
    ...(atual.validacao_meta || {}),
    entrada_payload: nextEntrada,
    granel_payload: nextEntrada,
    transbordo_payload: nextTransbordo,
    data:
      header?.data ||
      nextTransbordo?.data ||
      nextEntrada?.data ||
      atual.data ||
      null,
  };

  if (atual._sourceTable === VALIDACAO_TABELA.EXPEDICAO) {
    const { data, error } = await chemflowSupabase
      .from(VALIDACAO_TABELA.EXPEDICAO)
      .update({
        data: header?.data || nextTransbordo?.date || nextTransbordo?.data || atual.data,
        cliente_nome: header?.cliente_nome || nextTransbordo?.client || atual.cliente_nome,
        produto_nome: nextTransbordo?.product || atual.produto_nome,
        ...(produtoPatch || {}),
        observacoes: nextTransbordo?.observations || atual.observacao,
        origens: parseArr(nextTransbordo?.origins),
        destinos: parseArr(nextTransbordo?.destinations),
        volume_total:
          header?.quantidade != null ? Number(header.quantidade) || 0 : resumo.quantidade || 0,
        updated_at: nowIso,
      })
      .eq("id", atual._recordId)
      .eq("validacao", VALIDACAO_STATUS.PENDENTE)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return presentExpedicaoAsValidacao(data);
  }

  if (atual._sourceTable === VALIDACAO_TABELA.VASILHAME) {
    const firstDest = Array.isArray(nextTransbordo?.destinos)
      ? nextTransbordo.destinos[0] || {}
      : {};
    const { data, error } = await chemflowSupabase
      .from(VALIDACAO_TABELA.VASILHAME)
      .update({
        cliente_nome:
          header?.cliente_nome ||
          nextTransbordo?.cliente_nome ||
          nextEntrada?.cliente_nome ||
          atual.cliente_nome,
        ...produtoColumns,
        lote: lote || atual.lote || null,
        volume:
          header?.quantidade != null
            ? Number(header.quantidade) || 0
            : Number(firstDest.volume_total ?? firstDest.volume ?? resumo.quantidade) || 0,
        placa: firstDest.placa ?? atual.placa ?? null,
        barril: firstDest.barril ?? atual.barril ?? null,
        observacao: firstDest.observacao ?? atual.observacao ?? null,
        validacao_meta: nextMeta,
        updated_at: nowIso,
      })
      .eq("id", atual._recordId)
      .eq("validacao", VALIDACAO_STATUS.PENDENTE)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return presentVasilhameAsValidacao(data);
  }

  const nextQty =
    header?.quantidade != null ? Number(header.quantidade) || 0 : resumo.quantidade || 0;
  const { data, error } = await chemflowSupabase
    .from(VALIDACAO_TABELA.ESTOQUE)
    .update({
      data:
        header?.data ||
        nextTransbordo?.data ||
        nextEntrada?.data ||
        atual.data ||
        null,
      cliente_nome:
        header?.cliente_nome ||
        nextTransbordo?.cliente_nome ||
        nextEntrada?.cliente_nome ||
        atual.cliente_nome,
      ...produtoColumns,
      lote: lote || atual.lote || null,
      saldo_inicial: nextQty,
      qtd_nota: nextQty,
      saldo_embalado: nextQty,
      unidade_medida:
        header?.unidade_medida || resumo.unidade_medida || atual.unidade_medida || "kg",
      validacao_meta: nextMeta,
      updated_at: nowIso,
    })
    .eq("id", atual._recordId)
    .eq("validacao", VALIDACAO_STATUS.PENDENTE)
    .select("*")
    .single();
  if (error) throw new Error(error.message);

  // Mantém 01_envase_solvente sincronizado ao editar uma ordem MP GRANEL ainda PENDENTE.
  if (
    isValidacaoMpGranel(atual) &&
    Array.isArray(nextTransbordo?.destinos) &&
    nextTransbordo.destinos.length > 0
  ) {
    const envaseRows = buildEnvaseSolventeRows(nextTransbordo.destinos, {
      loteEntrada: lote || atual.lote || null,
      densidadePadrao:
        nextTransbordo?.densidade || nextEntrada?.densidade || null,
      densidadeTabelada: Boolean(nextEntrada?.densidade_tabelada),
    });
    await atualizarEnvasesPendentes({
      idEntrada: atual._recordId,
      destinos: envaseRows,
    });
  }

  return presentEstoqueAsValidacao(data);
}

export async function excluirValidacaoIndustrializacao(id, tabela = null) {
  const atual = await getValidacaoUnificadaById({
    id,
    tabela,
    modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
  });
  if (!atual) return true;
  if (atual.validacao !== VALIDACAO_STATUS.PENDENTE) {
    throw new Error("Apenas validações pendentes podem ser excluídas");
  }
  if (isValidacaoMpGranel(atual)) {
    return excluirEntradaGranelPendente(atual._recordId);
  }
  return excluirValidacaoUnificada({
    tabela: atual._sourceTable,
    id: atual._recordId,
  });
}

/**
 * Aprova o registro pendente DIRETAMENTE na tabela definitiva
 * (`01_estoque_produtos`, `01_vasilhames` ou `01_expedicao`) de forma
 * atômica, sem criar registros duplicados.
 */
export async function efetivarValidacaoIndustrializacao({
  id,
  tabela = null,
  validadoPor = null,
}) {
  if (!id) throw new Error("id obrigatório");
  if (!chemflowSupabase) throw new Error("Supabase não configurado");

  const atual = await getValidacaoUnificadaById({
    id,
    tabela,
    modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
  });
  if (!atual) {
    throw new Error("Registro de validação não encontrado.");
  }
  if (atual.validacao === VALIDACAO_STATUS.VALIDADO) {
    throw new Error("Este registro já foi validado anteriormente.");
  }

  // Baixa de origens na aprovação para Expedição (01_expedicao)
  if (atual._sourceTable === VALIDACAO_TABELA.EXPEDICAO) {
    const origins = parseArr(atual.transbordo_payload?.origins);
    for (const o of origins) {
      if (!o?.container_id) continue;
      const live = await base44.entities.Container.get(o.container_id);
      if (!live) {
        throw new Error(
          `Container de origem não encontrado (${o.container_number || o.container_id}).`
        );
      }
      const physical = Number(live.volume) || 0;
      const withdrawn = Number(o.volume_used) || 0;
      if (withdrawn > physical + 0.51) {
        throw new Error(
          `Saldo insuficiente no container ${live.container_number || o.container_id}.`
        );
      }
      const remaining = Math.max(0, physical - withdrawn);
      await base44.entities.Container.update(o.container_id, {
        volume: remaining,
        ...(remaining <= 0.001 ? { status: "Expedido" } : {}),
      });
    }
  }

  const result = await aprovarRegistroValidacaoAtomico({
    tabela: atual._sourceTable,
    id: atual._recordId,
    modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
    validadoPor,
  });

  const refreshed = await getValidacaoUnificadaById({
    id: atual._recordId,
    tabela: atual._sourceTable,
    modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
  });

  return (
    refreshed || {
      ...atual,
      validacao: VALIDACAO_STATUS.VALIDADO,
      status: "validado",
      validado_por_id: result.validado_por_id,
      validado_por_nome: result.validado_por_nome,
      validado_em: result.validado_em,
    }
  );
}

export { nullIfEmpty };
