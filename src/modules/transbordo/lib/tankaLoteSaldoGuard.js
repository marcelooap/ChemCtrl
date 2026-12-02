/**
 * Guarda de saldo por lote em origens tipo tanka.
 *
 * Impede Σ volume_retirado(lote X) > saldo disponível do lote X na tanka.
 * Diferente do ledger histórico (que faz spill FIFO silencioso), esta
 * validação é estrita: o rótulo declarado precisa caber no saldo daquele lote.
 */

import { roundVolume, formatVolume } from "@transbordo/lib/format";
import {
  computeTankaLotesDisponiveis,
  matchesTanka,
} from "@transbordo/lib/tankaVolume";

function asPayloadObject(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return typeof parsed === "object" && parsed != null ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? value : null;
}

function normLote(lote) {
  return String(lote || "").trim();
}

function tankaRefFromOrigem(origem) {
  return {
    isotanqueId:
      origem?.tanka_id ||
      (origem?.tipo_origem === "tanka" ? origem?.entrada_id : null) ||
      null,
    tankaCodigo:
      origem?.tanka_codigo ||
      origem?.entrada_codigo ||
      origem?.placa ||
      "",
  };
}

/**
 * Expande uma origem tanka em fatias { lote, volume }.
 * Preferência: lotes_retirados; senão lote + volume_retirado.
 */
export function expandOrigemLoteVolumes(origem) {
  const lotes = (origem?.lotes_retirados || []).filter(
    (l) => roundVolume(l.volume_retirado || 0) > 0
  );
  if (lotes.length > 0) {
    return lotes.map((l) => ({
      lote: normLote(l.lote),
      volume: roundVolume(l.volume_retirado || 0),
    }));
  }
  const vol = roundVolume(origem?.volume_retirado || 0);
  if (!(vol > 0)) return [];
  return [{ lote: normLote(origem?.lote), volume: vol }];
}

/**
 * Abate volume de validações pendentes por (tanka, lote).
 * @returns {Map<string, Map<string, number>>} tankaKey → (lote → L)
 */
export function sumPendenciasTankaLotes({
  validacoesPendentes = [],
  excludeValidacaoId = null,
} = {}) {
  /** @type {Map<string, Map<string, number>>} */
  const byTanka = new Map();

  const tankaKey = (isotanqueId, tankaCodigo) => {
    if (isotanqueId) return `id:${isotanqueId}`;
    const c = String(tankaCodigo || "")
      .trim()
      .toUpperCase();
    return c ? `codigo:${c}` : "";
  };

  const addSaida = (isotanqueId, tankaCodigo, lote, volume) => {
    const vol = roundVolume(volume);
    if (!(vol > 0)) return;
    const key = tankaKey(isotanqueId, tankaCodigo);
    if (!key) return;
    let byLote = byTanka.get(key);
    if (!byLote) {
      byLote = new Map();
      byTanka.set(key, byLote);
    }
    const lk = normLote(lote) || "—";
    byLote.set(lk, roundVolume((byLote.get(lk) || 0) + vol));
  };

  for (const val of validacoesPendentes || []) {
    if (!val) continue;
    const status = String(val.status || "").trim().toLowerCase();
    if (status && status !== "pendente") continue;
    if (
      excludeValidacaoId &&
      String(val.id) === String(excludeValidacaoId)
    ) {
      continue;
    }

    const payload =
      asPayloadObject(val.transbordo_payload) ||
      asPayloadObject(val.payload) ||
      {};

    for (const o of payload.origens || []) {
      if ((o?.tipo_origem || "") !== "tanka") continue;
      const { isotanqueId, tankaCodigo } = tankaRefFromOrigem(o);
      for (const slice of expandOrigemLoteVolumes(o)) {
        addSaida(isotanqueId, tankaCodigo, slice.lote, slice.volume);
      }
    }
  }

  return byTanka;
}

