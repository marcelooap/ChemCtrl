/**
 * Cálculo de saldo de tankagem a partir do histórico de transbordos
 * e sincronização do registro em vasilhames (volume + composição por lote).
 */

import { roundVolume, roundMass, parseDensidade } from "@transbordo/lib/format";
import { calculateFIFOAllocation, expandOrigensForFifo } from "@transbordo/lib/fifo";
import { isVasilhameLegadoEmbalado } from "@transbordo/lib/tiposEmbalagem";

/** Lazy: evita puxar entities/base44 só para calcular saldo/FIFO. */
async function dominantLoteOf(composicao) {
  const { getDominantLote } = await import("@transbordo/lib/vasilhameComposicao");
  return getDominantLote(composicao);
}

function normPlaca(v) {
  return String(v || "")
    .trim()
    .toUpperCase();
}

function transbordoTimestamp(t) {
  const raw = t?.created_at || t?.created_date || t?.data;
  const ms = new Date(raw || 0).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function transbordoSeq(t) {
  const code = String(t?.codigo_transbordo || t?.codigo || "");
  const m = code.match(/(\d+)\s*$/);
  return m ? Number(m[1]) : 0;
}

/** Ordem cronológica real (created_at). `data` sozinha empata OPs do mesmo dia. */
export function sortTransbordosChrono(transbordos = []) {
  return [...(transbordos || [])].sort((a, b) => {
    const dt = transbordoTimestamp(a) - transbordoTimestamp(b);
    if (dt !== 0) return dt;
    return transbordoSeq(a) - transbordoSeq(b);
  });
}

/** @type {WeakMap<Array, Array>} */
const sortedChronoCache = new WeakMap();

/**
 * Versão memoizada por identidade do array (somente leitura).
 * Os cálculos de saldo chamam esta função centenas de vezes para a mesma lista;
 * reordenar O(T log T) a cada chamada era um dos gargalos da tela de Estoque.
 */
function sortedChronoReadOnly(transbordos) {
  if (!Array.isArray(transbordos) || transbordos.length === 0) return [];
  let sorted = sortedChronoCache.get(transbordos);
  if (!sorted) {
    sorted = sortTransbordosChrono(transbordos);
    sortedChronoCache.set(transbordos, sorted);
  }
  return sorted;
}

/**
 * True se destino/origem se refere à tanka (por id ou código).
 * Aceita entrada_codigo no formato "TANKA 32 — Lote OF-xxxx" (prefixo + separador).
 */
export function matchesTanka(ref, isotanqueId, tankaCodigo) {
  if (!ref) return false;
  if (isotanqueId && (ref.tanka_id === isotanqueId || ref.entrada_id === isotanqueId)) {
    return true;
  }
  const codigo = normPlaca(tankaCodigo);
  if (!codigo) return false;
  if (normPlaca(ref.tanka_codigo) === codigo) return true;
  if (normPlaca(ref.placa) === codigo) return true;
  const entrada = normPlaca(ref.entrada_codigo);
  if (!entrada) return false;
  if (entrada === codigo) return true;
  // Labels legados: "TANKA 32 — Lote …" / "TANKA 32 - REPCLEAN (5.000 L)"
  return (
    entrada.startsWith(`${codigo} `) ||
    entrada.startsWith(`${codigo}—`) ||
    entrada.startsWith(`${codigo}-`)
  );
}

function addLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const key = (lote || "").trim() || "—";
  map.set(key, roundVolume((map.get(key) || 0) + vol));
}

function subtractLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const key = (lote || "").trim() || "—";
  if (map.has(key)) {
    const available = Math.max(0, roundVolume(map.get(key) || 0));
    const take = Math.min(available, vol);
    map.set(key, roundVolume(available - take));
    const leftover = roundVolume(vol - take);
    // Residual além do lote informado continua em FIFO (evita saldo
    // de composição maior que o volume líquido da tanka).
    if (leftover > 0) subtractFifo(map, leftover);
    return;
  }
  // Lote não encontrado → baixa FIFO nos lotes existentes
  subtractFifo(map, vol);
}

function subtractFifo(map, volume) {
  let remaining = roundVolume(volume);
  if (remaining <= 0) return;
  for (const [key, qty] of map) {
    if (remaining <= 0) break;
    const available = Math.max(0, roundVolume(qty));
    const take = Math.min(available, remaining);
    map.set(key, roundVolume(available - take));
    remaining = roundVolume(remaining - take);
  }
}

/** Aplica o ledger de ajustes manuais ao mapa de lotes da tanka. */
function applyTankaAjustesToLotes(map, ajustes, isotanqueId, tankaCodigo) {
  const codigoNorm = normPlaca(tankaCodigo);
  const sorted = [...(ajustes || [])].sort((a, b) => {
    const ta = new Date(a?.created_at || 0).getTime();
    const tb = new Date(b?.created_at || 0).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });

  for (const a of sorted) {
    if ((a?.tipo_local || "") !== "tanka") continue;
    const matchId =
      isotanqueId &&
      (String(a.tanka_id || "") === String(isotanqueId) ||
        String(a.vasilhame_id || "") === String(isotanqueId));
    const matchCodigo =
      codigoNorm &&
      (normPlaca(a.tanka_codigo) === codigoNorm ||
        normPlaca(a.vasilhame_placa) === codigoNorm);
    if (!matchId && !matchCodigo) continue;

    const volSigned = Number(a.volume_l);
    const signed = Number.isFinite(volSigned)
      ? roundVolume(volSigned)
      : roundVolume(Number(a.quantidade_signed) || 0);
    if (signed === 0) continue;

    const lote = (a.lote || "").trim();
    if (signed > 0) {
      addLote(map, lote, signed);
    } else if (lote) {
      subtractLote(map, lote, -signed);
    } else {
      subtractFifo(map, -signed);
    }
  }
}

