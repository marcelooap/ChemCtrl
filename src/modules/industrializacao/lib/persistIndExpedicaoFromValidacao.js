import { base44 } from "@industrializacao/api/base44Client";
import {
  createIndTransferFromForm,
  emptyDest,
  parseArr,
} from "@industrializacao/lib/indTransferEffects";
import { getLatestRecipeForProduct } from "@industrializacao/lib/recipeRevisions";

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

/**
 * Materializa um Transfer Ind tipo Expedição a partir do payload pendente
 * da Ordem de Transbordo / Validação de Industrialização.
 * Replica o lançamento direto em Industrialização → Transbordo → Expedição.
 */
export async function persistIndExpedicaoFromValidacao({
  transbordoPayload,
  validadoPor = null,
  recipes = null,
} = {}) {
  const payload = asObject(transbordoPayload) || {};
  const origins = parseArr(payload.origins);
  const destinationsRaw = parseArr(payload.destinations);

  if (!payload.product) {
    throw new Error("Produto obrigatório para efetivar a Expedição.");
  }
  if (!origins.length || !origins[0]?.container_id) {
    throw new Error("Informe ao menos uma origem (container no pátio).");
  }
  if (!destinationsRaw.length) {
    throw new Error("Informe o destino da Expedição.");
  }

  const recipeList =
    recipes ||
    (await base44.entities.Recipe.list("-created_date", 2000).catch(() => []));
  const productDensity =
    parseFloat(getLatestRecipeForProduct(recipeList, payload.product)?.density) ||
    parseFloat(payload.density) ||
    0;

  const workingOrigins = origins.map((o) => ({
    container_id: o.container_id || "",
    container_number: o.container_number || "",
    barril_number: o.barril_number || "",
    lot: o.lot || "",
    volume_used: parseFloat(o.volume_used) || 0,
    remaining_stock: parseFloat(o.remaining_stock) || 0,
  }));

  const isSingle = destinationsRaw.length === 1;
  const originsVolume = workingOrigins.reduce(
    (s, o) => s + (parseFloat(o.volume_used) || 0),
    0
  );

  const dests = destinationsRaw.map((d) => {
    const base = { ...emptyDest("Expedição"), ...d, type: "Expedição" };
    const vol = Math.round(
      isSingle ? originsVolume : parseFloat(base.volume) || 0
    );
    const mass = Math.round(vol * productDensity);
    const tare = parseFloat(base.tare) || 0;
    return {
      ...base,
      volume: vol,
      mass,
      net_weight: mass,
      gross_weight: mass + tare,
    };
  });

  const destTotal = dests.reduce((s, d) => s + (parseFloat(d.volume) || 0), 0);
  if (destTotal <= 0.001) {
    throw new Error("Volume de destino inválido para a Expedição.");
  }

  if (workingOrigins.length === 1 && workingOrigins[0].container_id) {
    let available = 0;
    try {
      const live = await base44.entities.Container.get(
        workingOrigins[0].container_id
      );
      available = parseFloat(live?.volume) || 0;
    } catch (_e) {
      available = parseFloat(workingOrigins[0].remaining_stock) || 0;
      available += parseFloat(workingOrigins[0].volume_used) || 0;
    }
    workingOrigins[0].volume_used = destTotal;
    workingOrigins[0].remaining_stock = Math.max(0, available - destTotal);
  } else {
    const originTotal = workingOrigins.reduce(
      (s, o) => s + (parseFloat(o.volume_used) || 0),
      0
    );
    if (Math.abs(originTotal - destTotal) > 0.51) {
      throw new Error(
        "O volume das origens deve coincidir com o volume da Expedição."
      );
    }
  }

  for (const o of workingOrigins) {
    if (!o.container_id) continue;
    const live = await base44.entities.Container.get(o.container_id);
    if (!live) {
      throw new Error(
        `Container de origem não encontrado (${o.container_number || o.container_id}).`
      );
    }
    if (live.status !== "No Pátio") {
      throw new Error(
        `Container ${live.container_number || o.container_id} não está no pátio.`
      );
    }
    const physical = parseFloat(live.volume) || 0;
    const withdrawn = parseFloat(o.volume_used) || 0;
    if (withdrawn > physical + 0.51) {
      throw new Error(
        `Saldo insuficiente no container ${live.container_number || o.container_id}.`
      );
    }
  }

  const transfers = await base44.entities.Transfer.list("-created_date", 500);
  const operatorName =
    validadoPor?.nome ||
    payload.operator ||
    (Array.isArray(payload.operadores) ? payload.operadores[0] : "") ||
    "";

  const form = {
    date: payload.date || payload.data || new Date().toISOString().split("T")[0],
    product: payload.product,
    client: payload.client || payload.cliente_nome || "",
    observations: payload.observations || payload.observacao || "",
    destination_type: "Expedição",
  };

  const containerCache = new Map();
  const resolveContainer = (id) => {
    if (!id) return null;
    if (containerCache.has(id)) return containerCache.get(id);
    return null;
  };

  // Prefetch origins for resolveContainer snapshot
  for (const o of workingOrigins) {
    if (!o.container_id) continue;
    try {
      const c = await base44.entities.Container.get(o.container_id);
      if (c) containerCache.set(c.id, c);
    } catch (_e) {
      /* ignore */
    }
  }

  const created = await createIndTransferFromForm({
    form,
    workingOrigins,
    dests,
    recipes: recipeList,
    productDensity,
    operatorName,
    existingTransfersCount: (transfers || []).length,
    resolveContainer,
  });

  return {
    transferId: created?.id || null,
    transferNumber: created?.transfer_number || null,
    transfer: created,
    origins: workingOrigins,
    destinations: dests,
  };
}

