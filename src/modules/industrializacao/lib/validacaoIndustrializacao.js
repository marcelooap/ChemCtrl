import { chemflowSupabase } from "@/services/supabase/chemflow";
import { base44 } from "@industrializacao/api/base44Client";
import { buildMpStockPayload } from "@industrializacao/lib/mpStockForm";
import {
  lotesLabelFromOrigens,
  persistOperacaoFromValidacao,
  resumoQuantidadeValidacao,
} from "@transbordo/lib/validacaoTransbordo";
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

/**
 * Validação da Industrialização: só matéria-prima / produtos do módulo Ind.
 * Produtos cadastrados apenas em Armazenagem (Transbordo) ficam de fora —
 * devem aparecer só em /chemflow/validacao.
 */
export function belongsToValidacaoIndustrializacao(
  validacao,
  { produtosInd = [], produtosArmazenagemOnly = [] } = {}
) {
  if (!validacao) return false;
  // Expedição da Ordem sempre fila na Validação da Industrialização.
  if (isExpedicaoValidacao(validacao) || validacao.tipo === "expedicao") {
    return true;
  }
  if (isValidacaoPaGranel(validacao.tipo, asObject(validacao.transbordo_payload))) {
    return true;
  }
  const key = produtoIdentityKey(
    validacao.produto_codigo,
    validacao.produto_nome
  );

  const armOnly = new Set(
    (produtosArmazenagemOnly || [])
      .map((p) => produtoIdentityKey(p.codigo, p.produto))
      .filter((k) => k !== "|")
  );
  if (key !== "|" && armOnly.has(key)) return false;

  // Cadastro puro de Industrialização (matéria-prima / PA Ind).
  const indKeys = new Set(
    (produtosInd || [])
      .filter(
        (p) => String(p?.origem || "").toUpperCase() === ORIGEM_INDUSTRIALIZACAO
      )
      .map((p) => produtoIdentityKey(p.codigo, p.produto))
      .filter((k) => k !== "|")
  );
  if (key !== "|" && indKeys.has(key)) return true;

  // AMBOS / legado: só entra se o payload marcar destino Industrialização/MP.
  const payload = parseEntradaPayload(validacao.entrada_payload);
  const payloadOrigem = String(payload?.origem || "").toLowerCase();
  return (
    payloadOrigem === "industrializacao" || payloadOrigem === "materia_prima"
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

  const record = {
    tipo,
    status: "pendente",
    data:
      header?.data ||
      granel?.data ||
      transbordoPayload?.date ||
      transbordoPayload?.data ||
      null,
    cliente_nome:
      header?.cliente_nome ||
      granel?.cliente_nome ||
      transbordoPayload?.client ||
      transbordoPayload?.cliente_nome ||
      null,
    produto_nome:
      header?.produto_nome ||
      granel?.produto_nome ||
      transbordoPayload?.product ||
      transbordoPayload?.produto_nome ||
      null,
    produto_codigo:
      header?.produto_codigo ||
      granel?.produto_codigo ||
      transbordoPayload?.produto_codigo ||
      null,
    lote: lote || null,
    quantidade: resumo.quantidade || 0,
    unidade_medida: resumo.unidade_medida || null,
    origem_tipo: origemTipo || null,
    entrada_payload: tipo === "expedicao" ? null : granel,
    transbordo_payload: transbordoPayload,
    criado_por_id: criadoPor?.id ? String(criadoPor.id) : null,
    criado_por_nome: criadoPor?.nome || null,
  };
  try {
    return await base44.entities.IndValidacao.create(record);
  } catch (error) {
    // Uma OT transferida de outra fila mantém seu número original.
    // Se a sequência chegar a esse número, a próxima tentativa usa o seguinte.
    if (!String(error?.message || "").includes("ind_validacoes_numero_key")) throw error;
    return base44.entities.IndValidacao.create(record);
  }
}

export async function atualizarValidacaoIndustrializacao({
  id,
  entradaPayload,
  transbordoPayload,
  header = null,
}) {
  if (!id) throw new Error("id obrigatório");
  const atual = await base44.entities.IndValidacao.get(id);
  if (!atual) throw new Error("Validação não encontrada");
  // Permite ajuste de dados do Resumo/Recebimento também após validado.
  if (atual.status !== "pendente" && atual.status !== "validado") {
    throw new Error("Não é possível editar uma validação neste status");
  }
  const anterior = parseEntradaPayload(atual.transbordo_payload);
  const paGranel = isValidacaoPaGranel(atual.tipo, anterior);
  if (paGranel && atual.transbordo_id) {
    throw new Error("A operação já foi registrada. Retome a validação para concluir a gravação dos destinos.");
  }

  const nextEntrada =
    entradaPayload !== undefined
      ? entradaPayload
      : parseEntradaPayload(atual.entrada_payload);
  const transbordoEditado =
    transbordoPayload !== undefined
      ? transbordoPayload
      : anterior;
  const nextTransbordo = paGranel
    ? { ...transbordoEditado, produto_acabado_industrializacao: true }
    : transbordoEditado;

  // Expedição validada já gerou o Transfer e baixou os containers.
  if (
    atual.status === "validado" &&
    isExpedicaoValidacao(atual) &&
    transbordoPayload !== undefined
  ) {
    const sameOps = ["origins", "destinations"].every(
      (k) =>
        JSON.stringify(parseArr(anterior?.[k])) ===
        JSON.stringify(parseArr(nextTransbordo?.[k]))
    );
    if (!sameOps) {
      throw new Error(
        "Origens e destinos de uma Expedição validada não podem ser alterados."
      );
    }
  }

  const view = toValidacaoViewModel({
    ...atual,
    entrada_payload: nextEntrada,
    transbordo_payload: nextTransbordo,
  });
  const resumo = resumoQuantidadeValidacaoInd(view);
  const lote =
    header?.lote ||
    ((atual.tipo === "entrada" || atual.tipo === "granel_transbordo") && nextEntrada
      ? nextEntrada.lote || nextEntrada.lotes?.[0]?.lote || resumo.lote
      : lotesLabelFromOrigens(nextTransbordo?.origens) ||
        nextTransbordo?.origens?.[0]?.lote ||
        resumo.lote ||
        atual.lote);

  return base44.entities.IndValidacao.update(id, {
    entrada_payload: nextEntrada,
    transbordo_payload: nextTransbordo,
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
    produto_nome:
      nextTransbordo?.produto_nome ||
      nextEntrada?.produto_nome ||
      atual.produto_nome,
    produto_codigo:
      nextTransbordo?.produto_codigo ||
      nextEntrada?.produto_codigo ||
      atual.produto_codigo,
    lote: lote || atual.lote || null,
    quantidade:
      header?.quantidade != null ? header.quantidade : resumo.quantidade || 0,
    unidade_medida:
      header?.unidade_medida || resumo.unidade_medida || null,
  });
}

export async function excluirValidacaoIndustrializacao(id) {
  const atual = await base44.entities.IndValidacao.get(id);
  if (!atual) return true;
  if (atual.status !== "pendente") {
    throw new Error("Apenas validações pendentes podem ser excluídas");
  }
  if (atual.transbordo_id && isValidacaoPaGranel(atual.tipo, asObject(atual.transbordo_payload))) {
    throw new Error("A operação já foi registrada. Retome a validação para concluir a gravação dos destinos.");
  }
  return base44.entities.IndValidacao.delete(id);
}

async function efetivarTankagemPa(locked, granelPayload, payload, validadoPor) {
  const rows = buildVasilhamesTankagemPa(locked, payload, validadoPor?.nome);
  let transbordoPayload = payload;
  if (!locked.transbordo_id) {
    const persisted = await persistOperacaoFromValidacao({
      tipo: locked.tipo,
      granelPayload,
      transbordoPayload: payload,
    });
    if (!persisted.transbordoId) throw new Error("A operação não foi registrada.");
    transbordoPayload = {
      ...persisted.transbordoPayload,
      produto_acabado_industrializacao: true,
    };
    await base44.entities.IndValidacao.update(locked.id, {
      entrada_id: persisted.entradaId,
      transbordo_id: persisted.transbordoId,
      transbordo_payload: transbordoPayload,
    });
  }

  await saveVasilhamesTankagemPa(base44.entities.Container, rows);
  return base44.entities.IndValidacao.update(locked.id, {
    status: "validado",
    transbordo_payload: transbordoPayload,
    validado_por_id: validadoPor?.id ? String(validadoPor.id) : null,
    validado_por_nome: validadoPor?.nome || null,
    validado_em: new Date().toISOString(),
  });
}

export async function efetivarValidacaoIndustrializacao({ id, validadoPor = null }) {
  if (!id) throw new Error("id obrigatório");
  if (!chemflowSupabase) throw new Error("Supabase não configurado");

  const { data: locked, error: lockError } = await chemflowSupabase
    .from("ind_validacoes")
    .update({ status: "processando" })
    .eq("id", id)
    .eq("status", "pendente")
    .select()
    .maybeSingle();

  if (lockError) throw new Error(lockError.message);
  if (!locked) {
    const atual = await base44.entities.IndValidacao.get(id);
    if (atual?.status === "validado") {
      throw new Error("Esta validação já foi processada anteriormente.");
    }
    throw new Error("Esta validação está sendo processada por outra sessão.");
  }

  try {
    const transbordoInformado = asObject(locked.transbordo_payload);
    const granelOrigem = asObject(locked.entrada_payload);

    // Expedição (Ordem Operacional): materializa Transfer Ind + baixa pátio.
    // Não passa por ChemFlow t_transbordos nem estoque MP de recebimento.
    if (locked.tipo === "expedicao" || isExpedicaoValidacao(locked)) {
      if (!transbordoInformado) {
        throw new Error("transbordo_payload ausente na validação de Expedição");
      }
      const persisted = await persistIndExpedicaoFromValidacao({
        transbordoPayload: transbordoInformado,
        validadoPor,
      });
      return base44.entities.IndValidacao.update(id, {
        status: "validado",
        transbordo_id: persisted?.transferId
          ? String(persisted.transferId)
          : null,
        transbordo_payload: {
          ...transbordoInformado,
          origins: persisted?.origins || transbordoInformado.origins,
          destinations:
            persisted?.destinations || transbordoInformado.destinations,
          transfer_number: persisted?.transferNumber || null,
        },
        validado_por_id: validadoPor?.id ? String(validadoPor.id) : null,
        validado_por_nome: validadoPor?.nome || null,
        validado_em: new Date().toISOString(),
      });
    }

    const destinos = Array.isArray(transbordoInformado?.destinos)
      ? transbordoInformado.destinos
      : [];
    if (isValidacaoPaGranel(locked.tipo, transbordoInformado) &&
      destinos.some((destino) => destino?.tipo_embalagem === "Tankagem")) {
      return await efetivarTankagemPa(locked, granelOrigem, transbordoInformado, validadoPor);
    }

    const hasOperacaoDestinos = destinos.length > 0;
    // Recebimento puro de MP (sem envase). Ordem Ind com destino Tankagem
    // NÃO pode usar este atalho — senão a Tankagem Ind não recebe volume.
    const somenteRecebimentoMp =
      !hasOperacaoDestinos &&
      (isValidacaoIndEntrada(locked) ||
        granelOrigem?.origem === "industrializacao" ||
        !transbordoInformado);

    if (somenteRecebimentoMp) {
      if (!locked.entrada_payload) {
        throw new Error("entrada_payload ausente na validação");
      }
      const payload = asObject(locked.entrada_payload) || locked.entrada_payload;
      const mapped = entradaPayloadToMpRows(payload);
      if (mapped.length === 0) {
        throw new Error("Nenhum lote para registrar no estoque de MP.");
      }
      const { rows: mpRows, createdIds } = await createMpStockRows(
        mapped,
        validadoPor
      );
      const pesagem = granelPesagemFields(payload);
      try {
        await createEntradaFromMpRows(
          mpRows.map((row) => (pesagem ? { ...row, ...pesagem } : row))
        );
      } catch (syncErr) {
        const createdSet = new Set(createdIds);
        await rollbackMpRows(
          mpRows.filter((row) => row?.id && createdSet.has(row.id))
        );
        throw syncErr;
      }
      const ids = mpRows.map((r) => r.id).filter(Boolean);

      return base44.entities.IndValidacao.update(id, {
        status: "validado",
        estoque_mp_ids: ids,
        validado_por_id: validadoPor?.id ? String(validadoPor.id) : null,
        validado_por_nome: validadoPor?.nome || null,
        validado_em: new Date().toISOString(),
      });
    }

    const granel = asObject(locked.entrada_payload) || locked.entrada_payload;
    const transbordoPayload =
      asObject(locked.transbordo_payload) || locked.transbordo_payload;
    const densMp =
      granel?.densidade ||
      transbordoPayload?.densidade ||
      locked.densidade ||
      0;
    // Preserva tankas/volumes do envase no estoque MP (edição).
    const mpPayloads = applyTankEntriesToMpRows(
      mpRowsFromOperacao(locked),
      transbordoPayload,
      densMp
    );
    const { rows: mpRows, createdIds } = await createMpStockRows(
      mpPayloads,
      validadoPor
    );
    const newMpIds = mpRows.map((r) => r.id).filter(Boolean);
    const createdNowIds = new Set(createdIds);

    let persisted = null;
    try {
      const pesagem = granelPesagemFields(granel);
      persisted = await persistOperacaoFromValidacao({
        tipo: locked.tipo,
        granelPayload: granel
          ? { ...granel, origem: "industrializacao" }
          : null,
        transbordoPayload,
        existingMpRows: mpRows,
      });
      // Estoque unificado: MP já é a entrada — não cria espelho nem relinka.
      // createEntradaFromMpRows ainda espelha a pesagem granel no recebimento.
      const mpComPesagem = pesagem
        ? mpRows.map((row) => ({ ...row, ...pesagem }))
        : mpRows;
      if (persisted?.entradaId) {
        await linkExistingEntradaToMp(persisted.entradaId, mpComPesagem);
      }
      await createEntradaFromMpRows(mpComPesagem, {
        entradaIdHint: persisted?.entradaId || null,
      });

      // Atualiza Containers Ind — soma se mesmo produto; substitui se produto diferente.
      await applyTankagemDestinosToIndContainers(
        persisted?.transbordoPayload || transbordoPayload,
        {
          clienteNome: locked.cliente_nome || granel?.cliente_nome || "",
          produtoNome: locked.produto_nome || granel?.produto_nome || "",
          densidade: densMp,
          lote:
            locked.lote ||
            lotesLabelFromOrigens(
              (persisted?.transbordoPayload || transbordoPayload)?.origens
            ) ||
            "",
          operatorName: validadoPor?.nome || "",
          excludeStockIds: newMpIds,
        }
      );

      return base44.entities.IndValidacao.update(id, {
        status: "validado",
        estoque_mp_ids: mpRows.map((r) => r.id).filter(Boolean),
        entrada_id: persisted?.entradaId ? String(persisted.entradaId) : null,
        transbordo_id: persisted?.transbordoId
          ? String(persisted.transbordoId)
          : null,
        transbordo_payload: isValidacaoPaGranel(locked.tipo, transbordoPayload)
          ? { ...persisted?.transbordoPayload, produto_acabado_industrializacao: true }
          : persisted?.transbordoPayload || transbordoPayload,
        validado_por_id: validadoPor?.id ? String(validadoPor.id) : null,
        validado_por_nome: validadoPor?.nome || null,
        validado_em: new Date().toISOString(),
      });
    } catch (syncErr) {
      await rollbackMpRows(
        mpRows.filter((row) => row?.id && createdNowIds.has(row.id))
      );
      throw syncErr;
    }
  } catch (err) {
    try {
      await chemflowSupabase
        .from("ind_validacoes")
        .update({ status: "pendente" })
        .eq("id", id)
        .eq("status", "processando");
    } catch (rollbackErr) {
      console.error("[validacaoIndustrializacao] rollback:", rollbackErr);
    }
    throw err;
  }
}

export { nullIfEmpty };