/**
 * Garante que Σ lotes = volume alvo (FIFO na baixa; residual na alta).
 * Cobre divergências legadas além do ledger de ajustes.
 */
function reconcileLotesMapToVolume(map, targetVolume) {
  const target = roundVolume(Math.max(0, targetVolume || 0));
  for (const [key, qty] of map) {
    if (qty < 0) map.set(key, 0);
  }
  let sum = roundVolume(
    [...map.values()].reduce((s, v) => s + Math.max(0, roundVolume(v)), 0)
  );
  if (sum === target) return;
  if (sum > target) {
    subtractFifo(map, roundVolume(sum - target));
    return;
  }
  const missing = roundVolume(target - sum);
  if (!(missing > 0)) return;
  let dominantKey = null;
  let dominantVol = -1;
  for (const [key, qty] of map) {
    const v = roundVolume(qty);
    if (v > dominantVol) {
      dominantVol = v;
      dominantKey = key;
    }
  }
  if (dominantKey != null) {
    map.set(dominantKey, roundVolume((map.get(dominantKey) || 0) + missing));
  } else {
    addLote(map, "", missing);
  }
}

function applyOrigemSaida(map, o) {
  const lotes = (o.lotes_retirados || []).filter(
    (l) => roundVolume(l.volume_retirado || 0) > 0
  );
  let subtracted = 0;
  if (lotes.length > 0) {
    for (const l of lotes) {
      const vol = roundVolume(l.volume_retirado);
      subtractLote(map, l.lote, vol);
      subtracted += vol;
    }
  }
  const volTotal = roundVolume(o.volume_retirado || 0);
  const leftover = volTotal - subtracted;
  if (leftover <= 0) return;
  if (lotes.length === 0 && (o.lote || "").trim()) {
    subtractLote(map, o.lote, leftover);
    return;
  }
  subtractFifo(map, leftover);
}

function applyTankaFillFromTransbordo(map, t, isotanqueId, tankaCodigo) {
  const destinos = t.destinos || [];
  const indices = [];
  destinos.forEach((d, i) => {
    if (
      d.tipo_embalagem === "Tankagem" &&
      matchesTanka(d, isotanqueId, tankaCodigo)
    ) {
      indices.push(i);
    }
  });
  if (indices.length === 0) return;

  const dens = parseDensidade(t.densidade);
  const origensFifo = expandOrigensForFifo(t.origens || [], dens);
  const { destinoCompositions } = calculateFIFOAllocation(
    origensFifo,
    destinos,
    dens
  );

  for (const i of indices) {
    const comp = destinoCompositions[i] || [];
    if (comp.length > 0) {
      for (const c of comp) {
        addLote(map, c.lote, c.quantidade_l);
      }
    } else {
      // Fallback: rateia o volume do destino pelas origens do OP
      const d = destinos[i];
      const volDest = roundVolume(d.volume_total || d.volume || 0);
      const origens = origensFifo;
      const totalOrig = roundVolume(
        origens.reduce((s, o) => s + (o.volume_retirado || 0), 0)
      );
      if (origens.length === 0 || totalOrig <= 0) {
        addLote(map, "", volDest);
        continue;
      }
      let remaining = volDest;
      origens.forEach((o, oi) => {
        if (remaining <= 0) return;
        const oVol = roundVolume(o.volume_retirado || 0);
        const share =
          oi === origens.length - 1
            ? remaining
            : Math.min(remaining, roundVolume((oVol / totalOrig) * volDest));
        addLote(map, o.lote, share);
        remaining -= share;
      });
    }
  }
}

/**
 * Volume líquido da tanka: Σ destinos Tankagem − Σ origens tipo tanka
 * + Σ ajustes manuais do ledger (volume_l signed).
 */
export function computeTankaSaldo({
  isotanqueId,
  tankaCodigo = "",
  transbordos = [],
  excludeTransbordoId = null,
  extraOrigens = [],
  extraDestinos = [],
  ajustes = [],
}) {
  let entrada = 0;
  let saida = 0;

  for (const t of transbordos) {
    if (excludeTransbordoId && t.id === excludeTransbordoId) continue;

    for (const d of t.destinos || []) {
      if (
        d.tipo_embalagem === "Tankagem" &&
        matchesTanka(d, isotanqueId, tankaCodigo)
      ) {
        entrada += roundVolume(d.volume_total || d.volume || 0);
      }
    }
    for (const o of t.origens || []) {
      if (
        o.tipo_origem === "tanka" &&
        matchesTanka(o, isotanqueId, tankaCodigo)
      ) {
        saida += roundVolume(o.volume_retirado || 0);
      }
    }
  }

  for (const d of extraDestinos) {
    if (
      d.tipo_embalagem === "Tankagem" &&
      matchesTanka(d, isotanqueId, tankaCodigo)
    ) {
      entrada += roundVolume(d.volume_total || d.volume || 0);
    }
  }
  for (const o of extraOrigens) {
    if (
      o.tipo_origem === "tanka" &&
      matchesTanka(o, isotanqueId, tankaCodigo)
    ) {
      saida += roundVolume(o.volume_retirado || 0);
    }
  }

  const codigoNorm = normPlaca(tankaCodigo);
  for (const a of ajustes || []) {
    if ((a?.tipo_local || "") !== "tanka") continue;
    const matchId =
      isotanqueId &&
      (String(a.tanka_id || "") === String(isotanqueId) ||
        String(a.vasilhame_id || "") === String(isotanqueId));
    const matchCodigo =
      codigoNorm &&
      (normPlaca(a.tanka_codigo) === codigoNorm ||
        normPlaca(a.vasilhame_placa) === codigoNorm);
    if (!matchId && !matchCodigo) continue;
    const vol = Number(a.volume_l);
    if (Number.isFinite(vol)) {
      if (vol >= 0) entrada += roundVolume(vol);
      else saida += roundVolume(-vol);
    }
  }

  return roundVolume(entrada - saida);
}

