/**
 * Utilitários de composição de lotes em vasilhames (fracionamento / top-up).
 */

import {
  parseDensidade,
  roundVolume,
  roundMass,
  litrosFromMassaKg,
  massaKgFromLitrosOperacionais,
  distributeByWeights,
  qtdEmbalagensFromVolume,
} from "@transbordo/lib/format";
import {
  isUnidadeMassaEntrada,
  findTransbordosForVasilhame,
} from "@transbordo/lib/estoqueSaldo";
import {
  calculateFIFOAllocation,
  expandOrigensForFifo,
} from "@transbordo/lib/fifo";
import { isCabecalhoValidacaoVasilhame } from "@shared/services/validacaoUnificadaRules";
import {
  TIPOS_NAO_VASILHAME,
  VOLUME_PADRAO_EMBALAGEM,
  getQuantidadeEmbalagensFromVasilhame,
  isDestinoEmbalagemUnitaria,
  isVasilhameLegadoEmbalado,
} from "@transbordo/lib/tiposEmbalagem";
import {
  calcSaidaQuantidadeTotal,
  saidaItemQuantidadeKg,
} from "@transbordo/lib/saidaOrigem";
import { containerAsVolumeSource } from "@transbordo/lib/containerVolumeSource";

/** Rótulo sintético — só quando há residual sem lote real atribuível. */
export const LOTE_APORTE_ANTERIOR = "Aporte anterior";

export const isOrigemEmbaladoMassa = (origem) => {
  const embalado =
    origem?.tipo_origem === "embalado" || Boolean(origem?.embalado);
  if (!embalado) return false;
  return isUnidadeMassaEntrada(origem?.unidade_medida || "kg");
};

const placaKey = (placa, barril) =>
  `${String(placa || "").trim().toUpperCase()}||${String(barril || "").trim().toUpperCase()}`;

const isLoteReal = (lote) => {
  const l = (lote || "").trim();
  return Boolean(l) && l !== LOTE_APORTE_ANTERIOR;
};

function opTimeMs(transbordo) {
  const raw =
    transbordo?.data ||
    transbordo?.updated_at ||
    transbordo?.created_at ||
    transbordo?.created_date ||
    0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Quando o cabeçalho/composição não têm ID: busca o OP do tanque nos
 * transbordos. Preferência: último destino em que a placa ficou fracionada.
 */
function resolveNumeroOpFromTransbordos(vasilhame, transbordos = []) {
  if (!vasilhame || !Array.isArray(transbordos) || transbordos.length === 0) {
    return "";
  }

  if (vasilhame.transbordo_id) {
    const byId = transbordos.find(
      (t) => String(t?.id) === String(vasilhame.transbordo_id)
    );
    const code = String(byId?.codigo_transbordo || "").trim();
    if (code) return code;
  }

  const hits = [];
  const vasId = vasilhame.id != null ? String(vasilhame.id) : "";
  for (const t of transbordos) {
    const code = String(t?.codigo_transbordo || "").trim();
    if (!code) continue;
    const destinos = Array.isArray(t.destinos) ? t.destinos : [];
    for (let i = 0; i < destinos.length; i++) {
      const d = destinos[i];
      if ((d?.tipo_embalagem || "Vasilhame") !== "Vasilhame") continue;
      const byExistente =
        vasId &&
        d?.vasilhame_existente_id != null &&
        String(d.vasilhame_existente_id) === vasId;
      const byPlaca = destinoNaPlaca(d, vasilhame.placa, vasilhame.barril);
      if (!byExistente && !byPlaca) continue;
      hits.push({
        code,
        fracionado: d?.fracionado === true,
        byExistente,
        tMs: opTimeMs(t),
        destIndex: i,
      });
    }
  }
  if (hits.length === 0) return "";

  const byTime = (a, b) =>
    b.tMs - a.tMs || b.destIndex - a.destIndex;
  // Vínculo explícito tem prioridade; senão todos os destinos da placa.
  const pool = hits.some((h) => h.byExistente)
    ? hits.filter((h) => h.byExistente)
    : hits;
  // Último OP em que o tanque ficou fracionado (pedido operacional).
  const lastFrac = pool
    .filter((h) => h.fracionado)
    .sort(byTime)[0];
  if (lastFrac) return lastFrac.code;
  return pool.slice().sort(byTime)[0].code;
}

/**
 * ID operacional do tanque na listagem (T648, E012, …).
 * Cabeçalho → composição → transbordo_id/placa nos OPs (último fracionado).
 */
export function resolveVasilhameNumeroOp(vasilhame, transbordos = []) {
  if (!vasilhame) return "";
  const header = String(vasilhame.numero_op || vasilhame.codigo || "").trim();
  if (header && header.toLowerCase() !== "manual") return header;

  const codes = (Array.isArray(vasilhame.composicao) ? vasilhame.composicao : [])
    .map((c) => String(c?.transbordo_codigo || "").trim())
    .filter((c) => c && c.toLowerCase() !== "manual");
  if (codes.length > 0) {
    // Último código da composição = último aporte (inclui o OP em que ficou fracionado).
    return codes[codes.length - 1];
  }

  return resolveNumeroOpFromTransbordos(vasilhame, transbordos) || header || "";
}

/** Patch idempotente: preenche numero_op ausente (composição ou histórico de OPs). */
export function healMissingNumeroOpPatch(vasilhame, transbordos = []) {
  if (!vasilhame?.id) return null;
  const current = String(vasilhame.numero_op || vasilhame.codigo || "").trim();
  if (current && current.toLowerCase() !== "manual") return null;
  const recovered = resolveVasilhameNumeroOp(vasilhame, transbordos);
  if (!recovered || recovered === current) return null;
  return { numero_op: recovered };
}

const hasAporteAnterior = (composicao = []) =>
  (composicao || []).some(
    (c) => (c.lote || "").trim() === LOTE_APORTE_ANTERIOR
  );

/** Soma residual ao primeiro entry do lote alvo (evita inventar "Aporte anterior"). */
function foldResidualIntoLote(raw, loteAlvo, residual, dens) {
  let folded = false;
  return raw.map((c) => {
    if (folded || (c.lote || "").trim() !== loteAlvo) return c;
    folded = true;
    const qL = roundVolume((c.quantidade_l || 0) + residual);
    return {
      ...c,
      quantidade_l: qL,
      quantidade_kg:
        dens > 0
          ? roundMass(qL * dens)
          : roundMass((c.quantidade_kg || 0) + residual * dens),
    };
  });
}

/**
 * Garante que o volume atual do tanque esteja representado na composição.
 * Se composicao estiver vazia ou incompleta, semeia com lote/volume existentes
 * para não perder o aporte inicial ao completar (top-up).
 */
export function seedComposicaoFromVasilhame(v) {
  if (!v) return [];
  const dens =
    parseFloat(String(v.densidade || "0").replace(",", ".")) || 0;
  const vol = roundVolume(v.volume || 0);
  const raw = Array.isArray(v.composicao)
    ? v.composicao.filter((c) => roundVolume(c.quantidade_l || 0) > 0)
    : [];
  const compVol = roundVolume(
    raw.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );

  if (vol <= 0) return raw;

  if (raw.length === 0) {
    return [
      {
        lote: v.lote || "",
        quantidade_l: vol,
        quantidade_kg:
          roundMass(v.peso_liquido || 0) ||
          (dens > 0 ? roundMass(vol * dens) : 0),
        transbordo_codigo: v.numero_op || v.codigo || null,
        data: null,
      },
    ];
  }

  // Volume do tanque maior que a soma da composição → falta o aporte inicial
  if (vol > compVol) {
    const residual = vol - compVol;
    const lotesReais = new Set(
      raw.map((c) => (c.lote || "").trim()).filter(isLoteReal)
    );
    const loteCampo = (v.lote || "").trim();
    const loteCampoReal =
      loteCampo && loteCampo !== LOTE_APORTE_ANTERIOR ? loteCampo : "";

    // Mesmo lote já na composição (ou único lote real) → incorpora residual nele
    if (loteCampoReal && lotesReais.has(loteCampoReal)) {
      return foldResidualIntoLote(raw, loteCampoReal, residual, dens);
    }
    if (!loteCampoReal && lotesReais.size === 1) {
      return foldResidualIntoLote(raw, [...lotesReais][0], residual, dens);
    }

    // Lote do tanque ainda não está na composição → usa esse lote
    const loteInicial =
      loteCampoReal && !lotesReais.has(loteCampoReal)
        ? loteCampoReal
        : LOTE_APORTE_ANTERIOR;

    return [
      {
        lote: loteInicial,
        quantidade_l: residual,
        quantidade_kg: dens > 0 ? roundMass(residual * dens) : 0,
        transbordo_codigo: v.numero_op || v.codigo || null,
        data: null,
      },
      ...raw,
    ];
  }

  return raw;
}

/** Só absorve residual de arredondamento — nunca inventa milhares de litros. */
const ALIGN_VOLUME_TOLERANCIA_L = 1;
const TOLERANCIA_TANQUE_CHEIO_L = 0.5;

function fifoEntryKey(e) {
  return `${String(e.transbordo_codigo || "").trim()}|${e.destino_index ?? ""}|${(e.lote || "").trim()}|${roundVolume(e.quantidade_l || 0)}`;
}

function dedupeFifoEntries(entries = []) {
  const seen = new Set();
  const out = [];
  for (const e of entries || []) {
    const key = fifoEntryKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/**
 * Capacidade operacional do tanque. Vasilhame padrão é 5.000 L; 10.000 L no
 * cadastro é o caso típico de volume duplicado, não um tanque real de 10 m³.
 */
export function capacidadeOperacionalDoTanque(vasilhame, fifoSum = 0) {
  const cap = Number(vasilhame?.capacidade);
  const stored = roundVolume(vasilhame?.volume || 0);
  const hasCap = Number.isFinite(cap) && cap > 0;
  const looksLikeTanque5000 =
    Math.abs(stored - 10000) < 1 ||
    Math.abs(fifoSum - 10000) < 1 ||
    Math.abs(stored - 5000) < 1 ||
    Math.abs(fifoSum - 5000) < 1;

  if (hasCap && Math.abs(cap - 10000) < 1 && looksLikeTanque5000) {
    return 5000;
  }
  if (hasCap) return roundVolume(cap);
  if (looksLikeTanque5000) return 5000;
  return 0;
}

/**
 * Quando vários OPs apontam para a mesma placa e a soma ultrapassa a
 * capacidade, os destinos mais antigos costumam ter o volume acumulado
 * (tanque cheio) em vez do incremento. Recorta do fim para o começo.
 */
function clipFifoEntriesToCapacidade(entries = [], capacidade, dens = 0) {
  const cap = roundVolume(capacidade || 0);
  if (!(cap > 0) || entries.length === 0) return entries;
  const sum = roundVolume(entries.reduce((s, e) => s + (e.quantidade_l || 0), 0));
  if (sum <= cap + TOLERANCIA_TANQUE_CHEIO_L) return entries;

  let remaining = cap;
  const kept = [];
  for (let i = entries.length - 1; i >= 0 && remaining > 0; i--) {
    const e = entries[i];
    const take = roundVolume(Math.min(e.quantidade_l || 0, remaining));
    if (take <= 0) continue;
    const kg =
      dens > 0
        ? roundMass(take * dens)
        : (e.quantidade_l || 0) > 0
          ? roundMass(((e.quantidade_kg || 0) * take) / e.quantidade_l)
          : roundMass(e.quantidade_kg || 0);
    kept.push({ ...e, quantidade_l: take, quantidade_kg: kg });
    remaining = roundVolume(remaining - take);
  }
  return kept.reverse();
}

function composicaoSignature(list = []) {
  return (list || [])
    .map(
      (c) =>
        `${String(c.transbordo_codigo || "").trim()}|${(c.lote || "").trim()}|${roundVolume(c.quantidade_l || 0)}|${roundMass(c.quantidade_kg || 0)}`
    )
    .join(";");
}

/**
 * Recalcula quantidade_kg por entrada a partir dos litros operacionais.
 * Usa massaKgFromLitrosOperacionais (917 L → 1.000 kg, não 999,53) e alinha
 * o residual para a soma fechar com a massa canônica do volume total.
 */
export function alignComposicaoKgToDensidade(
  composicao = [],
  densidade,
  volumeTotal
) {
  const dens = parseDensidade(densidade);
  const base = Array.isArray(composicao) ? composicao : [];
  if (!(dens > 0) || base.length === 0) return base;

  const next = base.map((c) => {
    const qL = roundVolume(c.quantidade_l || 0);
    const preferida = roundMass(c.quantidade_kg || 0);
    return {
      ...c,
      quantidade_l: qL,
      quantidade_kg:
        qL > 0 ? massaKgFromLitrosOperacionais(qL, dens, preferida) : 0,
    };
  });

  const volSum = roundVolume(
    next.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );
  const targetVol =
    volumeTotal != null && roundVolume(volumeTotal) > 0
      ? roundVolume(volumeTotal)
      : volSum;
  if (!(targetVol > 0)) return next;

  const kgAlvo = massaKgFromLitrosOperacionais(targetVol, dens);
  const kgAtual = roundMass(
    next.reduce((s, c) => s + (c.quantidade_kg || 0), 0)
  );
  const diffKg = roundMass(kgAlvo - kgAtual);
  if (diffKg === 0 || next.length === 0) return next;

  // Absorve residual em linha fracionária (parcial); nunca desfaz 1.000 kg inteiro.
  let idx = -1;
  for (let i = next.length - 1; i >= 0; i -= 1) {
    const kg = Number(next[i].quantidade_kg) || 0;
    if (kg > 0 && Math.abs(kg - Math.round(kg)) > 1e-6) {
      idx = i;
      break;
    }
  }
  if (idx < 0) idx = next.length - 1;
  next[idx] = {
    ...next[idx],
    quantidade_kg: Math.max(
      0,
      roundMass((next[idx].quantidade_kg || 0) + diffKg)
    ),
  };
  return next;
}

/**
 * Corrige composição/peso líquido divergentes da densidade cadastrada.
 * Também corrige volume off-by-one (1.501 vs 1.500 da composição). Idempotente.
 */
export function repairComposicaoKgFromDensidadePatch(vasilhame) {
  if (!vasilhame?.id) return null;
  const tipo = vasilhame.tipo || "Vasilhame";
  if (tipo !== "Vasilhame" && tipo !== "Tankagem") return null;
  if (isDestinoEmbalagemUnitaria(tipo) || isVasilhameLegadoEmbalado(tipo)) {
    return null;
  }

  const dens = parseDensidade(vasilhame.densidade);
  if (!(dens > 0)) return null;

  const composicao = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao
    : [];
  const compSum = roundVolume(
    composicao.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
  );
  const storedVol = roundVolume(vasilhame.volume || 0);
  // 1.501 L gravado com composição 1.500 L → usa a soma envasada.
  let volume = storedVol;
  if (
    compSum > 0 &&
    storedVol > 0 &&
    Math.abs(storedVol - compSum) > 0.01 &&
    Math.abs(storedVol - compSum) <= 1.001
  ) {
    volume = compSum;
  } else if (!(volume > 0)) {
    volume = compSum;
  }
  if (!(volume > 0)) return null;

  const aligned =
    composicao.length > 0
      ? alignComposicaoKgToDensidade(composicao, dens, volume)
      : composicao;
  const pesoAlvo = massaKgFromLitrosOperacionais(volume, dens);
  const pesoAtual = roundMass(vasilhame.peso_liquido || 0);
  const tara = roundMass(vasilhame.tara || 0);
  const sameComp =
    composicao.length === 0 ||
    composicaoSignature(composicao) === composicaoSignature(aligned);
  const sameKg = Math.abs(pesoAtual - pesoAlvo) < 1e-9;
  const sameVol = Math.abs(storedVol - volume) < 0.01;
  if (sameComp && sameKg && sameVol) return null;

  return {
    ...(composicao.length > 0 ? { composicao: aligned } : {}),
    ...(!sameVol ? { volume } : {}),
    peso_liquido: pesoAlvo,
    peso_bruto: roundMass(tara + pesoAlvo),
  };
}

/**
 * Reconstrói composição a partir dos destinos FIFO que caíram nesta placa.
 * @param {{ alignToVolume?: boolean }} options — se true, só alinha residual de arredondamento
 *   (|diff| ≤ 1 L). Nunca padra a composição a um volume inflado do cadastro.
 */
export function rebuildComposicaoFromTransbordos(
  vasilhame,
  transbordos = [],
  options = {}
) {
  const { alignToVolume = true } = options;
  if (!vasilhame?.placa) return seedComposicaoFromVasilhame(vasilhame);

  const sorted = [...(transbordos || [])].sort((a, b) => {
    const ta = new Date(a.created_at || a.created_date || a.data || 0).getTime();
    const tb = new Date(b.created_at || b.created_date || b.data || 0).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });

  const entries = [];
  for (const raw of sorted) {
    const t = transbordoOperacionalEmLitros(raw);
    const fifo = composicaoFifoNaPlaca(t, vasilhame.placa, vasilhame.barril);
    if (fifo.length > 0) {
      entries.push(...fifo);
      continue;
    }

    const dens =
      parseDensidade(t.densidade) || parseDensidade(vasilhame.densidade);
    (t.destinos || []).forEach((d, destinoIndex) => {
      if (!destinoNaPlaca(d, vasilhame.placa, vasilhame.barril)) return;
      const volDest = roundVolume(d.volume_total || d.volume || 0);
      if (volDest <= 0) return;
      const kgDest = roundMass(d.peso_liquido || 0);
      entries.push({
        lote: d.lote || t.lote || "",
        quantidade_l: volDest,
        quantidade_kg:
          dens > 0
            ? massaKgFromLitrosOperacionais(volDest, dens, kgDest)
            : kgDest > 0
              ? kgDest
              : 0,
        transbordo_codigo: t.codigo_transbordo || null,
        data: t.data || null,
        destino_index: destinoIndex,
      });
    });
  }

  if (entries.length === 0) {
    return seedComposicaoFromVasilhame(vasilhame);
  }

  const unique = dedupeFifoEntries(entries);
  const dens =
    parseDensidade(vasilhame.densidade) ||
    parseDensidade(sorted.find((t) => parseDensidade(t.densidade))?.densidade);
  const fifoSum = roundVolume(
    unique.reduce((s, e) => s + (e.quantidade_l || 0), 0)
  );
  const cap = capacidadeOperacionalDoTanque(vasilhame, fifoSum);
  const clipped = clipFifoEntriesToCapacidade(unique, cap, dens);

  const sum = roundVolume(clipped.reduce((s, e) => s + e.quantidade_l, 0));
  const vol = roundVolume(vasilhame.volume || 0);
  if (alignToVolume && vol > 0 && sum !== vol && clipped.length > 0) {
    const diff = vol - sum;
    if (Math.abs(diff) <= ALIGN_VOLUME_TOLERANCIA_L) {
      clipped[clipped.length - 1].quantidade_l = Math.max(
        0,
        roundVolume(clipped[clipped.length - 1].quantidade_l + diff)
      );
    }
  }

  const filtered = clipped.filter((e) => e.quantidade_l > 0);
  if (!(dens > 0) || filtered.length === 0) return filtered;
  const targetVol = roundVolume(
    filtered.reduce((s, e) => s + (e.quantidade_l || 0), 0)
  );
  return alignComposicaoKgToDensidade(filtered, dens, targetVol);
}

/** Agrega composição por lote (soma L e kg). */
export function aggregateComposicaoByLote(composicao = []) {
  const map = new Map();
  for (const c of composicao || []) {
    const loteKey = (c.lote || "").trim() || "—";
    const prev = map.get(loteKey) || {
      lote: loteKey === "—" ? "" : loteKey,
      quantidade_l: 0,
      quantidade_kg: 0,
      historico: [],
    };
    const qL = roundVolume(c.quantidade_l || 0);
    const qKg = roundMass(c.quantidade_kg || 0);
    prev.quantidade_l += qL;
    prev.quantidade_kg += qKg;
    prev.historico.push({
      lote: c.lote || "",
      quantidade_l: qL,
      quantidade_kg: qKg,
      transbordo_codigo: c.transbordo_codigo || null,
      data: c.data || null,
    });
    map.set(loteKey, prev);
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      quantidade_l: roundVolume(r.quantidade_l),
      quantidade_kg: roundMass(r.quantidade_kg),
    }))
    .sort((a, b) => b.quantidade_l - a.quantidade_l);
}

/**
 * Data em que o lote foi envasado na embalagem (mais recente do histórico).
 * Aceita item agregado (`historico[]`) ou entrada simples da composição.
 */
export function getLoteEnvaseDate(item) {
  if (!item) return null;
  const rawDates = Array.isArray(item.historico)
    ? item.historico.map((h) => h?.data).filter(Boolean)
    : item.data
      ? [item.data]
      : [];
  const dates = rawDates
    .map((d) =>
      new Date(String(d).includes("T") ? d : `${String(d).slice(0, 10)}T00:00:00`)
    )
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => b - a);
  return dates.length > 0 ? dates[0] : null;
}