function formatTankaOrigemLabel(containerNumber) {
  const raw = String(containerNumber || "").trim();
  if (!raw) return "";
  return /^tanka\b/i.test(raw) ? raw : `Tanka ${raw}`;
}

/**
 * Normaliza origens/destinos da Expedição (formato Transfer Ind) e gera os
 * espelhos `origens`/`destinos` (formato ChemFlow) lidos por resumos/relatório.
 * Usado na criação (Ordem de Transbordo) e na edição (Validação).
 */
export function buildExpedicaoOperacao({
  origins = [],
  destinations = [],
  density = 0,
  containers = [],
  productName = "",
}) {
  const originsVolume = origins.reduce(
    (s, o) => s + (parseFloat(o.volume_used) || 0),
    0
  );
  const isSingle = destinations.length === 1;
  const workingOrigins = origins
    .filter((o) => o.container_id)
    .map((o) => ({ ...o }));

  const dests = destinations.map((d) => {
    const vol = Math.round(isSingle ? originsVolume : parseFloat(d.volume) || 0);
    const mass = Math.round(vol * density);
    const tare = parseFloat(d.tare) || 0;
    return {
      ...emptyDest("Expedição"),
      ...d,
      type: "Expedição",
      volume: vol,
      mass,
      net_weight: mass,
      gross_weight: mass + tare,
    };
  });

  if (workingOrigins.length === 1) {
    const destTotal = dests.reduce((s, d) => s + (parseFloat(d.volume) || 0), 0);
    const c = containers.find((ct) => ct.id === workingOrigins[0].container_id);
    const available = parseFloat(c?.volume) || 0;
    workingOrigins[0].volume_used = destTotal;
    workingOrigins[0].remaining_stock = Math.max(0, available - destTotal);
  }

  return {
    origins: workingOrigins,
    destinations: dests,
    ...buildExpedicaoEspelhos({
      origins: workingOrigins,
      destinations: dests,
      productName,
    }),
  };
}

/** Espelhos `origens`/`destinos` (formato ChemFlow) a partir do formato Transfer Ind. */
function buildExpedicaoEspelhos({ origins = [], destinations = [], productName = "" }) {
  return {
    origens: origins.map((o) => {
      const codigo = String(o.container_number || "").trim();
      return {
        lote: o.lot || "",
        volume_retirado: parseFloat(o.volume_used) || 0,
        tipo_origem: "tanka",
        container_id: o.container_id,
        tanka_id: o.container_id || null,
        tanka_codigo: codigo || null,
        entrada_codigo: formatTankaOrigemLabel(codigo) || null,
        placa: codigo,
        barril: o.barril_number || "",
        produto_nome: productName || "",
      };
    }),
    destinos: destinations.map((d) => {
      const vol = parseFloat(d.volume) || 0;
      return {
        tipo_embalagem: "Expedição",
        placa: d.placa || "",
        motorista: d.driver || "",
        driver: d.driver || "",
        volume: vol,
        volume_total: vol,
        peso_liquido: parseFloat(d.net_weight) || parseFloat(d.mass) || 0,
        tara: parseFloat(d.tare) || 0,
        lacres: d.seals || "",
      };
    }),
  };
}

const SYNC_FIELDS = [
  "origins",
  "destinations",
  "origens",
  "destinos",
  "date",
  "client",
  "observations",
];

function pickSyncFields(payload) {
  return SYNC_FIELDS.map((k) => payload?.[k] ?? null);
}

/**
 * Validada, a Expedição vira um Transfer Ind — que passa a ser a fonte da
 * verdade (pode ser editado em Industrialização → Transbordo). Espelha o
 * Transfer no payload da validação. Retorna a validação atualizada ou null
 * se já estava em dia.
 */