function lookupPendencia(
  pendByTanka,
  isotanqueId,
  tankaCodigo,
  lote
) {
  if (!pendByTanka || pendByTanka.size === 0) return 0;
  const keys = [];
  if (isotanqueId) keys.push(`id:${isotanqueId}`);
  const c = String(tankaCodigo || "")
    .trim()
    .toUpperCase();
  if (c) keys.push(`codigo:${c}`);
  const lk = normLote(lote) || "—";
  let total = 0;
  for (const key of keys) {
    const byLote = pendByTanka.get(key);
    if (!byLote) continue;
    total = roundVolume(total + (byLote.get(lk) || 0));
  }
  return total;
}

/**
 * Saldo disponível por lote na tanka, abatendo pendências e extras do payload.
 */
export function availableTankaLotesMap({
  isotanqueId,
  tankaCodigo = "",
  transbordos = [],
  excludeTransbordoId = null,
  ajustes = [],
  validacoesPendentes = [],
  excludeValidacaoId = null,
  extraOrigens = [],
} = {}) {
  const lotes = computeTankaLotesDisponiveis({
    isotanqueId,
    tankaCodigo,
    transbordos,
    excludeTransbordoId,
    ajustes,
    extraOrigens,
  });
  /** @type {Map<string, number>} */
  const map = new Map();
  for (const l of lotes) {
    const key = normLote(l.lote) || "—";
    map.set(key, roundVolume((map.get(key) || 0) + (l.quantidade_l || 0)));
  }

  const pend = sumPendenciasTankaLotes({
    validacoesPendentes,
    excludeValidacaoId,
  });
  for (const [lote, qty] of map) {
    const reserved = lookupPendencia(pend, isotanqueId, tankaCodigo, lote);
    if (reserved > 0) {
      map.set(lote, Math.max(0, roundVolume(qty - reserved)));
    }
  }
  // Pendências de lotes que o histórico ainda não lista
  const pendKeys = [];
  if (isotanqueId) pendKeys.push(`id:${isotanqueId}`);
  const c = String(tankaCodigo || "")
    .trim()
    .toUpperCase();
  if (c) pendKeys.push(`codigo:${c}`);
  for (const pk of pendKeys) {
    const byLote = pend.get(pk);
    if (!byLote) continue;
    for (const [lote] of byLote) {
      if (!map.has(lote)) map.set(lote, 0);
    }
  }

  return map;
}

/**
 * Se o lote declarado (ou fatias) excede o saldo daquele lote na tanka, mas o
 * volume total cabe no saldo da tanka, expande `lotes_retirados` em FIFO
 * (declarado primeiro, depois demais lotes na ordem do ledger).
 *
 * Evita gravar rótulo único sobre volume misturado (caso T525/T504/T477).
 * Se o volume total não cabe, devolve a origem inalterada (a validação estrita falha depois).
 *
 * @returns {{ origens: object[], adjusted: boolean, adjustments: Array<{ tanka: string, from: string, slices: object[] }> }}
 */