/**
 * Id de estoque da origem que encheu a tanka.
 * Origem tanka usa entrada_id = isotanque — não é estoque.
 * Quando `estoque_id` foi gravado com o próprio id da tanka, ignora.
 */
function estoqueIdFromTankaFillOrigem(origem) {
  if (!origem) return null;
  const tipo = origem.tipo_origem || "";
  const raw =
    origem.estoque_id != null && String(origem.estoque_id).trim() !== ""
      ? String(origem.estoque_id).trim()
      : "";
  if (tipo === "tanka") {
    if (!raw) return null;
    const tankaRef = String(origem.tanka_id || origem.entrada_id || "").trim();
    if (tankaRef && raw === tankaRef) return null;
    return raw;
  }
  if (raw) return raw;
  if (origem.entrada_id != null && String(origem.entrada_id).trim() !== "") {
    return String(origem.entrada_id);
  }
  return null;
}

/** Chave estável de isotanque para o ledger FIFO de camadas. */
function tankaLayerKey(isotanqueId, tankaCodigo) {
  if (isotanqueId) return `id:${isotanqueId}`;
  const codigo = normPlaca(tankaCodigo);
  return codigo ? `codigo:${codigo}` : "";
}

function tankaLayerKeyFromRef(ref) {
  if (!ref) return "";
  return tankaLayerKey(
    ref.tanka_id || (ref.tipo_origem === "tanka" ? ref.entrada_id : null),
    ref.tanka_codigo || ref.placa || ref.entrada_codigo || ""
  );
}

/**
 * Drena primeiro o lote informado e depois o residual em FIFO, como no
 * saldo por lote da tanka. Entre entradas do mesmo lote, mantém a ordem FIFO.
 * @returns {{ estoqueId: string, lote: string, volume: number }[]}
 */
function drainTankaLayersFifoRecording(layers, volume, lote) {
  const takes = [];
  let remaining = roundVolume(volume);
  const loteKey = String(lote || "").trim().toUpperCase();
  const drain = (onlyMatchingLote) => {
    for (const layer of layers) {
      if (remaining <= 0) break;
      if (!(layer.volume > 0)) continue;
      if (onlyMatchingLote && String(layer.lote || "").trim().toUpperCase() !== loteKey) {
        continue;
      }
      const take = Math.min(layer.volume, remaining);
      layer.volume = roundVolume(layer.volume - take);
      remaining = roundVolume(remaining - take);
      takes.push({ estoqueId: layer.estoqueId, lote: layer.lote, volume: take });
    }
  };
  if (loteKey) drain(true);
  if (remaining > 0) drain(false);
  return takes;
}

/**
 * Chave de destino vasilhame para atribuição FIFO tanka→pátio.
 * Inclui o índice do destino no OP para não colidir quando a mesma placa
 * aparece em duas linhas (ex.: T425 1210142010 com 3.172 L + 1.828 L).
 *
 * @param {string} transbordoId
 * @param {object} destino
 * @param {number|string|null} [destinoIndex]
 */
export function tankaFifoDestinoShareKey(
  transbordoId,
  destino,
  destinoIndex = null
) {
  if (!transbordoId || !destino) return "";
  const placa = normPlaca(destino.placa || destino.tanka_codigo || "");
  const barril = String(destino.barril || "").trim();
  const idxPart =
    destinoIndex != null && destinoIndex !== ""
      ? String(destinoIndex)
      : "";
  // Destinos unitários não gravam placa no OP; o pátio grava destino_index.
  if (!placa && !destino.vasilhame_existente_id &&
      !(idxPart && isVasilhameLegadoEmbalado(destino.tipo_embalagem))) return "";
  return `${transbordoId}|${destino.vasilhame_existente_id || ""}|${placa}|${barril}|${idxPart}`;
}

/** @type {WeakMap<Array, Map<string, Map<string, number>>>} */
const tankaFifoVasilhameShareCache = new WeakMap();

/**
 * Atribui litros de cada destino no pátio à entrada de estoque da tanka.
 * Se o lote declarado não tiver lastro suficiente, usa as outras camadas FIFO.
 *
 * @returns {Map<string, Map<string, number>>} destinoKey → (estoqueId → L)
 */
