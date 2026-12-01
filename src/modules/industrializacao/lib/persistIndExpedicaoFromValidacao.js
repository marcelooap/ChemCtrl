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