const toDateOnly = (value) => {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, 10) : "";
};

const sameLoteText = (a, b) => (a || "").trim() === (b || "").trim();

/**
 * Registros de estoque (entrada) que originaram o lote do vasilhame,
 * do vínculo mais confiável para o menos confiável:
 * 1) id do estoque na composição; 2) entrada da composição;
 * 3) origens dos transbordos do tanque; 4) código da entrada; 5) mesmo lote.
 * Dentro de cada grupo, registros do mesmo lote vêm primeiro.
 */
function listEstoqueOrigemDoLote(vasilhame, lote, entries, estoqueById, transbordos) {
  const all = [...estoqueById.values()].filter(Boolean);
  const result = [];
  const seen = new Set();
  const push = (rows) => {
    const ordered = [
      ...rows.filter((r) => sameLoteText(r.lote, lote)),
      ...rows.filter((r) => !sameLoteText(r.lote, lote)),
    ];
    for (const row of ordered) {
      const key = row?.id ?? row;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(row);
    }
  };

  push(
    entries
      .flatMap((c) => [c.estoque_id, c.entrada_id])
      .map((id) => (id ? estoqueById.get(id) : null))
      .filter(Boolean)
  );

  const entradaIds = new Set(entries.map((c) => c.entrada_id).filter(Boolean));
  if (entradaIds.size > 0) push(all.filter((r) => entradaIds.has(r.entrada_id)));

  const opCodes = new Set(
    [
      vasilhame.codigo,
      vasilhame.numero_op,
      ...entries.map((c) => c.transbordo_codigo),
    ]
      .map((c) => (c || "").trim())
      .filter(Boolean)
  );
  const origemIds = new Set();
  for (const t of transbordos || []) {
    const ligado =
      (vasilhame.transbordo_id && t.id === vasilhame.transbordo_id) ||
      opCodes.has((t.codigo_transbordo || "").trim());
    if (!ligado) continue;
    for (const o of t.origens || []) {
      if (o.estoque_id) origemIds.add(o.estoque_id);
      if (o.entrada_id) origemIds.add(o.entrada_id);
    }
  }
  if (origemIds.size > 0) {
    push(all.filter((r) => origemIds.has(r.id) || origemIds.has(r.entrada_id)));
  }

  const entradaCodigos = new Set(
    [vasilhame.codigo, ...entries.map((c) => c.entrada_codigo)]
      .map((c) => (c || "").trim())
      .filter(Boolean)
  );
  push(all.filter((r) => entradaCodigos.has((r.entrada_codigo || "").trim())));

  if (lote) push(all.filter((r) => sameLoteText(r.lote, lote)));

  return result;
}

/**
 * Fabricação/validade do lote do vasilhame (YYYY-MM-DD).
 * Prioriza o que foi editado no vasilhame (composição); senão usa as datas
 * informadas na entrada que originou o lote.
 *
 * @param {object} vasilhame
 * @param {Map<string, object>|null} estoqueById
 * @param {{ transbordos?: object[] }} [options]
 */
export function resolveVasilhameLoteDatas(
  vasilhame,
  estoqueById = null,
  { transbordos = [] } = {}
) {
  const empty = { data_fabricacao: "", data_validade: "" };
  if (!vasilhame) return empty;

  const lote = (vasilhame.lote || getDominantLote(vasilhame.composicao) || "").trim();
  const composicao = Array.isArray(vasilhame.composicao) ? vasilhame.composicao : [];
  const doLote = composicao.filter((c) => sameLoteText(c.lote, lote));
  const entries = doLote.length > 0 ? doLote : composicao;

  const origens =
    estoqueById && estoqueById.size > 0
      ? listEstoqueOrigemDoLote(vasilhame, lote, entries, estoqueById, transbordos)
      : [];

  const pick = (field) => {
    // Só aceita data própria quando preenchida; null/vazio na composição
    // não bloqueia o fallback para a entrada/estoque de origem.
    for (const c of entries) {
      if (!Object.prototype.hasOwnProperty.call(c, field)) continue;
      const value = toDateOnly(c[field]);
      if (value) return value;
    }
    for (const est of origens) {
      const value = toDateOnly(est[field]);
      if (value) return value;
    }
    return "";
  };

  return {
    data_fabricacao: pick("data_fabricacao"),
    data_validade: pick("data_validade"),
  };
}

/**
 * Grava fabricação/validade nas entradas da composição do lote informado.
 * Sem composição, cria uma entrada única para carregar as datas.
 */
export function applyLoteDatasToComposicao(
  composicao = [],
  lote,
  datas = {},
  fallback = {}
) {
  const loteKey = (lote || "").trim();
  const patch = {};
  if ("data_fabricacao" in datas) {
    patch.data_fabricacao = toDateOnly(datas.data_fabricacao) || null;
  }
  if ("data_validade" in datas) {
    patch.data_validade = toDateOnly(datas.data_validade) || null;
  }
  if (Object.keys(patch).length === 0) return composicao || [];

  const base = Array.isArray(composicao) ? composicao : [];
  if (base.length === 0) {
    return [
      {
        lote: loteKey,
        quantidade_l: fallback.quantidade_l || 0,
        quantidade_kg: fallback.quantidade_kg || 0,
        transbordo_codigo: fallback.transbordo_codigo || null,
        data: null,
        ...patch,
      },
    ];
  }

  const hasLote = base.some((c) => (c.lote || "").trim() === loteKey);
  return base.map((c) =>
    !hasLote || (c.lote || "").trim() === loteKey ? { ...c, ...patch } : c
  );
}

/**
 * Tanque fechado na capacidade cadastrada (ex.: 5.000 L).
 * Sem capacidade no cadastro, não infere “cheio” só pelo volume — evita
 * bloquear fracionado com 1.500 L em tanque de 5.000 L.
 */
export function tanqueEstaCheio(volume, capacidade) {
  const vol = roundVolume(volume || 0);
  if (vol <= 0) return false;
  const cap = Number(capacidade);
  if (Number.isFinite(cap) && cap > 0) {
    return vol + 1e-9 >= roundVolume(cap) - TOLERANCIA_TANQUE_CHEIO_L;
  }
  return false;
}

/** O interruptor só vale enquanto o tanque não fechou a capacidade. */
export function fracionadoEfetivo(marcado, volume, capacidade) {
  return !!marcado && !tanqueEstaCheio(volume, capacidade);
}

/**
 * Volume do tanque depois deste lançamento.
 * No complemento, soma o que já está no pátio. Na reedição do mesmo OP,
 * tira da base a fatia que este OP já gravou para não contar duas vezes.
 */
export function volumeAcumuladoDoTanque(
  destinos = [],
  { placa, barril, vasilhames = [], codigoOp = "" } = {}
) {
  const slices = (destinos || []).filter(
    (d) =>
      (d?.tipo_embalagem || "") === "Vasilhame" &&
      sameTanqueIdentity(d.placa, d.barril, placa, barril)
  );
  if (slices.length === 0) return 0;
  const soma = roundVolume(
    slices.reduce(
      (s, d) => s + roundVolume(d.volume_total || d.volume || 0),
      0
    )
  );
  const id = slices.map((d) => d.vasilhame_existente_id).find(Boolean);
  const patio = id
    ? (vasilhames || []).find((v) => String(v.id) === String(id))
    : null;
  let base = roundVolume(patio?.volume || 0);
  const code = String(codigoOp || "").trim();
  if (patio && code) {
    const deste = roundVolume(
      (patio.composicao || [])
        .filter((c) => String(c.transbordo_codigo || "").trim() === code)
        .reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
    );
    if (deste > 0) base = Math.max(0, roundVolume(base - deste));
  }
  return roundVolume(base + soma);
}