export function computeTankaFifoVasilhameShares(transbordos = []) {
  if (Array.isArray(transbordos)) {
    const cached = tankaFifoVasilhameShareCache.get(transbordos);
    if (cached) return cached;
  }

  /** @type {Map<string, { estoqueId: string, lote: string, volume: number }[]>} */
  const layersByTanka = new Map();
  /** @type {Map<string, Map<string, number>>} */
  const shares = new Map();

  const getLayers = (key) => {
    if (!key) return null;
    let layers = layersByTanka.get(key);
    if (!layers) {
      layers = [];
      layersByTanka.set(key, layers);
    }
    return layers;
  };

  const addShare = (destinoKey, estoqueId, volume) => {
    const vol = roundVolume(volume);
    if (!destinoKey || !estoqueId || !(vol > 0)) return;
    let byEst = shares.get(destinoKey);
    if (!byEst) {
      byEst = new Map();
      shares.set(destinoKey, byEst);
    }
    byEst.set(estoqueId, roundVolume((byEst.get(estoqueId) || 0) + vol));
  };

  const sorted = sortedChronoReadOnly(transbordos);

  for (const t of sorted) {
    const destinos = t.destinos || [];
    const dens = parseDensidade(t.densidade);
    const origensFifo = expandOrigensForFifo(t.origens || [], dens);
    const hasTankaOrigem = origensFifo.some(
      (o) => (o.tipo_origem || "") === "tanka"
    );

    // 1) Drenos de tanka → fatias reais por estoque (antes dos fills do mesmo OP).
    /** @type {{ volume_retirado: number, estoque_id: string|null, lote: string }[]} */
    const virtualOrigens = [];
    for (const o of origensFifo) {
      if ((o.tipo_origem || "") !== "tanka") {
        virtualOrigens.push({
          volume_retirado: roundVolume(o.volume_retirado || 0),
          estoque_id: estoqueIdFromTankaFillOrigem(o),
          lote: o.lote || "",
        });
        continue;
      }
      const layers = getLayers(tankaLayerKeyFromRef(o));
      let remaining = roundVolume(o.volume_retirado || 0);
      const takes = layers
        ? drainTankaLayersFifoRecording(layers, remaining, o.lote)
        : [];
      for (const take of takes) {
        virtualOrigens.push({
          volume_retirado: take.volume,
          estoque_id: take.estoqueId,
          lote: take.lote,
        });
        remaining = roundVolume(remaining - take.volume);
      }
      if (remaining > 0) {
        virtualOrigens.push({
          volume_retirado: remaining,
          estoque_id: estoqueIdFromTankaFillOrigem(o),
          lote: o.lote || "",
        });
      }
    }

    // 2) Destinos: tankagem recebe camadas; vasilhames recebem shares de pátio.
    if (virtualOrigens.length > 0 && destinos.length > 0 && hasTankaOrigem) {
      const { destinoCompositions } = calculateFIFOAllocation(
        virtualOrigens,
        destinos,
        dens
      );
      destinos.forEach((d, idx) => {
        if (!d) return;
        if (d.tipo_embalagem === "Tankagem") {
          const destKey = tankaLayerKey(d.tanka_id, d.tanka_codigo || d.placa);
          const destLayers = getLayers(destKey);
          if (!destLayers) return;
          for (const c of destinoCompositions[idx] || []) {
            const estId = virtualOrigens[c.origem_index]?.estoque_id || null;
            const vol = roundVolume(c.quantidade_l || 0);
            if (estId && vol > 0) {
              destLayers.push({ estoqueId: String(estId), lote: c.lote, volume: vol });
            }
          }
          return;
        }
        const destinoKey = tankaFifoDestinoShareKey(t.id, d, idx);
        if (!destinoKey) return;
        for (const c of destinoCompositions[idx] || []) {
          const estId = virtualOrigens[c.origem_index]?.estoque_id || null;
          addShare(destinoKey, estId, c.quantidade_l);
        }
      });
    }

    // 3) Fills entrada/embalado → tankagem (sem origem tanka no OP).
    if (!hasTankaOrigem) {
      const filledTankas = new Set();
      for (const d of destinos) {
        if (d?.tipo_embalagem !== "Tankagem") continue;
        const key = tankaLayerKey(d.tanka_id, d.tanka_codigo || d.placa);
        if (!key || filledTankas.has(key)) continue;
        filledTankas.add(key);
        const layers = getLayers(key);
        if (!layers) continue;
        applyTankaFillLayersByEstoque(
          layers,
          t,
          d.tanka_id || null,
          d.tanka_codigo || d.placa || ""
        );
      }
    }
  }

  if (Array.isArray(transbordos)) {
    tankaFifoVasilhameShareCache.set(transbordos, shares);
  }
  return shares;
}

/**
 * Litros deste estoque em um destino de OP, segundo o FIFO real da tanka.
 * @param {Map<string, Map<string, number>>} shares
 * @param {string} transbordoId
 * @param {object} destino
 * @param {string} estoqueId
 * @param {number|string|null} [destinoIndex]
 */
export function getTankaFifoShareForDestino(
  shares,
  transbordoId,
  destino,
  estoqueId,
  destinoIndex = null
) {
  if (!shares || !transbordoId || !destino || !estoqueId) return 0;
  const key = tankaFifoDestinoShareKey(transbordoId, destino, destinoIndex);
  if (!key) return 0;
  const byEst = shares.get(key);
  if (!byEst) return 0;
  const direct = byEst.get(String(estoqueId));
  if (direct > 0) return direct;
  for (const [id, vol] of byEst) {
    if (String(id) === String(estoqueId)) return vol;
  }
  return 0;
}

/**
 * Empilha fills da tanka lastreados pelo id do estoque de origem (FIFO).
 */
function applyTankaFillLayersByEstoque(
  layers,
  t,
  isotanqueId,
  tankaCodigo
) {
  const destinos = t.destinos || [];
  const indices = [];
  destinos.forEach((d, i) => {
    if (
      d.tipo_embalagem === "Tankagem" &&
      matchesTanka(d, isotanqueId, tankaCodigo)
    ) {
      indices.push(i);
    }
  });
  if (indices.length === 0) return;

  const dens = parseDensidade(t.densidade);
  const origensFifo = expandOrigensForFifo(t.origens || [], dens);
  const { destinoCompositions } = calculateFIFOAllocation(
    origensFifo,
    destinos,
    dens
  );

  const push = (estoqueId, lote, volume) => {
    const vol = roundVolume(volume);
    if (!(vol > 0) || !estoqueId) return;
    layers.push({ estoqueId: String(estoqueId), lote: lote || "", volume: vol });
  };

  for (const i of indices) {
    const comp = destinoCompositions[i] || [];
    if (comp.length > 0) {
      for (const c of comp) {
        const o = origensFifo[c.origem_index];
        const estoqueId = estoqueIdFromTankaFillOrigem(o);
        if (estoqueId) {
          push(estoqueId, c.lote, c.quantidade_l);
        }
      }
      continue;
    }
    const d = destinos[i];
    const volDest = roundVolume(d.volume_total || d.volume || 0);
    const totalOrig = roundVolume(
      origensFifo.reduce((s, o) => s + (o.volume_retirado || 0), 0)
    );
    if (origensFifo.length === 0 || totalOrig <= 0) continue;
    let remaining = volDest;
    origensFifo.forEach((o, oi) => {
      if (remaining <= 0) return;
      const oVol = roundVolume(o.volume_retirado || 0);
      const share =
        oi === origensFifo.length - 1
          ? remaining
          : Math.min(remaining, roundVolume((oVol / totalOrig) * volDest));
      const estoqueId = estoqueIdFromTankaFillOrigem(o);
      push(estoqueId, o.lote, share);
      remaining = roundVolume(remaining - share);
    });
  }
}