export function reconcileTankaOrigensLotesFifo({
  origens = [],
  transbordos = [],
  excludeTransbordoId = null,
  ajustes = [],
  validacoesPendentes = [],
  excludeValidacaoId = null,
} = {}) {
  const adjustments = [];
  /** @type {Map<string, Map<string, number>>} */
  const availableByTanka = new Map();

  const cacheKey = (isotanqueId, tankaCodigo) => {
    if (isotanqueId) return `id:${isotanqueId}`;
    const c = String(tankaCodigo || "")
      .trim()
      .toUpperCase();
    return c ? `codigo:${c}` : "";
  };

  const getAvailable = (isotanqueId, tankaCodigo) => {
    const key = cacheKey(isotanqueId, tankaCodigo);
    if (!key) return null;
    if (availableByTanka.has(key)) return availableByTanka.get(key);
    const map = availableTankaLotesMap({
      isotanqueId,
      tankaCodigo,
      transbordos,
      excludeTransbordoId,
      ajustes,
      validacoesPendentes,
      excludeValidacaoId,
    });
    // Cópia mutável por payload
    const copy = new Map(map);
    availableByTanka.set(key, copy);
    if (isotanqueId && tankaCodigo) {
      const codeKey = cacheKey(null, tankaCodigo);
      if (codeKey && !availableByTanka.has(codeKey)) {
        availableByTanka.set(codeKey, copy);
      }
    }
    return copy;
  };

  const nextOrigens = (origens || []).map((origem) => {
    if ((origem?.tipo_origem || "") !== "tanka") return origem;

    const { isotanqueId, tankaCodigo } = tankaRefFromOrigem(origem);
    const available = getAvailable(isotanqueId, tankaCodigo);
    if (!available) return origem;

    const slicesIn = expandOrigemLoteVolumes(origem);
    const totalSolicitado = roundVolume(
      slicesIn.reduce((s, x) => s + x.volume, 0)
    );
    if (!(totalSolicitado > 0)) return origem;

    const totalDisp = roundVolume(
      [...available.values()].reduce((s, v) => s + Math.max(0, v), 0)
    );
    if (totalSolicitado > totalDisp) {
      // Sem saldo total — deixa a validação estrita rejeitar.
      return origem;
    }

    let needsExpand = false;
    for (const slice of slicesIn) {
      const key = slice.lote || "—";
      const disp = Math.max(0, roundVolume(available.get(key) || 0));
      if (slice.volume > disp) {
        needsExpand = true;
        break;
      }
    }
    if (!needsExpand) {
      // Consome do cache na ordem declarada
      for (const slice of slicesIn) {
        const key = slice.lote || "—";
        const disp = Math.max(0, roundVolume(available.get(key) || 0));
        available.set(key, Math.max(0, roundVolume(disp - slice.volume)));
      }
      return origem;
    }

    // FIFO: declarado primeiro (primeiro slice / origem.lote), depois demais.
    const declaredKey = slicesIn[0]?.lote || normLote(origem.lote) || "—";
    const working = new Map(available);
    const slicesOut = [];
    let remaining = totalSolicitado;

    const takeFrom = (key) => {
      if (remaining <= 0) return;
      const disp = Math.max(0, roundVolume(working.get(key) || 0));
      if (!(disp > 0)) return;
      const take = Math.min(disp, remaining);
      slicesOut.push({
        lote: key === "—" ? "" : key,
        volume_retirado: take,
        saldo_disponivel: disp,
      });
      working.set(key, roundVolume(disp - take));
      remaining = roundVolume(remaining - take);
    };

    takeFrom(declaredKey);
    for (const [key] of working) {
      if (remaining <= 0) break;
      if (key === declaredKey) continue;
      takeFrom(key);
    }

    if (remaining > 0 || slicesOut.length === 0) {
      return origem;
    }

    // Atualiza cache global com o que foi consumido
    for (const [key, qty] of working) {
      available.set(key, qty);
    }

    const label =
      String(tankaCodigo || "").trim() ||
      String(isotanqueId || "").trim() ||
      "tanka";
    adjustments.push({
      tanka: label,
      from: declaredKey,
      slices: slicesOut,
    });

    return {
      ...origem,
      lote: slicesOut[0]?.lote || origem.lote || "",
      volume_retirado: totalSolicitado,
      lotes_retirados: slicesOut,
      lotes_disponiveis: slicesOut.map((s) => ({
        lote: s.lote,
        quantidade_l: s.saldo_disponivel,
        saldo_disponivel: s.saldo_disponivel,
      })),
    };
  });

  return {
    origens: nextOrigens,
    adjusted: adjustments.length > 0,
    adjustments,
  };
}

/**
 * Valida que cada retirada por lote de origens tanka cabe no saldo do lote.
 *
 * @returns {{ ok: boolean, violations: Array<{ tanka: string, lote: string, disponivel: number, solicitado: number, message: string }> }}
 */