/** Lote de maior volume na composição (para coluna da listagem). */
export function getDominantLote(composicao = []) {
  const agg = aggregateComposicaoByLote(composicao).filter((r) =>
    isLoteReal(r.lote)
  );
  if (agg.length === 0) {
    const fallback = aggregateComposicaoByLote(composicao);
    return fallback[0]?.lote || "";
  }
  return agg[0].lote || "";
}

/**
 * Soma um destino (mesmo OP, mesma placa) a um vasilhame já calculado.
 * Usado quando vários destinos do transbordo apontam para o mesmo tanque.
 */
export function applyAdditionalDestino(
  base,
  {
    addVolume = 0,
    comp = [],
    tara,
    fracionado = false,
    codigo = null,
    data = null,
    dens = 0,
  } = {}
) {
  if (!base) return base;
  const addVol = roundVolume(addVolume || 0);
  const baseComp = seedComposicaoFromVasilhame(base);
  const baseVol = Math.max(
    roundVolume(base.volume || 0),
    roundVolume(baseComp.reduce((s, c) => s + (c.quantidade_l || 0), 0))
  );
  const newVol = roundVolume(baseVol + addVol);
  const merged = mergeComposicao(baseComp, comp, {
    transbordo_codigo: codigo,
    data,
  });
  const densV = parseDensidade(base.densidade) || parseDensidade(dens) || 0;
  const addedKg = (comp || []).reduce((s, c) => s + (c.quantidade_kg || 0), 0);
  const composicao =
    densV > 0
      ? alignComposicaoKgToDensidade(merged, densV, newVol)
      : merged;
  const peso =
    densV > 0
      ? roundMass(newVol * densV)
      : roundMass((base.peso_liquido || 0) + addedKg);
  const taraFinal =
    tara != null && tara !== ""
      ? roundMass(tara)
      : roundMass(base.tara || 0);
  return {
    volume: newVol,
    composicao,
    lote: getDominantLote(composicao) || base.lote || "",
    peso_liquido: peso,
    peso_bruto: roundMass(taraFinal + peso),
    tara: taraFinal,
    // O interruptor do destino vale mesmo com vários lotes na composição.
    // Tanque que fechou a capacidade deixa de ser fracionado.
    fracionado: fracionadoEfetivo(
      fracionado,
      newVol,
      capacidadeOperacionalDoTanque({ ...base, volume: newVol }, newVol)
    ),
  };
}

function destinoNaPlaca(destino, placa, barril) {
  if (!destino) return false;
  if (destino.tipo_embalagem && destino.tipo_embalagem !== "Vasilhame") {
    return false;
  }
  const dPlaca = String(destino.placa || "").trim().toUpperCase();
  const p = String(placa || "").trim().toUpperCase();
  if (!p || dPlaca !== p) return false;
  const dBarril = String(destino.barril || "").trim().toUpperCase();
  const b = String(barril || "").trim().toUpperCase();
  if (b && dBarril && b !== dBarril) return false;
  return true;
}

/**
 * Fracionado do tanque no pátio: o último destino desta placa/barril.
 * Sem transbordo correspondente, permanece o flag já gravado no vasilhame.
 * Volume na capacidade cadastrada nunca fica fracionado.
 */
export function resolveFracionadoFromTransbordos(vasilhame, transbordos = []) {
  if (!vasilhame) return false;
  const cap = capacidadeOperacionalDoTanque(
    vasilhame,
    roundVolume(vasilhame.volume || 0)
  );
  const related = (transbordos || []).filter((t) =>
    (t.destinos || []).some((d) =>
      destinoNaPlaca(d, vasilhame.placa, vasilhame.barril)
    )
  );
  if (related.length === 0) {
    return fracionadoEfetivo(vasilhame.fracionado, vasilhame.volume, cap);
  }

  const lastT = [...related].sort(
    (a, b) =>
      new Date(b.data || b.created_at || 0) -
      new Date(a.data || a.created_at || 0)
  )[0];
  const destinos = (lastT?.destinos || []).filter((d) =>
    destinoNaPlaca(d, vasilhame.placa, vasilhame.barril)
  );
  const lastDest = destinos[destinos.length - 1];
  if (!lastDest) {
    return fracionadoEfetivo(vasilhame.fracionado, vasilhame.volume, cap);
  }
  return fracionadoEfetivo(
    lastDest.fracionado === true,
    vasilhame.volume,
    cap
  );
}

/**
 * Origem embalada em kg grava a quantidade no volume do destino.
 * A soma dos destinos fecha com a massa (kg), não com os litros.
 * Volume já convertido (soma = litros da massa) não entra de novo.
 *
 * `volume_retirado` da origem é a fonte da verdade em kg/lb (persistência).
 * Se `massa_total` foi corrompida por dens×volume (ex.: 4.995→5.544),
 * ainda assim os volumes dos destinos permanecem em kg.
 *
 * Idempotência: cópia marcada com `_operacionalEmLitros` nunca reconverte
 * (evita 1.665 kg → 1.500 L → 1.351 L).
 */
function destinosGravadosEmKg(transbordo, dens) {
  if (transbordo?._operacionalEmLitros) return false;

  const densidade = parseDensidade(dens || transbordo?.densidade);
  if (!(densidade > 0)) return false;
  const origens = transbordo?.origens || [];
  if (!origens.some(isOrigemEmbaladoMassa)) return false;

  const destinos = transbordo?.destinos || [];
  const sumQty = roundVolume(
    destinos.reduce(
      (s, d) => s + roundVolume(d.volume_total || d.volume || 0),
      0
    )
  );
  if (!(sumQty > 0)) return false;

  const tol = Math.max(1, destinos.length || 1);

  // Peso ≈ volume ⇒ ambos em kg (estado saudável do OP embalado).
  const pesoBateComVolumeKg = destinos.some((d) => {
    const vol = roundVolume(d.volume_total || d.volume || 0);
    const peso = roundMass(d.peso_liquido || 0);
    return vol > 0 && peso > 0 && Math.abs(peso - vol) <= tol;
  });
  if (pesoBateComVolumeKg) return true;

  // Já em litros: peso ≈ volume × dens e volume ≠ peso (cópia operacional).
  const pareceJaEmLitros = destinos.some((d) => {
    const vol = roundVolume(d.volume_total || d.volume || 0);
    const peso = roundMass(d.peso_liquido || 0);
    if (!(vol > 0) || !(peso > 0)) return false;
    if (Math.abs(peso - vol) <= tol) return false;
    return Math.abs(peso - roundMass(vol * densidade)) <= Math.max(tol, vol * 0.02);
  });

  // volume_retirado persistido em kg/lb (nunca usar massa corrompida aqui).
  const sumOrigVol = roundMass(
    origens.reduce((s, o) => {
      if (!isOrigemEmbaladoMassa(o)) return s;
      return s + roundMass(o.volume_retirado || 0);
    }, 0)
  );
  const sumOrigMassa = roundMass(
    origens.reduce((s, o) => {
      if (!isOrigemEmbaladoMassa(o)) return s;
      return s + roundMass(o.massa_retirada || 0);
    }, 0)
  );
  // Preferir massa_retirada quando volume_retirado já foi convertido para L
  // na cópia operacional (massa fica em kg, volume vira L).
  const sumOrigKg =
    sumOrigMassa > 0 &&
    sumOrigVol > 0 &&
    Math.abs(sumOrigMassa - sumOrigVol) > tol &&
    Math.abs(sumOrigVol - roundVolume(litrosFromMassaKg(sumOrigMassa, densidade))) <=
      tol
      ? sumOrigMassa
      : sumOrigVol > 0
        ? sumOrigVol
        : sumOrigMassa;

  const massaDeclarada = roundMass(transbordo?.massa_total || 0);

  // Massa duplicada por dens (volume_kg × dens): volumes ainda são kg.
  // Tem prioridade sobre "parece litros" porque peso corrompido também é vol×dens.
  if (
    massaDeclarada > 0 &&
    sumOrigKg > 0 &&
    Math.abs(massaDeclarada - roundMass(sumOrigKg * densidade)) <=
      Math.max(tol, sumOrigKg * 0.02) &&
    Math.abs(massaDeclarada - sumOrigKg) > tol &&
    Math.abs(sumQty - sumOrigKg) <= tol
  ) {
    return true;
  }

  if (sumOrigKg > 0 && Math.abs(sumQty - sumOrigKg) <= tol) {
    // Só trata como kg se NÃO parecer já convertido para L.
    if (!pareceJaEmLitros) return true;
  }

  if (massaDeclarada > 0 && Math.abs(sumQty - massaDeclarada) <= tol) {
    if (!pareceJaEmLitros) return true;
  }

  // Já em litros operacionais: fecha com kg÷densidade.
  const litros = roundVolume(
    litrosFromMassaKg(sumOrigKg || massaDeclarada, densidade)
  );
  if (litros > 0 && Math.abs(sumQty - litros) <= tol) return false;
  if (pareceJaEmLitros) return false;

  // Contrato de persistência: embalado massa grava kg no volume_*.
  return sumOrigKg > 0 && !pareceJaEmLitros;
}

/** Copia o transbordo com origens e destinos em litros operacionais. */
function transbordoOperacionalEmLitros(transbordo) {
  if (!transbordo || transbordo._operacionalEmLitros) return transbordo;
  if (!destinosGravadosEmKg(transbordo)) return transbordo;
  const dens = parseDensidade(transbordo.densidade);
  if (!(dens > 0)) return transbordo;

  const destinosRaw = transbordo.destinos || [];
  const kgList = destinosRaw.map((d) =>
    roundMass(d.volume_total || d.volume || 0)
  );
  const totalKg = kgList.reduce((s, kg) => s + kg, 0);
  const totalL = roundVolume(litrosFromMassaKg(totalKg, dens));
  const litrosList = distributeByWeights(totalL, kgList);

  const destinos = destinosRaw.map((d, i) => {
    const kg = kgList[i] || 0;
    const vol = roundVolume(litrosList[i] || 0);
    return {
      ...d,
      volume: vol,
      volume_total: vol,
      // Peso canônico = kg do volume persistido (não propagar dens×kg).
      peso_liquido: kg > 0 ? kg : roundMass(d.peso_liquido || 0),
    };
  });

  const origens = (transbordo.origens || []).map((o) => {
    if (!isOrigemEmbaladoMassa(o)) return o;
    // volume_retirado é kg na persistência; massa pode estar corrompida (×dens).
    const volPersistido = roundMass(o.volume_retirado || 0);
    const massaRaw = roundMass(o.massa_retirada || 0);
    const kg =
      volPersistido > 0 &&
      massaRaw > 0 &&
      dens > 0 &&
      Math.abs(massaRaw - roundMass(volPersistido * dens)) <=
        Math.max(1, volPersistido * 0.02) &&
      Math.abs(massaRaw - volPersistido) > Math.max(1, volPersistido * 0.02)
        ? volPersistido
        : massaRaw > 0
          ? massaRaw
          : volPersistido;
    const lotesRaw = Array.isArray(o.lotes_retirados) ? o.lotes_retirados : null;
    if (lotesRaw && lotesRaw.length > 0) {
      const loteKg = lotesRaw.map((l) => roundMass(l.volume_retirado || 0));
      const loteSum = loteKg.reduce((s, n) => s + n, 0);
      const loteL = distributeByWeights(
        roundVolume(litrosFromMassaKg(loteSum || kg, dens)),
        loteKg
      );
      return {
        ...o,
        massa_retirada: kg,
        volume_retirado: roundVolume(loteL.reduce((s, n) => s + n, 0)),
        lotes_retirados: lotesRaw.map((l, i) => ({
          ...l,
          volume_retirado: roundVolume(loteL[i] || 0),
        })),
      };
    }
    return {
      ...o,
      massa_retirada: kg,
      volume_retirado: roundVolume(litrosFromMassaKg(kg, dens)),
    };
  });

  return {
    ...transbordo,
    origens,
    destinos,
    _operacionalEmLitros: true,
  };
}

/** Fatias FIFO de um transbordo que caíram nesta placa. */
export function composicaoFifoNaPlaca(transbordo, placa, barril) {
  if (!transbordo) return [];
  // Idempotente: se já veio de rebuild em litros, não reconverte (1.500→1.351).
  const op = transbordoOperacionalEmLitros(transbordo);
  const dens = parseDensidade(op.densidade);
  const origensFifo = expandOrigensForFifo(op.origens || [], dens);
  const destinos = op.destinos || [];
  const { destinoCompositions } = calculateFIFOAllocation(
    origensFifo,
    destinos,
    dens
  );
  const entries = [];
  destinos.forEach((d, destinoIndex) => {
    if (!destinoNaPlaca(d, placa, barril)) return;
    const destinoVol = roundVolume(d.volume_total || d.volume || 0);
    const destinoKg = roundMass(d.peso_liquido || 0);
    for (const c of destinoCompositions[destinoIndex] || []) {
      const qL = roundVolume(c.quantidade_l || 0);
      if (qL <= 0) continue;
      const o = origensFifo[c.origem_index];
      const isOrigemTanka = (o?.tipo_origem || "") === "tanka";
      // Origem tanka: entrada_id = isotanque — preservar separadamente em origem_tanka_id
      // e nunca sobrescrever origem_estoque_id/estoque_id com UUID de tanka.
      const estoqueId =
        o?.origem_estoque_id ||
        o?.estoque_id ||
        (isOrigemTanka ? null : o?.entrada_id) ||
        null;
      const tankaId = isOrigemTanka ? o?.tanka_id || o?.entrada_id || null : null;
      const kgFromDestino =
        destinoVol > 0 && destinoKg > 0
          ? roundMass((destinoKg * qL) / destinoVol)
          : 0;
      const loteTrim = String(c.lote || "").trim();
      entries.push({
        lote: loteTrim,
        lote_original: loteTrim || null,
        origem_index: c.origem_index,
        quantidade_l: qL,
        // Densidade cadastrada prevalece: evita kg inteiro residual no destino
        // que faz a soma da composição divergir de volume × densidade.
        quantidade_kg:
          dens > 0
            ? massaKgFromLitrosOperacionais(
                qL,
                dens,
                kgFromDestino || c.quantidade_kg || 0
              )
            : kgFromDestino > 0
              ? kgFromDestino
              : roundMass(c.quantidade_kg || 0),
        origem_estoque_id: estoqueId,
        estoque_id: estoqueId,
        entrada_id: estoqueId,
        ...(tankaId ? { origem_tanka_id: tankaId } : {}),
        transbordo_codigo: transbordo.codigo_transbordo || null,
        data: transbordo.data || null,
        destino_index: destinoIndex,
      });
    }
  });
  return dens > 0
    ? alignComposicaoKgToDensidade(
        entries,
        dens,
        roundVolume(entries.reduce((s, e) => s + (e.quantidade_l || 0), 0))
      )
    : entries;
}