/** @type {WeakMap<Array, Map<string, Map<string, number>>>} */
const tankaRemainingByEstoqueCache = new WeakMap();

/**
 * Saldo residual na tanka por id de estoque de origem (FIFO cronológico).
 * Evita que um refill posterior com o mesmo lote (outra entrada) seja
 * atribuído a um estoque já drenado — ex.: METANOL E508 vs E632 em TANKA 17/18.
 *
 * Memoizado pela identidade do array de transbordos + chave da tanka: a tela
 * de Estoque chama isto para o mesmo isotanque em dezenas de linhas.
 *
 * @returns {Map<string, number>} estoqueId → litros restantes
 */
export function computeTankaRemainingByEstoqueId({
  isotanqueId,
  tankaCodigo = "",
  transbordos = [],
  excludeTransbordoId = null,
}) {
  const cacheKey = `${isotanqueId || ""}|${normPlaca(tankaCodigo)}|${
    excludeTransbordoId || ""
  }`;
  if (Array.isArray(transbordos)) {
    let bucket = tankaRemainingByEstoqueCache.get(transbordos);
    if (!bucket) {
      bucket = new Map();
      tankaRemainingByEstoqueCache.set(transbordos, bucket);
    }
    if (bucket.has(cacheKey)) return bucket.get(cacheKey);
  }

  /** @type {{ estoqueId: string, lote: string, volume: number }[]} */
  const layers = [];
  const sorted = sortedChronoReadOnly(transbordos);

  for (const t of sorted) {
    if (excludeTransbordoId && t.id === excludeTransbordoId) continue;
    applyTankaFillLayersByEstoque(layers, t, isotanqueId, tankaCodigo);
    const origensFifo = expandOrigensForFifo(t.origens || [], t.densidade);
    for (const o of origensFifo) {
      if (
        o.tipo_origem === "tanka" &&
        matchesTanka(o, isotanqueId, tankaCodigo)
      ) {
        drainTankaLayersFifoRecording(layers, o.volume_retirado || 0, o.lote);
      }
    }
  }

  const map = new Map();
  for (const layer of layers) {
    if (!(layer.volume > 0)) continue;
    map.set(
      layer.estoqueId,
      roundVolume((map.get(layer.estoqueId) || 0) + layer.volume)
    );
  }

  if (Array.isArray(transbordos)) {
    const bucket = tankaRemainingByEstoqueCache.get(transbordos);
    if (bucket) bucket.set(cacheKey, map);
  }
  return map;
}

/**
 * Saldo por lote na tanka (ordem cronológica de entrada — FIFO).
 * Inclui ajustes manuais do ledger (mesmo critério de `computeTankaSaldo`).
 * Quando `reconcileToVolume` é informado, a Σ dos lotes é forçada a esse
 * volume (baixa FIFO / alta no lote dominante) para não divergir do silo.
 * @returns {{ lote: string, quantidade_l: number }[]}
 */
export function computeTankaLotesDisponiveis({
  isotanqueId,
  tankaCodigo = "",
  transbordos = [],
  excludeTransbordoId = null,
  extraOrigens = [],
  extraDestinos = [],
  ajustes = [],
  reconcileToVolume = null,
}) {
  const map = new Map();

  const sorted = sortedChronoReadOnly(transbordos);

  for (const t of sorted) {
    if (excludeTransbordoId && t.id === excludeTransbordoId) continue;
    applyTankaFillFromTransbordo(map, t, isotanqueId, tankaCodigo);
    for (const o of t.origens || []) {
      if (
        o.tipo_origem === "tanka" &&
        matchesTanka(o, isotanqueId, tankaCodigo)
      ) {
        applyOrigemSaida(map, o);
      }
    }
  }

  if (extraDestinos.length > 0) {
    applyTankaFillFromTransbordo(
      map,
      { origens: extraOrigens, destinos: extraDestinos, densidade: 0 },
      isotanqueId,
      tankaCodigo
    );
  }
  for (const o of extraOrigens) {
    if (
      o.tipo_origem === "tanka" &&
      matchesTanka(o, isotanqueId, tankaCodigo)
    ) {
      applyOrigemSaida(map, o);
    }
  }

  applyTankaAjustesToLotes(map, ajustes, isotanqueId, tankaCodigo);

  if (reconcileToVolume != null) {
    reconcileLotesMapToVolume(map, reconcileToVolume);
  }

  return [...map.entries()]
    .map(([key, quantidade_l]) => ({
      lote: key === "—" ? "" : key,
      quantidade_l: roundVolume(quantidade_l),
    }))
    .filter((r) => r.quantidade_l > 0);
}

/**
 * Metadados de envase por lote (primeira data + operadores do OP de entrada).
 */