export async function syncIndValidacaoExpedicaoFromTransfer(validacao, transfer) {
  if (!validacao?.id || !transfer) return null;
  const payload = asObject(validacao.transbordo_payload) || {};
  const origins = parseArr(transfer.origins);
  const destinations = parseArr(transfer.destinations);
  const date = transfer.date || payload.date || payload.data || null;
  const client = transfer.client || payload.client || payload.cliente_nome || "";
  const observations =
    transfer.observations ?? payload.observations ?? payload.observacao ?? "";

  const nextPayload = {
    ...payload,
    origins,
    destinations,
    ...buildExpedicaoEspelhos({
      origins,
      destinations,
      productName: transfer.product || payload.product || "",
    }),
    date,
    data: date,
    client,
    cliente_nome: client,
    observations,
    observacao: observations,
    transfer_number: transfer.transfer_number || payload.transfer_number || null,
  };

  if (
    JSON.stringify(pickSyncFields(payload)) ===
    JSON.stringify(pickSyncFields(nextPayload))
  ) {
    return null;
  }

  // Lote do cabeçalho só acompanha a 1ª origem se ainda for o valor derivado dela.
  const lotePrev = parseArr(payload.origins)[0]?.lot || "";
  const loteDerivado = !validacao.lote || validacao.lote === lotePrev;

  return base44.entities.IndValidacao.update(validacao.id, {
    transbordo_payload: nextPayload,
    data: date || validacao.data || null,
    cliente_nome: client || validacao.cliente_nome || null,
    ...(loteDerivado && origins[0]?.lot ? { lote: origins[0].lot } : {}),
    quantidade:
      resumoQuantidadeExpedicao(nextPayload).quantidade || validacao.quantidade,
    unidade_medida: "L",
  });
}

/** Sincroniza as validações de Expedição vinculadas a um Transfer Ind. */
export async function syncIndValidacoesFromTransfer(transfer) {
  if (!transfer?.id) return [];
  const vinculadas = await base44.entities.IndValidacao.filter({
    transbordo_id: String(transfer.id),
  });
  const updated = [];
  for (const v of vinculadas || []) {
    if (v.status !== "validado" || !isExpedicaoValidacao(v)) continue;
    const u = await syncIndValidacaoExpedicaoFromTransfer(v, transfer);
    if (u) updated.push(u);
  }
  return updated;
}

/**
 * Valida origens/destinos da Expedição. Retorna a chave i18n do erro
 * (`painel.operacional.ordemTransbordo.expedicao.errors.*`) ou null.
 */
export function validateExpedicaoOperacao({ origins = [], destinations = [] }) {
  if (!origins.some((o) => o.container_id)) return "origin";
  if (!destinations.length) return "destination";
  const dest = destinations[0] || {};
  if (!String(dest.placa || "").trim()) return "placa";
  if (!String(dest.driver || "").trim()) return "driver";

  const originsVolume = origins.reduce(
    (s, o) => s + (parseFloat(o.volume_used) || 0),
    0
  );
  const destTotal =
    destinations.length === 1
      ? originsVolume
      : destinations.reduce((s, d) => s + (parseFloat(d.volume) || 0), 0);
  if (!(destTotal > 0.001)) return "volume";
  if (origins.length > 1 && Math.abs(originsVolume - destTotal) > 0.51) {
    return "volumeMismatch";
  }
  if (
    origins.some(
      (o) => o.container_id && (parseFloat(o.remaining_stock) || 0) < -0.51
    )
  ) {
    return "insufficient";
  }
  return null;
}

export function isExpedicaoValidacao(validacao) {
  if (!validacao) return false;
  if (validacao.tipo === "expedicao") return true;
  const payload = asObject(validacao.transbordo_payload);
  return (
    payload?.modo === "expedicao" ||
    payload?.destination_type === "Expedição" ||
    (Array.isArray(payload?.destinations) &&
      payload.destinations.some((d) => d?.type === "Expedição"))
  );
}

export function resumoQuantidadeExpedicao(validacaoOrPayload) {
  const payload =
    asObject(validacaoOrPayload?.transbordo_payload) ||
    asObject(validacaoOrPayload) ||
    {};
  const origins = parseArr(payload.origins);
  const destinations = parseArr(payload.destinations);
  const fromOrigins = origins.reduce(
    (s, o) => s + (parseFloat(o.volume_used) || 0),
    0
  );
  const fromDests = destinations.reduce(
    (s, d) => s + (parseFloat(d.volume) || 0),
    0
  );
  const quantidade =
    fromOrigins > 0 ? fromOrigins : fromDests > 0 ? fromDests : 0;
  return { quantidade, unidade_medida: "L" };
}