export function validateTankaOrigensLoteSaldo({
  origens = [],
  transbordos = [],
  excludeTransbordoId = null,
  ajustes = [],
  validacoesPendentes = [],
  excludeValidacaoId = null,
} = {}) {
  const tankaOrigens = (origens || []).filter(
    (o) => (o?.tipo_origem || "") === "tanka"
  );
  if (tankaOrigens.length === 0) {
    return { ok: true, violations: [] };
  }

  /** Cache: tankaKey → Map<lote, disponivel> (mutável conforme consumimos o payload) */
  const availableByTanka = new Map();
  const violations = [];

  const resolveCacheKey = (isotanqueId, tankaCodigo) => {
    if (isotanqueId) return `id:${isotanqueId}`;
    const c = String(tankaCodigo || "")
      .trim()
      .toUpperCase();
    return c ? `codigo:${c}` : "";
  };

  const getAvailable = (isotanqueId, tankaCodigo) => {
    const key = resolveCacheKey(isotanqueId, tankaCodigo);
    if (!key) return null;
    if (availableByTanka.has(key)) return availableByTanka.get(key);

    // Também tenta casar por código se a chave for id (e vice-versa) via matches
    const map = availableTankaLotesMap({
      isotanqueId,
      tankaCodigo,
      transbordos,
      excludeTransbordoId,
      ajustes,
      validacoesPendentes,
      excludeValidacaoId,
    });
    availableByTanka.set(key, map);
    // Alias por código para matching consistente nas próximas origens
    if (isotanqueId && tankaCodigo) {
      const codeKey = resolveCacheKey(null, tankaCodigo);
      if (codeKey && !availableByTanka.has(codeKey)) {
        availableByTanka.set(codeKey, map);
      }
    }
    return map;
  };

  for (const origem of tankaOrigens) {
    const { isotanqueId, tankaCodigo } = tankaRefFromOrigem(origem);
    const label =
      String(tankaCodigo || "").trim() ||
      String(isotanqueId || "").trim() ||
      "tanka";
    const available = getAvailable(isotanqueId, tankaCodigo);
    if (!available) {
      violations.push({
        tanka: label,
        lote: normLote(origem.lote) || "—",
        disponivel: 0,
        solicitado: roundVolume(origem.volume_retirado || 0),
        message: `Origem tanka sem identificação (${label}).`,
      });
      continue;
    }

    // Também valida volume total ≤ soma dos lotes (tanka)
    const totalSolicitado = roundVolume(
      expandOrigemLoteVolumes(origem).reduce((s, x) => s + x.volume, 0)
    );
    const totalDisp = roundVolume(
      [...available.values()].reduce((s, v) => s + Math.max(0, v), 0)
    );
    if (totalSolicitado > totalDisp) {
      violations.push({
        tanka: label,
        lote: "(total)",
        disponivel: totalDisp,
        solicitado: totalSolicitado,
        message: `Volume retirado (${formatVolume(totalSolicitado)} L) excede o saldo da ${label} (${formatVolume(totalDisp)} L).`,
      });
    }

    for (const slice of expandOrigemLoteVolumes(origem)) {
      const loteKey = slice.lote || "—";
      const disp = Math.max(0, roundVolume(available.get(loteKey) || 0));
      const solicitado = roundVolume(slice.volume);
      if (solicitado > disp) {
        violations.push({
          tanka: label,
          lote: loteKey,
          disponivel: disp,
          solicitado,
          message: `Lote ${loteKey} na ${label}: solicitado ${formatVolume(solicitado)} L, disponível ${formatVolume(disp)} L.`,
        });
      }
      // Consome do cache para a próxima origem do mesmo payload
      available.set(loteKey, Math.max(0, roundVolume(disp - solicitado)));
    }
  }

  return { ok: violations.length === 0, violations };
}

/**
 * Mensagem única para UI / throw.
 */
export function formatTankaLoteSaldoViolations(violations = []) {
  if (!violations.length) return "";
  return violations.map((v) => v.message).join(" ");
}

/** True se a origem/ref aponta para a mesma tanka. */
export function sameTankaOrigem(a, b) {
  if (!a || !b) return false;
  return (
    matchesTanka(a, b.tanka_id || b.entrada_id, b.tanka_codigo || b.entrada_codigo) ||
    matchesTanka(b, a.tanka_id || a.entrada_id, a.tanka_codigo || a.entrada_codigo)
  );
}