function collectLoteEnvaseMeta(transbordos, isotanqueId, tankaCodigo) {
  const meta = new Map();
  const sorted = sortedChronoReadOnly(transbordos);

  for (const t of sorted) {
    const destinos = t.destinos || [];
    const indices = [];
    destinos.forEach((d, i) => {
      if (
        d.tipo_embalagem === "Tankagem" &&
        matchesTanka(d, isotanqueId, tankaCodigo)
      ) {
        indices.push(i);
      }
    });
    if (indices.length === 0) continue;

    const dens = parseDensidade(t.densidade);
    const origensFifo = expandOrigensForFifo(t.origens || [], dens);
    const { destinoCompositions } = calculateFIFOAllocation(
      origensFifo,
      destinos,
      dens
    );
    const operadores = (t.operadores || []).filter(Boolean);
    const dataEnvase = t.data || null;

    for (const i of indices) {
      const comp = destinoCompositions[i] || [];
      const lotes =
        comp.length > 0
          ? comp.map((c) => (c.lote || "").trim() || "—")
          : (t.origens || [])
              .map((o) => (o.lote || "").trim() || "—")
              .filter(Boolean);
      const keys = lotes.length > 0 ? lotes : ["—"];
      for (const key of keys) {
        if (meta.has(key)) continue;
        meta.set(key, {
          data_envase: dataEnvase,
          operadores,
          transbordo_codigo: t.codigo_transbordo || "",
        });
      }
    }
  }
  return meta;
}

/**
 * Detalhe completo da tanka para visualização (lotes, massa, envase, OP).
 */