/**
 * Restaura volume e composição quando vários destinos da mesma placa/OP
 * foram gravados como um único lote (o de maior volume).
 * Retorna null quando o registro já está coerente.
 */
export function collapsedPlacaHealPatch(vasilhame, transbordos = []) {
  if (!vasilhame?.placa) return null;
  if ((vasilhame.tipo || "Vasilhame") !== "Vasilhame") return null;
  if ((vasilhame.status || "No Pátio") !== "No Pátio") return null;
  if (vasilhame.data_saida) return null;
  if (composicaoTemLoteManual(vasilhame.composicao)) return null;

  const codigo = String(vasilhame.numero_op || vasilhame.codigo || "").trim();
  const op = (transbordos || []).find((t) => {
    if (vasilhame.transbordo_id && t.id === vasilhame.transbordo_id) return true;
    return codigo && String(t.codigo_transbordo || "").trim() === codigo;
  });
  if (!op) return null;

  const opCode = String(op.codigo_transbordo || "").trim();
  const codes = new Set(
    (vasilhame.composicao || [])
      .map((c) => String(c.transbordo_codigo || "").trim())
      .filter((c) => c && c.toLowerCase() !== "manual")
  );
  if (codes.size > 1) return null;
  if (codes.size === 1 && opCode && !codes.has(opCode)) return null;

  const entries = composicaoFifoNaPlaca(op, vasilhame.placa, vasilhame.barril);
  const fifoLotes = new Set(
    entries.map((e) => (e.lote || "").trim()).filter(isLoteReal)
  );
  if (fifoLotes.size < 2) return null;

  const storedLotes = new Set(
    (Array.isArray(vasilhame.composicao) ? vasilhame.composicao : [])
      .map((c) => (c.lote || "").trim())
      .filter(isLoteReal)
  );
  if (storedLotes.size >= fifoLotes.size) return null;
  if (
    storedLotes.size > 0 &&
    ![...storedLotes].every((l) => fifoLotes.has(l))
  ) {
    return null;
  }

  const fifoVol = roundVolume(entries.reduce((s, e) => s + e.quantidade_l, 0));
  const storedVol = roundVolume(vasilhame.volume || 0);
  if (fifoVol <= storedVol) return null;

  const destinoVols = (op.destinos || [])
    .filter((d) => destinoNaPlaca(d, vasilhame.placa, vasilhame.barril))
    .map((d) => roundVolume(d.volume_total || d.volume || 0));
  const explained =
    storedVol === 0 ||
    destinoVols.some((v) => v === storedVol) ||
    entries.some((e) => e.quantidade_l === storedVol);
  if (!explained) return null;

  const dens =
    parseDensidade(vasilhame.densidade) || parseDensidade(op.densidade);
  const composicaoRaw = entries.map((e) => ({
    ...e,
    quantidade_kg:
      dens > 0
        ? massaKgFromLitrosOperacionais(
            e.quantidade_l,
            dens,
            e.quantidade_kg || 0
          )
        : e.quantidade_kg,
  }));
  const composicao =
    dens > 0
      ? alignComposicaoKgToDensidade(composicaoRaw, dens, fifoVol)
      : composicaoRaw;
  const peso =
    dens > 0
      ? massaKgFromLitrosOperacionais(
          fifoVol,
          dens,
          composicao.reduce((s, c) => s + (c.quantidade_kg || 0), 0)
        )
      : roundMass(composicao.reduce((s, c) => s + (c.quantidade_kg || 0), 0));
  const tara = roundMass(vasilhame.tara || 0);

  return {
    volume: fifoVol,
    composicao,
    lote: getDominantLote(composicao) || vasilhame.lote || "",
    peso_liquido: peso,
    peso_bruto: roundMass(tara + peso),
  };
}

function sameTransbordoDoVasilhame(vasilhame, transbordo) {
  if (!vasilhame || !transbordo) return false;
  if (vasilhame.transbordo_id && vasilhame.transbordo_id === transbordo.id) {
    return true;
  }
  const codigo = String(vasilhame.numero_op || vasilhame.codigo || "").trim();
  return Boolean(
    codigo && codigo === String(transbordo.codigo_transbordo || "").trim()
  );
}

function destinoMatchesVasilhame(destino, vasilhame, transbordo, destIndex) {
  if (!destino || !vasilhame) return false;
  if (destinoNaPlaca(destino, vasilhame.placa, vasilhame.barril)) return true;

  const destinoTemPlaca = Boolean(String(destino.placa || "").trim());
  // Destino sem placa, apontando explicitamente para este tanque.
  if (
    !destinoTemPlaca &&
    destino.vasilhame_existente_id &&
    destino.vasilhame_existente_id === vasilhame.id
  ) {
    return true;
  }
  if (!sameTransbordoDoVasilhame(vasilhame, transbordo)) return false;
  if (destinoTemPlaca) return false;
  if (
    vasilhame.destino_index != null &&
    Number(vasilhame.destino_index) === destIndex
  ) {
    return true;
  }
  return false;
}

/**
 * Destino de origem embalada em kg: a UI grava a quantidade em kg no volume.
 * Converte o transbordo inteiro quando a soma dos destinos fecha com a massa.
 * O fallback só converte um destino isolado quando o peso é o próprio kg.
 */
function destinoToLitrosKg(destino, origens = [], densidade, transbordo = null) {
  const dens = parseDensidade(densidade);
  const qty = roundVolume(destino?.volume_total || destino?.volume || 0);
  const peso = roundMass(destino?.peso_liquido || 0);

  if (transbordo && destinosGravadosEmKg(transbordo, dens) && qty > 0) {
    const op = transbordoOperacionalEmLitros(transbordo);
    const idx = (transbordo.destinos || []).indexOf(destino);
    const converted = idx >= 0 ? op?.destinos?.[idx] : null;
    if (converted) {
      return {
        volume: roundVolume(converted.volume_total || converted.volume || 0),
        massa: roundMass(converted.peso_liquido || qty),
      };
    }
    return {
      volume: roundVolume(litrosFromMassaKg(qty, dens)),
      massa: roundMass(qty),
    };
  }

  const origemLinked = (origens || []).find(
    (o) => o?._uid && o._uid === destino?.origem_uid
  );
  const massaOrigem =
    isOrigemEmbaladoMassa(origemLinked) ||
    (origens || []).some(isOrigemEmbaladoMassa);

  if (massaOrigem && dens > 0 && qty > 0) {
    const origMass = roundMass(
      origemLinked?.massa_retirada || transbordo?.massa_total || 0
    );
    if (peso > 0 && Math.abs(peso - roundMass(qty)) <= 1) {
      return {
        volume: roundVolume(litrosFromMassaKg(qty, dens)),
        massa: peso,
      };
    }
    if (
      origMass > 0 &&
      Math.abs(qty - origMass) <= 1 &&
      Math.abs(peso - roundMass(qty * dens)) <= 2
    ) {
      return {
        volume: roundVolume(litrosFromMassaKg(qty, dens)),
        massa: origMass,
      };
    }
  }

  return {
    volume: qty,
    massa: peso > 0 ? peso : dens > 0 ? roundMass(qty * dens) : 0,
  };
}

function quantidadePlacaUnitaria(placa) {
  const match = String(placa || "").match(/^(\d+)\s*x\s*/i);
  return match ? parseInt(match[1], 10) || 0 : 0;
}

function quantidadeDestinoUnitario(dest) {
  const volume = roundVolume(dest?.volume_total || dest?.volume || 0);
  const volPorEmb = roundVolume(
    dest?.volume_por_embalagem ||
      VOLUME_PADRAO_EMBALAGEM[dest?.tipo_embalagem] ||
      0
  );
  return (
    qtdEmbalagensFromVolume(volume, volPorEmb) ||
    Math.max(0, Math.round(Number(dest?.quantidade_embalagens) || 0))
  );
}

/**
 * Bombona/tambor/IBC consolidados no mesmo OP viram 1 linha (ex.: 10 + 8 = 18).
 * O destino_index da linha aponta só para o primeiro destino; o volume esperado
 * precisa ser a soma do OP, senão o heal reduz 360 L para 200 L.
 * Linhas já separadas (ex.: 10 x e 05 x) continuam no destino correspondente.
 */
function expectedVolumeUnitarioConsolidado(vasilhame, transbordos = []) {
  if (!isDestinoEmbalagemUnitaria(vasilhame?.tipo)) return null;

  const related = findTransbordosForVasilhame(vasilhame, transbordos).filter(
    (t) => sameTransbordoDoVasilhame(vasilhame, t)
  );
  if (related.length !== 1) return null;

  const transbordo = related[0];
  const tipo = String(vasilhame.tipo || "").trim();
  const destinos = (transbordo.destinos || []).filter(
    (d) => String(d?.tipo_embalagem || "").trim() === tipo
  );
  if (destinos.length < 2) return null;

  const dens =
    parseDensidade(vasilhame?.densidade) ||
    parseDensidade(transbordo?.densidade);
  let volume = 0;
  let massa = 0;
  let qtd = 0;
  for (const dest of destinos) {
    const par = destinoToLitrosKg(
      dest,
      transbordo?.origens || [],
      dens || transbordo?.densidade,
      transbordo
    );
    volume += par.volume;
    massa += par.massa;
    qtd += quantidadeDestinoUnitario(dest);
  }
  volume = roundVolume(volume);
  massa = roundMass(massa);
  qtd = Math.max(0, Math.round(qtd));
  if (!(volume > 0) || !(qtd > 0)) return null;

  const placaQtd = quantidadePlacaUnitaria(vasilhame.placa);
  const storedQtd = getQuantidadeEmbalagensFromVasilhame(vasilhame);
  const storedVol = roundVolume(vasilhame.volume || 0);
  const consolidado =
    placaQtd === qtd ||
    storedQtd === qtd ||
    (storedVol > 0 && Math.abs(storedVol - volume) < 0.01);
  if (!consolidado) return null;

  if (!(massa > 0) && dens > 0) {
    massa = massaKgFromLitrosOperacionais(volume, dens);
  } else if (massa > 0 && dens > 0) {
    massa = massaKgFromLitrosOperacionais(volume, dens, massa);
  }
  return { volume, massa, densidade: dens };
}

function destinosDoVasilhame(vasilhame, transbordos = []) {
  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  const hits = [];
  for (const t of related) {
    const destinos = t.destinos || [];
    const matched = destinos
      .map((d, i) => ({ dest: d, transbordo: t, destIndex: i }))
      .filter(({ dest, destIndex }) =>
        destinoMatchesVasilhame(dest, vasilhame, t, destIndex)
      );
    if (matched.length > 0) {
      hits.push(...matched);
      continue;
    }
    if (
      destinos.length === 1 &&
      sameTransbordoDoVasilhame(vasilhame, t) &&
      (!String(destinos[0]?.placa || "").trim() ||
        destinoNaPlaca(destinos[0], vasilhame.placa, vasilhame.barril))
    ) {
      hits.push({ dest: destinos[0], transbordo: t, destIndex: 0 });
    }
  }
  return hits;
}

/**
 * Transbordos ligados a este tanque por id/OP/composição/vasilhame_existente_id.
 * Evita agregar destinos de outros registros que só compartilham a placa
 * (ex.: vários tanques com placa "RETORNO IND.").
 * Lista vazia = sem vínculo explícito (caller pode cair no fallback por placa).
 */
export function scopeTransbordosToVasilhameLinks(vasilhame, transbordos = []) {
  if (!vasilhame) return [];
  const linked = new Map();
  const push = (t) => {
    if (t?.id != null && !linked.has(t.id)) linked.set(t.id, t);
  };

  if (vasilhame.transbordo_id) {
    const byId = (transbordos || []).find(
      (t) => t.id === vasilhame.transbordo_id
    );
    if (byId) push(byId);
  }

  const opCodes = new Set(
    [
      vasilhame.numero_op,
      ...(Array.isArray(vasilhame.composicao)
        ? vasilhame.composicao.map((c) => c?.transbordo_codigo)
        : []),
    ]
      .map((c) => String(c || "").trim())
      .filter((c) => c && c.toLowerCase() !== "manual")
  );

  const vasilhameId = vasilhame.id != null ? String(vasilhame.id) : "";
  for (const t of transbordos || []) {
    const code = String(t.codigo_transbordo || "").trim();
    if (opCodes.has(code)) {
      push(t);
      continue;
    }
    if (
      vasilhameId &&
      (t.destinos || []).some(
        (d) =>
          d?.vasilhame_existente_id != null &&
          String(d.vasilhame_existente_id) === vasilhameId
      )
    ) {
      push(t);
    }
  }

  return [...linked.values()];
}