export function buildTankaDetalhe({
  isotanque,
  transbordos = [],
  ajustes = [],
}) {
  if (!isotanque) return null;

  const isotanqueId = isotanque.id;
  const tankaCodigo = isotanque.tanka || isotanque.codigo_itku || "";

  const fillings = [...(transbordos || [])]
    .filter((t) =>
      (t.destinos || []).some(
        (d) =>
          d.tipo_embalagem === "Tankagem" &&
          matchesTanka(d, isotanqueId, tankaCodigo)
      )
    )
    .sort((a, b) => {
      const dt = transbordoTimestamp(b) - transbordoTimestamp(a);
      if (dt !== 0) return dt;
      return transbordoSeq(b) - transbordoSeq(a);
    });

  const latest = fillings[0];
  const dens =
    parseDensidade(latest?.densidade) ||
    parseDensidade(isotanque.densidade) ||
    0;

  const volumeAtual = computeTankaSaldo({
    isotanqueId,
    tankaCodigo,
    transbordos,
    ajustes,
  });

  const lotesSaldo = computeTankaLotesDisponiveis({
    isotanqueId,
    tankaCodigo,
    transbordos,
    ajustes,
    reconcileToVolume: volumeAtual,
  });

  const loteMeta = collectLoteEnvaseMeta(transbordos, isotanqueId, tankaCodigo);

  const lotes = lotesSaldo
    .map((l) => {
      const key = (l.lote || "").trim() || "—";
      const meta = loteMeta.get(key) || loteMeta.get("—") || {};
      const volume = roundVolume(l.quantidade_l || 0);
      return {
        lote: l.lote || "—",
        volume,
        massa: dens > 0 ? roundMass(volume * dens) : 0,
        data_envase: meta.data_envase || null,
        operadores: meta.operadores || [],
        transbordo_codigo: meta.transbordo_codigo || "",
      };
    })
    .sort((a, b) => b.volume - a.volume);

  const historico = fillings.map((t) => {
    const destinosMatch = (t.destinos || []).filter(
      (d) =>
        d.tipo_embalagem === "Tankagem" &&
        matchesTanka(d, isotanqueId, tankaCodigo)
    );
    const volume = destinosMatch.reduce(
      (s, d) => s + roundVolume(d.volume_total || d.volume || 0),
      0
    );
    return {
      codigo: t.codigo_transbordo || "",
      data: t.data || null,
      produto_nome: t.produto_nome || "",
      cliente_nome: t.cliente_nome || "",
      volume,
      massa: dens > 0 ? roundMass(volume * dens) : roundMass(t.massa_total || 0),
      operadores: t.operadores || [],
      lotes: (t.origens || [])
        .map((o) => o.lote)
        .filter(Boolean)
        .join(", "),
      tipo: "transbordo",
    };
  });

  const codigoNorm = normPlaca(tankaCodigo);
  for (const a of ajustes || []) {
    if ((a?.tipo_local || "") !== "tanka") continue;
    const matchId =
      isotanqueId &&
      (String(a.tanka_id || "") === String(isotanqueId) ||
        String(a.vasilhame_id || "") === String(isotanqueId));
    const matchCodigo =
      codigoNorm &&
      (normPlaca(a.tanka_codigo) === codigoNorm ||
        normPlaca(a.vasilhame_placa) === codigoNorm);
    if (!matchId && !matchCodigo) continue;
    const volSigned = Number(a.volume_l);
    const volume = Number.isFinite(volSigned)
      ? roundVolume(Math.abs(volSigned))
      : roundVolume(Math.abs(Number(a.quantidade_signed) || 0));
    historico.push({
      codigo: "AJUSTE-MANUAL",
      data: a.created_at || null,
      produto_nome: a.produto_nome || "",
      cliente_nome: a.cliente_nome || "",
      volume: a.tipo_ajuste === "diminuir" ? -volume : volume,
      massa: dens > 0 ? roundMass(volume * dens) : 0,
      operadores: a.usuario_nome ? [a.usuario_nome] : [],
      lotes: a.lote || "",
      tipo: "ajuste_manual",
      justificativa: a.justificativa || "",
      tipo_ajuste: a.tipo_ajuste || "",
    });
  }

  historico.sort((a, b) => {
    const ta = new Date(a.data || 0).getTime();
    const tb = new Date(b.data || 0).getTime();
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  // Histórico de envase DO tanka para outros destinos, filtrado apenas pelos
  // lotes que ainda possuem saldo (> 0) dentro do tanka.
  const lotesAtivosSet = new Set(
    lotes
      .filter((l) => roundVolume(l.volume || 0) > 0 && l.lote && l.lote !== "—")
      .map((l) => String(l.lote).trim().toUpperCase())
  );

  const historicoEnvaseDestinos = [];
  if (lotesAtivosSet.size > 0) {
    for (const t of transbordos || []) {
      const origensMatch = (t.origens || []).filter(
        (o) =>
          o?.tipo_origem === "tanka" &&
          matchesTanka(o, isotanqueId, tankaCodigo)
      );
      if (origensMatch.length === 0) continue;

      let volumeAtivo = 0;
      const lotesUsados = new Set();

      for (const o of origensMatch) {
        const lotesRet = (o.lotes_retirados || []).filter(
          (lr) => roundVolume(lr.volume_retirado || 0) > 0
        );
        if (lotesRet.length > 0) {
          for (const lr of lotesRet) {
            const normL = String(lr.lote || "").trim().toUpperCase();
            if (!normL || !lotesAtivosSet.has(normL)) continue;
            volumeAtivo += roundVolume(lr.volume_retirado || 0);
            lotesUsados.add(String(lr.lote).trim());
          }
        } else {
          const normL = String(o.lote || "").trim().toUpperCase();
          if (normL && lotesAtivosSet.has(normL)) {
            volumeAtivo += roundVolume(o.volume_retirado || 0);
            lotesUsados.add(String(o.lote).trim());
          }
        }
      }

      volumeAtivo = roundVolume(volumeAtivo);
      if (volumeAtivo <= 0) continue;

      const destinosLabels = (t.destinos || [])
        .map((d) => {
          const tipo = d.tipo_embalagem || "Destino";
          if (tipo === "Tankagem") {
            const cod = d.tanka_codigo || d.placa || "";
            return cod ? `Tanka ${cod}` : "Tankagem";
          }
          const ident = [d.placa, d.barril].filter(Boolean).join(" · ");
          if (ident) return `${tipo} ${ident}`;
          if (Number(d.quantidade_embalagens) > 0) {
            return `${tipo} (${d.quantidade_embalagens} un.)`;
          }
          return tipo;
        })
        .filter(Boolean);

      historicoEnvaseDestinos.push({
        codigo: t.codigo_transbordo || "",
        data: t.data || t.created_at || null,
        volume: volumeAtivo,
        massa: dens > 0 ? roundMass(volumeAtivo * dens) : 0,
        lotes: [...lotesUsados].join(", "),
        destinos: destinosLabels.join(", ") || "—",
        operadores: t.operadores || [],
      });
    }

    historicoEnvaseDestinos.sort((a, b) => {
      const ta = new Date(a.data || 0).getTime();
      const tb = new Date(b.data || 0).getTime();
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
  }

  return {
    id: isotanqueId,
    tanka: tankaCodigo,
    codigo_itku: isotanque.codigo_itku || "",
    produto_nome:
      isotanque.produto_nome || latest?.produto_nome || "",
    produto_codigo:
      isotanque.produto_codigo || latest?.produto_codigo || "",
    cliente_nome: isotanque.cliente_nome || latest?.cliente_nome || "",
    densidade: dens || latest?.densidade || isotanque.densidade || "",
    capacidade: roundVolume(isotanque.capacidade || 0),
    volume_atual: volumeAtual,
    massa_atual: dens > 0 ? roundMass(volumeAtual * dens) : 0,
    lotes,
    historico,
    historico_envase_destinos: historicoEnvaseDestinos,
  };
}

function findTankaVasilhameMatches(list, placas) {
  return (list || []).filter((v) => {
    if (v.tipo !== "Tankagem") return false;
    if (!placas.has(normPlaca(v.placa))) return false;
    const status = v.status || (v.data_saida ? "Expedido" : "No Pátio");
    return status === "No Pátio" || roundVolume(v.volume || 0) > 0;
  });
}

/**
 * Após origem tankagem: atualiza volume + composição nos vasilhames Tankagem.
 * Zera e expede quando o saldo chega a 0; baixa parcial mantém No Pátio.
 */
export async function syncTankaVasilhamesAfterOrigem({
  origens = [],
  destinos = [],
  dataSaida,
  isotanques = [],
  transbordos = [],
  editingTransbordoId = null,
  entities,
  vasilhamesList = null,
}) {
  const tankaOrigens = origens.filter(
    (o) => o.tipo_origem === "tanka" && o.entrada_id
  );
  if (tankaOrigens.length === 0 || !entities?.vasilhames) return;

  const seen = new Set();
  const list = vasilhamesList || (await entities.vasilhames.list());

  for (const o of tankaOrigens) {
    if (seen.has(o.entrada_id)) continue;
    seen.add(o.entrada_id);

    const iso = isotanques.find((i) => i.id === o.entrada_id);
    const tankaCodigo = iso?.tanka || o.entrada_codigo || "";
    const dens =
      parseDensidade(iso?.densidade || o.densidade) ||
      parseFloat(String(iso?.densidade || o.densidade || "0").replace(",", ".")) ||
      0;

    const remaining = computeTankaSaldo({
      isotanqueId: o.entrada_id,
      tankaCodigo,
      transbordos,
      excludeTransbordoId: editingTransbordoId,
      extraOrigens: origens,
      extraDestinos: destinos,
    });

    const lotesRestantes = computeTankaLotesDisponiveis({
      isotanqueId: o.entrada_id,
      tankaCodigo,
      transbordos,
      excludeTransbordoId: editingTransbordoId,
      extraOrigens: origens,
      extraDestinos: destinos,
    });

    const placas = new Set(
      [tankaCodigo, iso?.tanka, iso?.codigo_itku, o.entrada_codigo]
        .filter(Boolean)
        .map(normPlaca)
    );

    const matches = findTankaVasilhameMatches(list, placas);
    if (matches.length === 0) continue;

    const sorted = [...matches].sort((a, b) => {
      const da = new Date(a.created_at || a.created_date || 0).getTime();
      const db = new Date(b.created_at || b.created_date || 0).getTime();
      return da - db;
    });
    const primary = sorted[0];
    const others = sorted.slice(1);

    const composicao = lotesRestantes.map((l) => ({
      lote: l.lote,
      quantidade_l: l.quantidade_l,
      quantidade_kg: dens > 0 ? roundMass(l.quantidade_l * dens) : 0,
    }));
    const lote =
      (await dominantLoteOf(composicao)) || lotesRestantes[0]?.lote || "";
    const peso =
      dens > 0
        ? roundMass(remaining * dens)
        : roundMass(
            composicao.reduce((s, c) => s + (c.quantidade_kg || 0), 0)
          );

    if (remaining <= 0) {
      for (const v of matches) {
        const patch = {
          volume: 0,
          peso_liquido: 0,
          peso_bruto: roundMass(v.tara || 0),
          composicao: [],
          lote: v.lote || lote || "",
          data_saida: dataSaida || null,
          status: "Expedido",
        };
        await entities.vasilhames.update(v.id, patch);
        Object.assign(v, patch);
      }
      continue;
    }

    const primaryPatch = {
      volume: remaining,
      peso_liquido: peso,
      peso_bruto: roundMass((primary.tara || 0) + peso),
      composicao,
      lote,
      status: "No Pátio",
      data_saida: null,
    };
    await entities.vasilhames.update(primary.id, primaryPatch);
    Object.assign(primary, primaryPatch);

    // Consolida duplicatas: saldo fica só no registro principal
    for (const v of others) {
      const patch = {
        volume: 0,
        peso_liquido: 0,
        peso_bruto: roundMass(v.tara || 0),
        composicao: [],
        status: "Expedido",
        data_saida: dataSaida || null,
      };
      await entities.vasilhames.update(v.id, patch);
      Object.assign(v, patch);
    }
  }
}

/** @deprecated use syncTankaVasilhamesAfterOrigem */
export async function syncEmptyTankaVasilhames(opts) {
  return syncTankaVasilhamesAfterOrigem(opts);
}

/**
 * Após excluir (ou excluir logicamente) um transbordo, recalcula o volume
 * das tankas usadas como origem e restaura o registro em vasilhames.
 */
export async function restoreTankaVasilhamesAfterExclude({
  origens = [],
  excludeTransbordoId,
  isotanques = [],
  transbordos = [],
  entities,
  vasilhamesList = null,
}) {
  const tankaOrigens = origens.filter(
    (o) => o.tipo_origem === "tanka" && o.entrada_id
  );
  if (tankaOrigens.length === 0 || !entities?.vasilhames) return;

  const seen = new Set();
  const list = vasilhamesList || (await entities.vasilhames.list());

  for (const o of tankaOrigens) {
    if (seen.has(o.entrada_id)) continue;
    seen.add(o.entrada_id);

    const iso = isotanques.find((i) => i.id === o.entrada_id);
    const tankaCodigo = iso?.tanka || o.entrada_codigo || "";

    const remaining = computeTankaSaldo({
      isotanqueId: o.entrada_id,
      tankaCodigo,
      transbordos,
      excludeTransbordoId,
    });

    const lotesRestantes = computeTankaLotesDisponiveis({
      isotanqueId: o.entrada_id,
      tankaCodigo,
      transbordos,
      excludeTransbordoId,
    });

    const placas = new Set(
      [tankaCodigo, iso?.tanka, iso?.codigo_itku, o.entrada_codigo]
        .filter(Boolean)
        .map(normPlaca)
    );

    const matches = (list || []).filter((v) => {
      if (v.tipo !== "Tankagem") return false;
      return placas.has(normPlaca(v.placa));
    });

    const dens =
      parseDensidade(iso?.densidade || o.densidade) ||
      parseFloat(String(iso?.densidade || o.densidade || "0").replace(",", ".")) ||
      0;

    if (matches.length === 0) continue;

    const sorted = [...matches].sort((a, b) => {
      const da = new Date(a.created_at || a.created_date || 0).getTime();
      const db = new Date(b.created_at || b.created_date || 0).getTime();
      return da - db;
    });
    const primary = sorted[0];
    const others = sorted.slice(1);

    const composicao = lotesRestantes.map((l) => ({
      lote: l.lote,
      quantidade_l: l.quantidade_l,
      quantidade_kg: dens > 0 ? roundMass(l.quantidade_l * dens) : 0,
    }));
    const lote =
      (await dominantLoteOf(composicao)) ||
      lotesRestantes[0]?.lote ||
      primary.lote ||
      "";
    const peso =
      dens > 0 ? roundMass(remaining * dens) : roundMass(primary.peso_liquido || 0);

    const primaryPatch = {
      volume: Math.max(0, remaining),
      peso_liquido: remaining > 0 ? peso : 0,
      peso_bruto: roundMass((primary.tara || 0) + (remaining > 0 ? peso : 0)),
      composicao: remaining > 0 ? composicao : [],
      lote,
    };
    if (remaining > 0) {
      primaryPatch.status = "No Pátio";
      primaryPatch.data_saida = null;
    } else {
      primaryPatch.status = "Expedido";
    }
    await entities.vasilhames.update(primary.id, primaryPatch);
    Object.assign(primary, primaryPatch);

    for (const v of others) {
      const patch = {
        volume: 0,
        peso_liquido: 0,
        peso_bruto: roundMass(v.tara || 0),
        composicao: [],
        status: "Expedido",
      };
      await entities.vasilhames.update(v.id, patch);
      Object.assign(v, patch);
    }
  }
}