/** Volume/massa esperados pelos destinos do transbordo. Null se não houver vínculo. */
export function expectedVolumeFromDestinos(vasilhame, transbordos = []) {
  const unitarioConsolidado = expectedVolumeUnitarioConsolidado(
    vasilhame,
    transbordos
  );
  if (unitarioConsolidado) return unitarioConsolidado;

  if ((vasilhame?.tipo || "Vasilhame") === "Vasilhame" && vasilhame?.placa) {
    const scoped = scopeTransbordosToVasilhameLinks(vasilhame, transbordos);
    // Sem vínculo explícito, NÃO agrega por placa: evita órfão sem numero_op
    // herdar 5.000 L do OP de outro registro da mesma placa (duplicata fantasma).
    if (scoped.length > 0) {
      const history = rebuildComposicaoFromTransbordos(vasilhame, scoped, {
        alignToVolume: false,
      }).filter((c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR);
      const volume = roundVolume(
        history.reduce((s, c) => s + (c.quantidade_l || 0), 0)
      );
      if (volume > 0) {
        const dens =
          parseDensidade(vasilhame?.densidade) ||
          parseDensidade(
            scoped.find((t) => parseDensidade(t?.densidade))?.densidade
          );
        const massaFromComp = roundMass(
          history.reduce((s, c) => s + (c.quantidade_kg || 0), 0)
        );
        // Massa canônica dos litros operacionais (917 L → 1.000 kg, não 999,53).
        const massa =
          dens > 0
            ? massaKgFromLitrosOperacionais(volume, dens, massaFromComp)
            : massaFromComp > 0
              ? massaFromComp
              : 0;
        return { volume, massa, densidade: dens };
      }
    }
  }

  // Só destinos do OP explicitamente ligado (id/numero_op/composição/existente_id).
  // Match só por placa faria órfão sem ID herdar o volume de outro registro.
  const hits = destinosDoVasilhame(vasilhame, transbordos).filter(
    ({ dest, transbordo }) =>
      sameTransbordoDoVasilhame(vasilhame, transbordo) ||
      (dest?.vasilhame_existente_id != null &&
        String(dest.vasilhame_existente_id) === String(vasilhame.id))
  );
  if (hits.length === 0) return null;

  const dens =
    parseDensidade(vasilhame?.densidade) ||
    parseDensidade(hits.find((h) => h.transbordo?.densidade)?.transbordo?.densidade);
  let volume = 0;
  let massa = 0;
  for (const { dest, transbordo } of hits) {
    const par = destinoToLitrosKg(
      dest,
      transbordo?.origens || [],
      dens || transbordo?.densidade,
      transbordo
    );
    volume += par.volume;
    massa += par.massa;
  }
  volume = roundVolume(volume);
  massa = roundMass(massa);
  if (!(volume > 0)) return null;
  if (!(massa > 0) && dens > 0) {
    massa = massaKgFromLitrosOperacionais(volume, dens);
  } else if (massa > 0 && dens > 0) {
    massa = massaKgFromLitrosOperacionais(volume, dens, massa);
  }
  return { volume, massa, densidade: dens };
}

/**
 * Soma operacional da composição do próprio registro.
 * Usada quando o rebuild por placa agrega destinos de outros tanques
 * que compartilham a mesma placa (ex.: "RETORNO IND.").
 */
export function volumeMassaFromComposicao(vasilhame, densidade) {
  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];
  const volume = roundVolume(
    composicao.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
  );
  if (!(volume > 0)) return null;
  const dens =
    parseDensidade(densidade) || parseDensidade(vasilhame?.densidade);
  const massaFromComp = roundMass(
    composicao.reduce((s, c) => s + (Number(c.quantidade_kg) || 0), 0)
  );
  const massa =
    dens > 0
      ? massaKgFromLitrosOperacionais(
          volume,
          dens,
          massaFromComp || Number(vasilhame?.peso_liquido) || 0
        )
      : massaFromComp > 0
        ? massaFromComp
        : roundMass(vasilhame?.peso_liquido || 0);
  return { volume, massa, densidade: dens };
}

/**
 * Volume/massa operacionais para exibição e baixa.
 * Destinos do OP corrigem campo corrompido, mas a composição do próprio
 * tanque prevalece quando o rebuild por placa diverge (placa compartilhada).
 */
export function resolveVasilhameOperacionalPar(vasilhame, opts = {}) {
  const fromComp = volumeMassaFromComposicao(vasilhame, opts.densidade);
  const fromDest = expectedVolumeFromDestinos(
    vasilhame,
    opts.transbordos || []
  );
  const dens =
    parseDensidade(opts.densidade) ||
    parseDensidade(fromComp?.densidade) ||
    parseDensidade(fromDest?.densidade) ||
    parseDensidade(vasilhame?.densidade);

  if (fromComp && fromDest) {
    const destVol = roundVolume(fromDest.volume || 0);
    const compVol = roundVolume(fromComp.volume || 0);
    // Off-by-one: mantém destinos (já alinhados à densidade canônica).
    if (Math.abs(destVol - compVol) <= 1.001) {
      return {
        volume: fromDest.volume,
        massa: fromDest.massa,
        densidade: dens,
      };
    }
    // Divergência material: composição do registro é a fonte de verdade
    // na listagem/visualizar (evita somar vários tanques da mesma placa).
    return {
      volume: fromComp.volume,
      massa:
        dens > 0
          ? massaKgFromLitrosOperacionais(
              fromComp.volume,
              dens,
              fromComp.massa || fromDest.massa || 0
            )
          : fromComp.massa,
      densidade: dens,
    };
  }

  if (fromComp) {
    return {
      volume: fromComp.volume,
      massa:
        dens > 0
          ? massaKgFromLitrosOperacionais(
              fromComp.volume,
              dens,
              fromComp.massa || 0
            )
          : fromComp.massa,
      densidade: dens,
    };
  }

  if (fromDest) {
    return {
      volume: fromDest.volume,
      massa: fromDest.massa,
      densidade: dens,
    };
  }
  return {
    volume: roundVolume(vasilhame?.volume || 0),
    massa: roundMass(vasilhame?.peso_liquido || 0),
    densidade: dens,
  };
}

/**
 * Volume/massa para listagem, detalhe e boleta.
 * Preferência: composição do próprio tanque → par operacional (destinos/OP) →
 * campo persistido. Evita imprimir massa (kg) rotulada como litros quando o
 * cadastro ficou corrompido (ex.: volume=6125 com composição=4900 L).
 *
 * @param {object} vasilhame
 * @param {{ transbordos?: array, densidade?: number|string }} [opts]
 * @returns {{ volume: number, massa: number, densidade: number }}
 */
export function resolveVasilhameDisplayMetrics(vasilhame, opts = {}) {
  if (!vasilhame) {
    return { volume: 0, massa: 0, densidade: 0 };
  }

  const densHint = opts.densidade || vasilhame.densidade;
  const operacional = resolveVasilhameOperacionalPar(vasilhame, {
    transbordos: opts.transbordos || [],
    densidade: densHint,
  });
  const dens =
    parseDensidade(densHint) ||
    parseDensidade(operacional.densidade) ||
    parseDensidade(vasilhame.densidade);

  const storedVol = roundVolume(vasilhame.volume || 0);
  let volOp = roundVolume(operacional.volume || 0);
  const composicao = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao
    : [];
  const compSum = roundVolume(
    composicao.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
  );
  const compKg = roundMass(
    composicao.reduce((s, c) => s + (Number(c.quantidade_kg) || 0), 0)
  );

  // Composição do próprio registro vence divergência material do campo/OP.
  if (compSum > 0 && (volOp <= 0 || Math.abs(volOp - compSum) > 0.01)) {
    volOp = compSum;
  } else if (
    storedVol > 0 &&
    volOp > 0 &&
    Math.abs(volOp - storedVol) > 0.01 &&
    Math.abs(volOp - storedVol) <= 1.001 &&
    (compSum <= 0 || Math.abs(compSum - storedVol) <= 0.5)
  ) {
    // Off-by-one residual: mantém o volume declarado no cadastro.
    volOp = storedVol;
  }

  const massaPreferida =
    compKg ||
    roundMass(operacional.massa || 0) ||
    roundMass(vasilhame.peso_liquido || 0);
  const massa =
    dens > 0 && volOp > 0
      ? massaKgFromLitrosOperacionais(volOp, dens, massaPreferida)
      : massaPreferida;

  return {
    volume: volOp,
    massa,
    densidade: dens,
  };
}

/** Edição do lote na tela de vasilhames. O reparo FIFO não pode desfazer esse nome. */
export function composicaoTemLoteManual(composicao) {
  return (composicao || []).some((entry) => entry?.lote_manual);
}

/**
 * Lote da listagem e da etiqueta.
 * Lote editado no cadastro prevalece sobre o lote dominante da composição.
 */
export function loteExibidoDoVasilhame(vasilhame) {
  if (!vasilhame) return "";
  const header = String(vasilhame.lote || "").trim();
  if (composicaoTemLoteManual(vasilhame.composicao) && header) return header;
  return getDominantLote(vasilhame.composicao) || header || "";
}

/**
 * Restaura volume, peso e composição FIFO a partir dos destinos reais da placa.
 * Idempotente: só grava quando o cadastro diverge dos envases.
 *
 * Cobre o caso de tanque completado por vários OPs (ex.: T087 + T100)
 * cujo volume foi duplicado (10.000 L em tanque de 5.000 L).
 */
export function repairVolumeFromDestinosPatch(vasilhame, transbordos = []) {
  if (!vasilhame?.id) return null;
  if ((vasilhame.tipo || "Vasilhame") !== "Vasilhame") return null;
  if ((vasilhame.status || "No Pátio") !== "No Pátio" || vasilhame.data_saida) {
    return null;
  }
  // Lote alterado no cadastro é a fonte da tela e da etiqueta.
  if (composicaoTemLoteManual(vasilhame.composicao)) return null;

  const scoped = scopeTransbordosToVasilhameLinks(vasilhame, transbordos);
  // Sem vínculo (id/OP/composição), não reescreve volume a partir da placa —
  // isso criava linhas duplicadas com 5.000 L e ID "-".
  if (scoped.length === 0) return null;
  const listForRebuild = scoped;
  const history = rebuildComposicaoFromTransbordos(vasilhame, listForRebuild, {
    alignToVolume: false,
  }).filter((c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR);
  const historySum = roundVolume(
    history.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );
  if (historySum <= 0) return null;

  const pre = preTransbordoEntries(vasilhame, listForRebuild).filter(
    (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
  );
  const preSum = roundVolume(
    pre.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );
  const keepManual =
    vasilhame.origem === "manual" && preSum > 0;
  const composicao = keepManual ? [...pre, ...history] : history;
  const volume = roundVolume(
    composicao.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );
  if (volume <= 0) return null;

  if (
    vasilhame.origem === "manual" &&
    preSum <= 0 &&
    roundVolume(vasilhame.volume || 0) > volume + 0.01
  ) {
    return null;
  }

  const storedVol = roundVolume(vasilhame.volume || 0);
  const expected = expectedVolumeFromDestinos(vasilhame, transbordos);
  const storedKg = roundMass(vasilhame.peso_liquido || 0);
  const densHint =
    parseDensidade(vasilhame.densidade) ||
    parseDensidade(expected?.densidade);
  // Volume gravado como kg (1245 no lugar de 1500 L) precisa subir.
  // Dupla conversão (1.500 L → 1.351 = 1500/dens) também precisa restaurar.
  // Baixa real de origem continua sem devolver o volume do destino.
  const volumeEraKg =
    (expected?.massa > 0 && Math.abs(storedVol - expected.massa) <= 1) ||
    (storedKg > 0 &&
      Math.abs(storedVol - storedKg) <= 1 &&
      volume > storedVol + 0.01);
  const volumeDuplaConversao =
    densHint > 0 &&
    volume > 0 &&
    storedVol > 0 &&
    storedVol + 0.01 < volume &&
    Math.abs(roundMass(storedVol * densHint) - volume) <=
      Math.max(1, volume * 0.02);
  if (!volumeEraKg && !volumeDuplaConversao && storedVol + 0.01 < volume) {
    return null;
  }

  const storedComp = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao.filter(
        (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
      )
    : [];
  const dens =
    parseDensidade(vasilhame.densidade) ||
    parseDensidade(expected?.densidade);
  const composicaoAligned =
    dens > 0
      ? alignComposicaoKgToDensidade(composicao, dens, volume)
      : composicao;
  const pesoFromComp = roundMass(
    composicaoAligned.reduce((s, c) => s + (c.quantidade_kg || 0), 0)
  );
  const peso =
    dens > 0
      ? massaKgFromLitrosOperacionais(volume, dens, pesoFromComp)
      : expected?.massa > 0
        ? expected.massa
        : pesoFromComp > 0
          ? pesoFromComp
          : 0;
  const lote = getDominantLote(composicaoAligned) || vasilhame.lote || "";
  const next = {
    ...vasilhame,
    volume,
    composicao: composicaoAligned,
    lote,
    peso_liquido: peso,
  };
  const fracionado = resolveFracionadoFromTransbordos(next, transbordos);
  const sameVolume = Math.abs(storedVol - volume) < 0.01;
  const sameComp =
    composicaoSignature(storedComp) === composicaoSignature(composicaoAligned);
  const sameKg = Math.abs(storedKg - peso) < 1e-9;
  const sameFracionado = Boolean(fracionado) === Boolean(vasilhame.fracionado);
  const sameLote = lote === (vasilhame.lote || "");
  const tara = roundMass(vasilhame.tara || 0);
  const cap = capacidadeOperacionalDoTanque(next, volume);
  const sameCap =
    cap > 0
      ? Math.abs(Number(vasilhame.capacidade || 0) - cap) < 0.01
      : true;
  if (
    sameVolume &&
    sameComp &&
    sameKg &&
    sameFracionado &&
    sameLote &&
    sameCap
  ) {
    return null;
  }

  return {
    volume,
    composicao: composicaoAligned,
    lote,
    peso_liquido: peso,
    peso_bruto: roundMass(tara + peso),
    fracionado,
    ...(cap > 0 && Math.abs(Number(vasilhame.capacidade || 0) - cap) >= 0.01
      ? { capacidade: cap }
      : {}),
  };
}

/**
 * Restaura volume/peso do tanque a partir dos destinos do transbordo.
 * Idempotente: só grava quando o cadastro diverge do OP.
 */
export function repairEmbaladoKgStoredAsLitersPatch(vasilhame, transbordos = []) {
  const fromDestinos = repairVolumeFromDestinosPatch(vasilhame, transbordos);
  if (fromDestinos) return fromDestinos;
  if (composicaoTemLoteManual(vasilhame.composicao)) return null;

  if (!vasilhame?.id) return null;
  if ((vasilhame.status || "No Pátio") !== "No Pátio" || vasilhame.data_saida) {
    return null;
  }

  const expected = expectedVolumeFromDestinos(vasilhame, transbordos);
  if (!expected) return null;

  const storedVol = roundVolume(vasilhame.volume || 0);
  const storedKg = roundMass(vasilhame.peso_liquido || 0);
  if (
    Math.abs(storedVol - expected.volume) < 0.01 &&
    (storedKg <= 0 || Math.abs(storedKg - expected.massa) < 1)
  ) {
    return null;
  }

  const dens = expected.densidade || parseDensidade(vasilhame.densidade);
  const composicao = rescaleComposicaoToVolume(
    Array.isArray(vasilhame.composicao) ? vasilhame.composicao : [],
    expected.volume,
    dens
  );
  const tara = roundMass(vasilhame.tara || 0);
  return {
    volume: expected.volume,
    peso_liquido: expected.massa,
    peso_bruto: roundMass(tara + expected.massa),
    ...(composicao.length > 0 ? { composicao } : {}),
  };
}

/** Mescla composição existente com novas entradas (mantém histórico). */
export function mergeComposicao(existing = [], incoming = [], meta = {}) {
  const base = Array.isArray(existing) ? [...existing] : [];
  const extras = (incoming || []).map((c) => ({
    lote: c.lote || "",
    origem_index: c.origem_index,
    estoque_id: c.estoque_id || null,
    entrada_id: c.entrada_id || c.estoque_id || null,
    quantidade_l: roundVolume(c.quantidade_l || 0),
    quantidade_kg: roundMass(c.quantidade_kg || 0),
    transbordo_codigo: meta.transbordo_codigo || c.transbordo_codigo || null,
    data: meta.data || c.data || null,
  }));
  return [...base, ...extras].filter(
    (c) => (c.quantidade_l || 0) > 0 || (c.quantidade_kg || 0) > 0
  );
}

function transbordoOpCodes(transbordos = []) {
  return new Set(
    (transbordos || [])
      .map((t) => String(t.codigo_transbordo || "").trim())
      .filter(Boolean)
  );
}

function isOpComposicaoEntry(c, opCodes) {
  const code = String(c?.transbordo_codigo || "").trim();
  if (!code) return false;
  if (code.toLowerCase() === "manual") return false;
  return opCodes.has(code);
}

/** Aportes anteriores aos OPs (entrada manual / residual), para não perder no repair. */
export function preTransbordoEntries(vasilhame, transbordos = []) {
  const opCodes = transbordoOpCodes(transbordos);
  return seedComposicaoFromVasilhame(vasilhame).filter(
    (c) => !isOpComposicaoEntry(c, opCodes)
  );
}

/** Remove entradas de composição de um transbordo específico. */
export function removeComposicaoByTransbordo(composicao = [], codigo) {
  if (!codigo) return composicao || [];
  return (composicao || []).filter((c) => c.transbordo_codigo !== codigo);
}

export const VASILHAME_EM_ESTOQUE_MSG = "Vasilhame em estoque";

function normTanqueCodigo(value) {
  return String(value || "").trim().toUpperCase();
}

/** Status operacional de pátio. Expedido (ou com data de saída) não bloqueia novo lançamento. */
export function isVasilhameNoPatio(vasilhame) {
  const status = String(vasilhame?.status || "No Pátio")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (status === "expedido") return false;
  if (vasilhame?.data_saida != null && String(vasilhame.data_saida).trim() !== "") {
    return false;
  }
  return status === "no patio" || status === "";
}

function pertenceAoTransbordo(vasilhame, { excludeTransbordoId, excludeTransbordoCodigo } = {}) {
  const id = String(excludeTransbordoId || "").trim();
  const codigo = String(excludeTransbordoCodigo || "").trim();
  if (id && String(vasilhame?.transbordo_id || "") === id) return true;
  if (codigo && String(vasilhame?.numero_op || "").trim() === codigo) return true;
  if (
    codigo &&
    (vasilhame?.composicao || []).some(
      (c) => String(c?.transbordo_codigo || "").trim() === codigo
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Tanque já em estoque (No Pátio) com a mesma placa e o mesmo barril.
 * Não altera o banco: só informa a tela para impedir o lançamento duplicado.
 * Tanque expedido não entra. O registro em edição e o tanque deste OP também não.
 */
export function findTanqueNoPatioDuplicado(
  vasilhames = [],
  {
    placa,
    barril,
    excludeId,
    excludeTransbordoId,
    excludeTransbordoCodigo,
    ignorarFracionado = false,
  } = {}
) {
  const p = normTanqueCodigo(placa);
  const b = normTanqueCodigo(barril);
  if (!p && !b) return null;

  const skipId = String(excludeId || "").trim();
  return (
    (vasilhames || []).find((v) => {
      if (!v) return false;
      if (skipId && String(v.id) === skipId) return false;
      if (!isVasilhameNoPatio(v)) return false;
      if (ignorarFracionado && v.fracionado === true) return false;
      if (
        pertenceAoTransbordo(v, { excludeTransbordoId, excludeTransbordoCodigo })
      ) {
        return false;
      }
      if (TIPOS_NAO_VASILHAME.has(v.tipo) || isDestinoEmbalagemUnitaria(v.tipo)) {
        return false;
      }
      if (isVasilhameLegadoEmbalado(v.tipo)) return false;
      return normTanqueCodigo(v.placa) === p && normTanqueCodigo(v.barril) === b;
    }) || null
  );
}

/**
 * Destino Vasilhame que criaria outro registro de um tanque que já está no pátio.
 * Complemento de fracionado (mesmo tanque, vasilhame_existente_id) não é duplicata.
 */
export function destinoLancaTanqueDuplicado(destino, vasilhames = [], opts = {}) {
  if ((destino?.tipo_embalagem || "") !== "Vasilhame") return null;
  const found = findTanqueNoPatioDuplicado(vasilhames, {
    placa: destino?.placa,
    barril: destino?.barril,
    ignorarFracionado: true,
    ...opts,
  });
  if (!found) return null;
  if (
    destino?.vasilhame_existente_id &&
    String(destino.vasilhame_existente_id) === String(found.id)
  ) {
    return null;
  }
  return found;
}

/** Mesmo tanque físico: placa, ou barril quando a placa está em branco. */
export function sameTanqueIdentity(aPlaca, aBarril, bPlaca, bBarril) {
  const p1 = String(aPlaca || "").trim().toUpperCase();
  const b1 = String(aBarril || "").trim().toUpperCase();
  const p2 = String(bPlaca || "").trim().toUpperCase();
  const b2 = String(bBarril || "").trim().toUpperCase();
  if (p1 || p2) {
    if (!p1 || !p2 || p1 !== p2) return false;
    if (b1 && b2 && b1 !== b2) return false;
    return true;
  }
  return Boolean(b1) && b1 === b2;
}

/**
 * Localiza vasilhame fracionado No Pátio pela placa ou, se a placa
 * estiver em branco, pelo número do barril.
 */
export function findFracionadoNoPatio(vasilhames = [], { placa, barril, id } = {}) {
  const noPatioAll = (vasilhames || []).filter(
    (v) =>
      (v.status || "No Pátio") === "No Pátio" &&
      !TIPOS_NAO_VASILHAME.has(v.tipo || "Vasilhame")
  );

  if (id) {
    const byId = noPatioAll.find((v) => v.id === id);
    if (byId) return byId;
  }

  const noPatio = noPatioAll.filter((v) => v.fracionado === true);

  const p = String(placa || "").trim();
  const b = String(barril || "").trim();
  if (!p && b) {
    const byBarril = noPatio.filter((v) =>
      sameTanqueIdentity(v.placa, v.barril, "", b)
    );
    if (byBarril.length === 0) return null;
    return [...byBarril].sort((a, c) => (c.volume || 0) - (a.volume || 0))[0];
  }
  if (!p) return null;

  const key = placaKey(placa, barril);
  const exact = noPatio.find((v) => placaKey(v.placa, v.barril) === key);
  if (exact) return exact;

  const byPlaca = noPatio.filter(
    (v) => String(v.placa || "").trim().toUpperCase() === p.toUpperCase()
  );
  if (byPlaca.length === 1) return byPlaca[0];
  if (byPlaca.length > 1) {
    const sameBarril = byPlaca.find(
      (v) =>
        String(v.barril || "").trim().toUpperCase() ===
        String(barril || "").trim().toUpperCase()
    );
    if (sameBarril) return sameBarril;
    return [...byPlaca].sort((a, b) => (b.volume || 0) - (a.volume || 0))[0];
  }
  return null;
}

/**
 * Tanque no pátio que deve receber o complemento (top-up).
 * Inclui tanque incompleto mesmo se a tag fracionado estiver desligada.
 */
export function findTanquePatioParaComplemento(
  vasilhames = [],
  { placa, barril, id } = {}
) {
  const fracionado = findFracionadoNoPatio(vasilhames, { placa, barril, id });
  if (fracionado) return fracionado;

  const noPatio = (vasilhames || []).filter(
    (v) =>
      (v.status || "No Pátio") === "No Pátio" &&
      !v.data_saida &&
      !TIPOS_NAO_VASILHAME.has(v.tipo || "Vasilhame") &&
      !isDestinoEmbalagemUnitaria(v.tipo) &&
      !isVasilhameLegadoEmbalado(v.tipo)
  );

  if (id) {
    const byId = noPatio.find((v) => v.id === id);
    if (
      byId &&
      !tanqueEstaCheio(
        byId.volume,
        capacidadeOperacionalDoTanque(byId, byId.volume)
      )
    ) {
      return byId;
    }
  }

  const same = noPatio.filter((v) =>
    sameTanqueIdentity(v.placa, v.barril, placa, barril)
  );
  const incomplete = same.filter(
    (v) =>
      !tanqueEstaCheio(
        v.volume,
        capacidadeOperacionalDoTanque(v, v.volume)
      )
  );
  if (incomplete.length === 0) return null;
  return [...incomplete].sort((a, b) => (b.volume || 0) - (a.volume || 0))[0];
}

/**
 * Unifica vasilhames duplicados No Pátio (mesma placa+barril).
 */
export async function unifyDuplicateVasilhames(
  vasilhames,
  entitiesApi,
  { beforeDelete = null } = {}
) {
  // Um tanque físico (placa+barril) só pode ter uma linha No Pátio,
  // independente da origem do cadastro (transbordo, envase, recebimento…).
  const isOperacional = (v) => {
    if (!isVasilhameNoPatio(v)) return false;
    if (!(String(v.placa || "").trim() || String(v.barril || "").trim())) {
      return false;
    }
    const tipo = v.tipo || "Vasilhame";
    if (TIPOS_NAO_VASILHAME.has(tipo)) return false;
    // O cabeçalho da validação pode repetir a placa do destino. Unificar
    // essa linha com o tanque do pátio apagava o histórico já validado.
    if (isCabecalhoValidacaoVasilhame(v)) return false;
    // Embalagens unitárias (bombona/tambor/IBC) não unificam por placa sintética
    if (isDestinoEmbalagemUnitaria(tipo) || isVasilhameLegadoEmbalado(tipo)) {
      return false;
    }
    return true;
  };

  const noPatio = (vasilhames || []).filter(isOperacional);

  const groups = new Map();
  for (const v of noPatio) {
    const k = placaKey(v.placa, v.barril);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(v);
  }

  const deletedIds = [];
  const replacements = [];
  const kept = [];
  const failedDeletes = [];

  for (const [, group] of groups) {
    if (group.length === 1) {
      const only = group[0];
      const numeroPatch = healMissingNumeroOpPatch(only);
      if (numeroPatch) {
        const updated = await entitiesApi.vasilhames.update(only.id, numeroPatch);
        kept.push(
          normalizeVasilhameLote(updated || { ...only, ...numeroPatch })
        );
      } else {
        kept.push(normalizeVasilhameLote(only));
      }
      continue;
    }

    const hasCodigo = (v) => Boolean(resolveVasilhameNumeroOp(v));
    const capOf = (v) =>
      capacidadeOperacionalDoTanque(v, roundVolume(v?.volume || 0));
    const isFracIncompleto = (v) =>
      v?.fracionado === true &&
      !tanqueEstaCheio(roundVolume(v?.volume || 0), capOf(v));
    // Prefere fracionado incompleto (estado real do pátio); depois ID; depois mais antigo.
    const sorted = [...group].sort((a, b) => {
      const fa = isFracIncompleto(a) ? 1 : 0;
      const fb = isFracIncompleto(b) ? 1 : 0;
      if (fa !== fb) return fb - fa;
      const ca = hasCodigo(a) ? 1 : 0;
      const cb = hasCodigo(b) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      const da = new Date(a.created_at || a.created_date || 0).getTime();
      const db = new Date(b.created_at || b.created_date || 0).getTime();
      if (da !== db) return da - db;
      return (b.volume || 0) - (a.volume || 0);
    });
    const primary = sorted[0];
    const others = sorted.slice(1);
    const primaryCap = capOf(primary);
    const primaryWasFrac = isFracIncompleto(primary);

    const opKeyOf = (v) =>
      String(v?.transbordo_id || resolveVasilhameNumeroOp(v) || "")
        .trim()
        .toUpperCase();

    // Mesma fatia do OP (mesmo destino, ou composição idêntica) = regravação.
    // Fatias diferentes na mesma placa = lotes reais que precisam ser somados.
    const sliceKeyOf = (v) => {
      if (
        v?.destino_index !== undefined &&
        v?.destino_index !== null &&
        v?.destino_index !== ""
      ) {
        return `idx:${v.destino_index}`;
      }
      const parts = seedComposicaoFromVasilhame(v)
        .map(
          (c) =>
            `${(c.lote || "").trim()}|${roundVolume(c.quantidade_l || 0)}`
        )
        .sort();
      return `comp:${parts.join(";")}`;
    };

    let composicao = seedComposicaoFromVasilhame(primary);
    let volume = roundVolume(primary.volume || 0);
    const seenSlices = new Set();
    const primaryOp = opKeyOf(primary);
    if (primaryOp) seenSlices.add(`${primaryOp}::${sliceKeyOf(primary)}`);
    const codesOf = (v) =>
      new Set(
        seedComposicaoFromVasilhame(v)
          .map((c) => String(c.transbordo_codigo || "").trim())
          .filter((c) => c && c.toLowerCase() !== "manual")
      );
    const seenCodes = codesOf(primary);
    const sameCompSignature = (a, b) => sliceKeyOf(a) === sliceKeyOf(b);

    let completedBySibling = false;

    for (const o of others) {
      const ok = opKeyOf(o);
      const slice = ok ? `${ok}::${sliceKeyOf(o)}` : "";
      const otherCodes = codesOf(o);
      const otherComp = seedComposicaoFromVasilhame(o);
      const otherVol = roundVolume(o.volume || 0);
      const alreadyInPrimary =
        otherCodes.size > 0 && [...otherCodes].every((c) => seenCodes.has(c));
      // Mesma placa + mesma composição/volume (ex.: 2 lotes no mesmo OP) =
      // duplicata, nunca soma 5.000+5.000.
      const duplicateFill =
        !ok ||
        alreadyInPrimary ||
        (ok && seenSlices.has(slice)) ||
        (sameCompSignature(primary, o) &&
          Math.abs(otherVol - volume) <= 0.01) ||
        (otherCodes.size === 0 &&
          Math.abs(otherVol - volume) <= 0.01 &&
          volume > 0);

      // Fracionado (T639) + completar (T649) gravado como 2ª linha: unifica.
      // A linha de completação traz o volume final — não soma 3.124+5.000.
      const isCompletionSibling =
        primaryWasFrac &&
        !duplicateFill &&
        otherVol + 0.01 >= volume &&
        (o.fracionado === false ||
          tanqueEstaCheio(otherVol, capOf(o) || primaryCap));

      if (isCompletionSibling) {
        if (slice) seenSlices.add(slice);
        for (const c of otherCodes) seenCodes.add(c);
        volume = Math.max(volume, otherVol);
        composicao = mergeComposicao(composicao, otherComp);
        completedBySibling = true;
        continue;
      }

      if (duplicateFill) {
        volume = Math.max(volume, otherVol);
        if (otherComp.length > 0) {
          composicao = mergeComposicao(composicao, otherComp);
        }
        for (const c of otherCodes) seenCodes.add(c);
        if (o.fracionado === false || tanqueEstaCheio(otherVol, primaryCap)) {
          completedBySibling = true;
        }
        continue;
      }
      if (slice) seenSlices.add(slice);
      for (const c of otherCodes) seenCodes.add(c);
      volume += otherVol;
      composicao = mergeComposicao(composicao, otherComp);
    }

    volume = roundVolume(volume);
    // Se a composição mesclada estourou o volume final (fracionado + linha cheia),
    // realinha as fatias ao volume canônico do tanque.
    const compSum = roundVolume(
      composicao.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
    );
    if (compSum > volume + 0.01 && volume > 0) {
      composicao = rescaleComposicaoToVolume(
        composicao,
        volume,
        primary.densidade
      );
    }

    const latest = [...group].sort((a, b) => {
      const ta = new Date(a.updated_at || a.created_at || a.created_date || 0).getTime();
      const tb = new Date(b.updated_at || b.created_at || b.created_date || 0).getTime();
      if (ta !== tb) return tb - ta;
      return (b.fracionado === true) - (a.fracionado === true);
    })[0];
    const fracionadoFlag = completedBySibling
      ? false
      : latest?.fracionado === true;
    const fracionado = fracionadoEfetivo(
      fracionadoFlag,
      volume,
      primaryCap || latest?.capacidade
    );
    const dens =
      parseFloat(String(primary.densidade || "0").replace(",", ".")) || 0;
    const peso_liquido =
      dens > 0 ? roundMass(volume * dens) : roundMass(primary.peso_liquido || 0);
    const tara = roundMass(primary.tara || 0);
    const lote = getDominantLote(composicao) || primary.lote || "";
    // Preserva o ID do último estado fracionado (não deixa "-").
    const numeroOp =
      resolveVasilhameNumeroOp(primary) ||
      [...group]
        .map((v) => resolveVasilhameNumeroOp(v))
        .find(Boolean) ||
      null;

    // O banco bloqueia DELETE de vasilhame referenciado em saída ativa
    // (trigger 091): as referências precisam apontar para o primário antes.
    if (typeof beforeDelete === "function") {
      try {
        await beforeDelete(others.map((o) => ({ from: o.id, to: primary.id })));
      } catch (err) {
        console.error("[Vasilhames] Falha ao revincular saídas antes de unificar:", err);
      }
    }

    // Remove as linhas extras antes de gravar o volume final: se um delete
    // falhar, o primário não fica com 5.000 L ao lado de outra linha de 5.000 L.
    const removed = [];
    let deleteFailed = false;
    for (const o of others) {
      try {
        await entitiesApi.vasilhames.delete(o.id);
        removed.push(o.id);
      } catch (err) {
        deleteFailed = true;
        failedDeletes.push({
          id: o.id,
          placa: o.placa || o.barril || "",
          message: String(err?.message || err || ""),
        });
        console.error("[Vasilhames] Falha ao remover linha duplicada:", o.id, err);
      }
    }
    for (const id of removed) {
      deletedIds.push(id);
      replacements.push({ from: id, to: primary.id });
    }
    if (deleteFailed && removed.length === 0) {
      for (const v of group) kept.push(normalizeVasilhameLote(v));
      continue;
    }

    const updated = await entitiesApi.vasilhames.update(primary.id, {
      volume,
      peso_liquido,
      peso_bruto: roundMass(tara + peso_liquido),
      composicao,
      lote,
      fracionado,
      ...(numeroOp ? { numero_op: numeroOp } : {}),
    });

    kept.push(
      normalizeVasilhameLote(
        updated || {
          ...primary,
          volume,
          composicao,
          lote,
          fracionado,
          ...(numeroOp ? { numero_op: numeroOp, codigo: numeroOp } : {}),
        }
      )
    );
  }

  // Mantém a ordem original da lista (a tela ordena por data de criação).
  const keptById = new Map(kept.map((v) => [v.id, v]));
  const deletedSet = new Set(deletedIds);
  const ordered = [];
  for (const v of vasilhames || []) {
    if (deletedSet.has(v.id)) continue;
    ordered.push(keptById.get(v.id) || normalizeVasilhameLote(v));
  }

  return { kept: ordered, deletedIds, replacements, failedDeletes };
}

/** Mesma unificação sem gravar: para pintar a tela já com uma linha por tanque. */
export async function previewUnifiedVasilhames(vasilhames) {
  const dryApi = {
    vasilhames: {
      update: async () => null,
      delete: async () => {},
    },
  };
  return unifyDuplicateVasilhames(vasilhames, dryApi);
}

/**
 * Reescala a composição por lote para o novo volume do tanque, mantendo a
 * proporção entre lotes e a soma exata (sem criar "Aporte anterior" no seed).
 * Sem densidade, os kg acompanham a mesma proporção dos litros.
 */
export function rescaleComposicaoToVolume(composicao = [], volume, densidade = 0) {
  const base = Array.isArray(composicao) ? composicao : [];
  const target = roundVolume(volume || 0);
  if (base.length === 0) return base;

  const dens = parseDensidade(densidade);
  const sum = roundVolume(base.reduce((s, c) => s + (c.quantidade_l || 0), 0));
  const scaled = base.map((c) => {
    const qL =
      sum > 0
        ? roundVolume(((c.quantidade_l || 0) * target) / sum)
        : base.length === 1
          ? target
          : 0;
    return { ...c, quantidade_l: qL };
  });

  const residual = roundVolume(
    target - scaled.reduce((s, c) => s + c.quantidade_l, 0)
  );
  if (residual !== 0) {
    let idx = 0;
    scaled.forEach((c, i) => {
      if (c.quantidade_l > scaled[idx].quantidade_l) idx = i;
    });
    scaled[idx] = {
      ...scaled[idx],
      quantidade_l: Math.max(0, roundVolume(scaled[idx].quantidade_l + residual)),
    };
  }

  const withKg = scaled
    .map((c, i) => {
      const prev = base[i];
      const kg =
        dens > 0
          ? roundMass(c.quantidade_l * dens)
          : sum > 0
            ? roundMass(((prev.quantidade_kg || 0) * c.quantidade_l) / (prev.quantidade_l || 1))
            : roundMass(prev.quantidade_kg || 0);
      return { ...c, quantidade_kg: kg };
    })
    .filter((c) => c.quantidade_l > 0);
  return dens > 0
    ? alignComposicaoKgToDensidade(withKg, dens, target)
    : withKg;
}

/**
 * Aplica a edição lote a lote (nome + volume) sem redistribuir um lote no outro.
 * Entradas do mesmo lote são reescaladas entre si para somar o volume informado.
 * Lotes ausentes da edição (ex.: aporte sintético) permanecem como estão.
 */
export function applyEditedLotesToComposicao(composicao = [], edits = [], densidade = 0) {
  const base = (Array.isArray(composicao) ? composicao : []).map((c) => ({ ...c }));
  const dens = parseDensidade(densidade);
  const groups = new Map();

  base.forEach((c, index) => {
    const key = (c.lote || "").trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  });

  for (const edit of edits || []) {
    const original = String(edit?.lote_original ?? "").trim();
    const nextLote = String(edit?.lote ?? "").trim();
    const target = roundVolume(Number(edit?.volume) || 0);
    const indices = groups.get(original);

    if (!indices || indices.length === 0) {
      if (target <= 0 && !nextLote) continue;
      base.push({
        lote: nextLote,
        lote_original: original || nextLote || null,
        lote_manual: true,
        ...(original && nextLote && original !== nextLote
          ? {
              lote_historico: [
                {
                  de: original,
                  para: nextLote,
                  alterado_em: new Date().toISOString(),
                },
              ],
            }
          : {}),
        quantidade_l: target,
        quantidade_kg: dens > 0 ? roundMass(target * dens) : 0,
        data: null,
      });
      continue;
    }

    const entries = indices.map((i) => base[i]);
    const sum = roundVolume(entries.reduce((s, c) => s + (c.quantidade_l || 0), 0));
    const scaled = entries.map((c) => {
      const prev = c.quantidade_l || 0;
      return sum > 0
        ? roundVolume((prev * target) / sum)
        : entries.length === 1
          ? target
          : 0;
    });
    const residual = roundVolume(target - scaled.reduce((s, n) => s + n, 0));
    if (residual !== 0 && scaled.length > 0) {
      let idx = 0;
      scaled.forEach((n, i) => {
        if (n > scaled[idx]) idx = i;
      });
      scaled[idx] = Math.max(0, roundVolume(scaled[idx] + residual));
    }

    const editedAt = new Date().toISOString();
    indices.forEach((entryIndex, j) => {
      const prev = base[entryIndex];
      const qL = scaled[j];
      const kg =
        dens > 0
          ? roundMass(qL * dens)
          : sum > 0
            ? roundMass(((prev.quantidade_kg || 0) * qL) / (prev.quantidade_l || 1))
            : roundMass(prev.quantidade_kg || 0);
      const prevOrigLote =
        String(prev.lote_original || prev.lote || original || "").trim() || null;
      const prevOrigEstoqueId =
        prev.origem_estoque_id || prev.estoque_id || prev.entrada_id || null;
      const next = {
        ...prev,
        lote: nextLote,
        lote_original: prevOrigLote,
        ...(prevOrigEstoqueId ? { origem_estoque_id: prevOrigEstoqueId } : {}),
        quantidade_l: qL,
        quantidade_kg: kg,
      };
      if (nextLote !== original) {
        next.lote_manual = true;
        const prevHist = Array.isArray(prev.lote_historico) ? prev.lote_historico : [];
        next.lote_historico = [
          ...prevHist,
          { de: original || prev.lote || null, para: nextLote, alterado_em: editedAt },
        ];
      }
      base[entryIndex] = next;
    });
  }

  const filtered = base.filter((c) => roundVolume(c.quantidade_l || 0) > 0);
  if (!(dens > 0) || filtered.length === 0) return filtered;
  const totalVol = roundVolume(
    filtered.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );
  return alignComposicaoKgToDensidade(filtered, dens, totalVol);
}

export function normalizeVasilhameLote(v) {
  if (!v) return v;
  // Lote gravado na edição não volta para o lote dominante do FIFO.
  if (composicaoTemLoteManual(v.composicao) && String(v.lote || "").trim()) {
    return v;
  }
  const dominant = getDominantLote(v.composicao);
  if (dominant && dominant !== v.lote) {
    return { ...v, lote: dominant };
  }
  if (!v.lote && dominant) {
    return { ...v, lote: dominant };
  }
  return v;
}

/**
 * Corrige composição incompleta (só lote final) usando transbordos quando necessário.
 * Também remove "Aporte anterior" sintético quando há histórico real de transbordo.
 *
 * Nunca altera volume de tanque já coerente / completado — só reduz volume ao
 * remover aporte sintético inflado.
 */
export async function repairVasilhameComposicao(
  vasilhame,
  transbordos,
  entitiesApi
) {
  if (!vasilhame) return vasilhame;
  if (composicaoTemLoteManual(vasilhame.composicao)) {
    return normalizeVasilhameLote(vasilhame);
  }
  const rawHasFake = hasAporteAnterior(vasilhame.composicao);
  const seeded = seedComposicaoFromVasilhame(vasilhame);
  const seededHasFake = hasAporteAnterior(seeded);
  const hasFake = rawHasFake || seededHasFake;
  const compVol = roundVolume(
    seeded.reduce((s, c) => s + (c.quantidade_l || 0), 0)
  );
  const vol = roundVolume(vasilhame.volume || 0);
  const uniqueLotes = new Set(
    seeded.map((c) => (c.lote || "").trim()).filter(isLoteReal)
  );

  const transbordosPlaca = (transbordos || []).filter((t) =>
    (t.destinos || []).some(
      (d) =>
        String(d.placa || "").trim().toUpperCase() ===
        String(vasilhame.placa || "").trim().toUpperCase()
    )
  );

  let composicao = seeded;
  let volume = vol;
  let syncVolume = false;
  let preservedPreOp = false;

  // Histórico só dos OPs não inclui aporte manual. Nunca reduzir volume
  // de tanque manual/completado a apenas a soma dos transbordos.
  if (
    vol > 0 &&
    transbordosPlaca.length > 0 &&
    (vasilhame.origem === "transbordo" ||
      vasilhame.origem === "manual" ||
      vasilhame.fracionado)
  ) {
    const history = rebuildComposicaoFromTransbordos(vasilhame, transbordos, {
      alignToVolume: false,
    }).filter((c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR);
    const historySum = roundVolume(
      history.reduce((s, c) => s + (c.quantidade_l || 0), 0)
    );
    const pre = preTransbordoEntries(vasilhame, transbordos).filter(
      (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
    );
    const preSum = roundVolume(
      pre.reduce((s, c) => s + (c.quantidade_l || 0), 0)
    );
    const isManual = vasilhame.origem === "manual";

    if (historySum > 0 && preSum > 0) {
      composicao = [...pre, ...history];
      preservedPreOp = true;
    } else if (historySum > 0 && historySum < vol && isManual) {
      const residual = vol - historySum;
      const densSeed =
        parseFloat(String(vasilhame.densidade || "0").replace(",", ".")) || 0;
      const historyLotes = new Set(
        history.map((c) => (c.lote || "").trim()).filter(isLoteReal)
      );
      const loteCampo = (vasilhame.lote || "").trim();
      const loteInicial =
        loteCampo && loteCampo !== LOTE_APORTE_ANTERIOR && !historyLotes.has(loteCampo)
          ? loteCampo
          : "";
      composicao = [
        {
          lote: loteInicial,
          quantidade_l: residual,
          quantidade_kg: densSeed > 0 ? roundMass(residual * densSeed) : 0,
          transbordo_codigo: "Manual",
          data: null,
        },
        ...history,
      ];
      preservedPreOp = true;
    } else if (
      historySum > 0 &&
      historySum < vol &&
      !isManual &&
      preSum <= 0
    ) {
      composicao = history.length > 0 ? history : seeded;
      volume = historySum;
      syncVolume = true;
    }
  }

  // Composição já bate com o volume e sem aporte sintético → não mexe
  // (protege tanques completados de rebuild agressivo por múltiplos transbordos)
  const composicaoCoerente =
    !syncVolume &&
    seeded.length > 0 &&
    compVol === vol &&
    !hasFake;

  // Rebuild só para: composição vazia/incompleta, aporte sintético, ou
  // único lote com vários transbordos (histórico faltando).
  // NÃO altera volume salvo ao limpar aporte sintético (e só para baixo).
  const needsRebuild =
    !preservedPreOp &&
    !syncVolume &&
    vol > 0 &&
    !composicaoCoerente &&
    (seeded.length === 0 ||
      compVol < vol ||
      hasFake ||
      (uniqueLotes.size <= 1 && transbordosPlaca.length > 1));

  if (needsRebuild && transbordosPlaca.length > 0) {
    const rebuilt = rebuildComposicaoFromTransbordos(vasilhame, transbordos, {
      // Com aporte fake, não padra entries ao volume inflado
      alignToVolume: !hasFake,
    });
    const rebuiltClean = (rebuilt || []).filter(
      (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
    );
    const rebuiltLotes = new Set(
      rebuiltClean.map((c) => (c.lote || "").trim()).filter(isLoteReal)
    );
    const rebuiltSum = roundVolume(
      rebuiltClean.reduce((s, c) => s + (c.quantidade_l || 0), 0)
    );

    if (
      rebuiltClean.length > 0 &&
      rebuiltLotes.size > 0 &&
      (hasFake ||
        rebuiltClean.length >= seeded.length ||
        rebuiltLotes.size > uniqueLotes.size ||
        rebuiltSum === vol)
    ) {
      composicao = rebuiltClean;
      if (
        rebuiltSum > 0 &&
        rebuiltSum < volume &&
        vasilhame.origem !== "manual" &&
        preTransbordoEntries(vasilhame, transbordos).length === 0
      ) {
        volume = rebuiltSum;
        syncVolume = true;
      }
    }
  }

  // Fallback: remove entradas sintéticas e reduz volume à composição real
  if (hasAporteAnterior(composicao)) {
    const cleaned = composicao.filter(
      (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
    );
    if (cleaned.length > 0) {
      composicao = cleaned;
      const cleanedSum = roundVolume(
        cleaned.reduce((s, c) => s + (c.quantidade_l || 0), 0)
      );
      if (cleanedSum > 0 && cleanedSum < volume) {
        volume = cleanedSum;
        syncVolume = true;
      }
    }
  }

  const lote = getDominantLote(composicao) || vasilhame.lote || "";

  const fracionado = resolveFracionadoFromTransbordos(
    { ...vasilhame, composicao, lote },
    transbordos
  );

  const dens =
    parseFloat(String(vasilhame.densidade || "0").replace(",", ".")) || 0;
  const tara = roundMass(vasilhame.tara || 0);
  const peso_liquido = syncVolume
    ? dens > 0
      ? roundMass(volume * dens)
      : roundMass(
          composicao.reduce((s, c) => s + (c.quantidade_kg || 0), 0)
        )
    : undefined;
  const peso_bruto =
    syncVolume && peso_liquido != null
      ? roundMass(tara + peso_liquido)
      : undefined;

  const changed =
    JSON.stringify(composicao) !== JSON.stringify(vasilhame.composicao || []) ||
    lote !== (vasilhame.lote || "") ||
    Boolean(fracionado) !== Boolean(vasilhame.fracionado) ||
    (syncVolume && volume !== vol);

  if (changed && entitiesApi) {
    const patch = {
      composicao,
      lote,
      fracionado: !!fracionado,
    };
    if (syncVolume) {
      patch.volume = volume;
      if (peso_liquido != null) patch.peso_liquido = peso_liquido;
      if (peso_bruto != null) patch.peso_bruto = peso_bruto;
    }
    const updated = await entitiesApi.vasilhames.update(vasilhame.id, patch);
    return normalizeVasilhameLote(
      updated || {
        ...vasilhame,
        ...patch,
      }
    );
  }

  return normalizeVasilhameLote({
    ...vasilhame,
    composicao,
    lote,
    fracionado: !!fracionado,
    ...(syncVolume
      ? { volume, peso_liquido, peso_bruto }
      : {}),
  });
}

function saidaItemEhTanque(item) {
  const tipo = String(item?.tipo || "");
  return (
    tipo === "convencional" ||
    tipo === "Vasilhame" ||
    tipo === "ind_vasilhame"
  );
}

function saidaItemEhEmbalagemConvencional(item, vasilhame) {
  return item?.tipo === "convencional" &&
    isVasilhameLegadoEmbalado(vasilhame?.tipo || item.tipo_embalagem);
}

function volumeTanqueParaSaida(vasilhame, transbordos = []) {
  if (!vasilhame) return 0;
  const expected = expectedVolumeFromDestinos(vasilhame, transbordos);
  const stored = roundVolume(vasilhame.volume || 0);
  const cap = capacidadeOperacionalDoTanque(
    vasilhame,
    expected?.volume || stored
  );
  const candidates = [expected?.volume, stored].filter((v) => v > 0);
  if (cap > 0) {
    const fitting = candidates.filter(
      (v) => v <= cap + TOLERANCIA_TANQUE_CHEIO_L
    );
    if (fitting.length > 0) return roundVolume(Math.max(...fitting));
    return cap;
  }
  if (expected?.volume > 0) return expected.volume;
  return stored;
}

/**
 * Corrige item de saída cujo volume ficou desalinhado do tanque:
 * - volume duplicado / acima da capacidade (ex.: 10.000 L em tanque de 5.000 L)
 * - solicitação de tanque cheio após ajuste de volume no vasilhame (ex.: 4.999 → 5.000 L)
 *
 * @param {object} [options]
 * @param {number} [options.previousVolume] volume anterior do tanque (edição no vasilhame)
 */
export function alignSaidaItemVolumeToVasilhame(
  item,
  vasilhame,
  transbordos = [],
  options = {}
) {
  if (!saidaItemEhTanque(item) || !vasilhame) return item;
  // Embalagens podem reunir vários destinos do OP num único registro.
  // Um destino não representa o saldo físico agregado nem o pedido do cliente.
  if (saidaItemEhEmbalagemConvencional(item, vasilhame)) return item;
  const tankVol = volumeTanqueParaSaida(vasilhame, transbordos);
  if (!(tankVol > 0)) return item;
  const asked = roundVolume(item.volume_solicitado || 0);
  if (!(asked > 0)) return item;
  const doubled =
    Math.abs(asked - 2 * tankVol) < 1 ||
    (Math.abs(asked - 10000) < 1 && Math.abs(tankVol - 5000) < 1);
  const exceeds = asked > tankVol + 1;
  const disp = roundVolume(item.volume_disponivel || 0);
  const saldoRaw = item.saldo_final;
  const saldo =
    saldoRaw == null || saldoRaw === ""
      ? NaN
      : roundVolume(saldoRaw);
  const isFullTankRequest =
    (Number.isFinite(saldo) && Math.abs(saldo) <= TOLERANCIA_TANQUE_CHEIO_L) ||
    (disp > 0 && Math.abs(asked - disp) <= TOLERANCIA_TANQUE_CHEIO_L);
  const previousVolume = roundVolume(options.previousVolume || 0);
  const matchesPreviousTank =
    previousVolume > 0 && Math.abs(asked - previousVolume) <= 1;
  const staleFullTank =
    Math.abs(asked - tankVol) > 0.001 &&
    (isFullTankRequest || matchesPreviousTank);
  if (!doubled && !exceeds && !staleFullTank) return item;

  const dens = parseDensidade(vasilhame.densidade);
  const massa =
    dens > 0
      ? roundMass(tankVol * dens)
      : roundMass(
          ((Number(item.peso_liquido) || 0) * tankVol) / (asked || tankVol)
        );
  const resetDisponivel =
    doubled ||
    exceeds ||
    staleFullTank ||
    Math.abs(disp - 2 * tankVol) < 1 ||
    Math.abs(disp - 10000) < 1 ||
    disp > tankVol + 1 ||
    (disp > 0 && Math.abs(disp - asked) <= TOLERANCIA_TANQUE_CHEIO_L);
  const nextDisponivel = resetDisponivel
    ? tankVol
    : disp > 0
      ? Math.min(disp, tankVol)
      : tankVol;
  return {
    ...item,
    volume_solicitado: tankVol,
    volume_disponivel: nextDisponivel,
    peso_liquido: massa,
    quantidade_solicitada: massa,
    saldo_final: roundVolume(Math.max(0, nextDisponivel - tankVol)),
  };
}

/**
 * Recalcula peso líquido / quantidade (kg) do item de saída a partir do
 * volume solicitado e da densidade (ou peso) atual do tanque.
 * Corrige snapshot desatualizado após ajuste de volume/densidade no vasilhame.
 */
export function refreshSaidaItemMassaFromVasilhame(
  item,
  vasilhame,
  transbordos = []
) {
  if (!saidaItemEhTanque(item) || !vasilhame) return item;
  const vol = roundVolume(item.volume_solicitado || 0);
  if (!(vol > 0)) return item;

  const dens = parseDensidade(vasilhame.densidade);
  const tankVol = saidaItemEhEmbalagemConvencional(item, vasilhame)
    ? roundVolume(vasilhame.volume || 0)
    : volumeTanqueParaSaida(vasilhame, transbordos);
  const tankKg = roundMass(vasilhame.peso_liquido || 0);
  let massa = 0;
  // Volume alinhado ao tanque: peso líquido atual do vasilhame prevalece
  // (cobre ajuste de volume/densidade após o registro da saída).
  if (tankVol > 0 && tankKg > 0 && Math.abs(vol - tankVol) <= 1) {
    massa = tankKg;
  } else if (dens > 0) {
    massa = roundMass(vol * dens);
  } else if (tankVol > 0 && tankKg > 0) {
    massa = roundMass((tankKg * vol) / tankVol);
  }
  if (!(massa > 0)) return item;

  const curPeso = roundMass(item.peso_liquido || 0);
  const curQtd = roundMass(item.quantidade_solicitada || 0);
  if (Math.abs(curPeso - massa) < 0.001 && Math.abs(curQtd - massa) < 0.001) {
    return item;
  }

  return {
    ...item,
    peso_liquido: massa,
    quantidade_solicitada: massa,
  };
}

/**
 * Recupera massa de item de tanque com volume > 0 e peso zerado
 * (OP gravado sem densidade/peso líquido).
 */
export function alignSaidaItemMassaFromVolume(
  item,
  vasilhame,
  transbordos = [],
  vasilhames = []
) {
  if (!saidaItemEhTanque(item)) return item;
  const vol = roundVolume(item.volume_solicitado || 0);
  if (!(vol > 0)) return item;
  const mass =
    Number(item.peso_liquido) || Number(item.quantidade_solicitada) || 0;
  if (mass > 0) return item;

  const ctxVasilhames =
    vasilhames?.length > 0
      ? vasilhames
      : vasilhame
        ? [vasilhame]
        : [];
  const kg = saidaItemQuantidadeKg(item, {
    vasilhames: ctxVasilhames,
    transbordos,
  });
  if (!(kg > 0)) return item;

  return {
    ...item,
    peso_liquido: kg,
    quantidade_solicitada: kg,
  };
}

/**
 * Alinha volumes de saídas pendentes ao volume real dos tanques.
 * Aceita `containers` (Industrialização) para itens `ind_vasilhame`.
 */
export async function healSaidaVolumesFromVasilhames({
  saidas = [],
  vasilhames = [],
  containers = [],
  transbordos = [],
  entitiesApi,
} = {}) {
  const byId = new Map(
    (vasilhames || []).filter((v) => v?.id).map((v) => [String(v.id), v])
  );
  const byPlaca = new Map();
  for (const v of vasilhames || []) {
    const p = String(v.placa || "").trim().toUpperCase();
    if (!p) continue;
    const prev = byPlaca.get(p);
    if (!prev) {
      byPlaca.set(p, v);
      continue;
    }
    const prevPatio =
      (prev.status || "No Pátio") === "No Pátio" && !prev.data_saida;
    const nextPatio =
      (v.status || "No Pátio") === "No Pátio" && !v.data_saida;
    if (nextPatio && !prevPatio) byPlaca.set(p, v);
  }

  const containerById = new Map();
  for (const c of containers || []) {
    if (!c?.id) continue;
    containerById.set(String(c.id), containerAsVolumeSource(c));
  }

  const updates = [];
  const nextSaidas = [];

  for (const saida of saidas || []) {
    let changed = false;
    const itens = (saida.itens || []).map((item) => {
      const tipo = String(item?.tipo || "");
      const isInd = tipo === "ind_vasilhame" || tipo === "Vasilhame";
      const fromContainer =
        isInd && item?.container_id
          ? containerById.get(String(item.container_id))
          : null;
      const v =
        fromContainer ||
        (item.vasilhame_id ? byId.get(String(item.vasilhame_id)) : null) ||
        byPlaca.get(
          String(item.vasilhame_placa || "").trim().toUpperCase()
        );
      let next = alignSaidaItemVolumeToVasilhame(item, v, transbordos);
      next = refreshSaidaItemMassaFromVasilhame(next, v, transbordos);
      if (next !== item) changed = true;
      const withMass = alignSaidaItemMassaFromVolume(
        next,
        v,
        transbordos,
        vasilhames
      );
      if (withMass !== next) changed = true;
      return withMass;
    });
    if (!changed) {
      nextSaidas.push(saida);
      continue;
    }
    const quantidade_total = calcSaidaQuantidadeTotal(itens, {
      vasilhames,
      transbordos,
      containersById: containerById,
    });
    updates.push({ id: saida.id, itens, quantidade_total });
    nextSaidas.push({ ...saida, itens, quantidade_total });
  }

  if (entitiesApi?.saidas?.bulkUpdate && updates.length > 0) {
    await entitiesApi.saidas.bulkUpdate(updates);
  }

  return { saidas: nextSaidas, updates };
}

export { placaKey };
