/**
 * Replay detalhado das camadas da TANKA 32 (fills com lote das origens).
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

function loadEnv(filePath) {
  const env = {};
  try {
    const raw = readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[key] = value;
    }
  } catch {
    // ignore
  }
  return env;
}

const env = {
  ...loadEnv(resolve(".env")),
  ...loadEnv(resolve(".env.local")),
};
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key =
  env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
const sb = createClient(url, key);

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function matchesTanka32(ref) {
  const s = String(
    ref?.tanka_codigo || ref?.entrada_codigo || ref?.placa || ""
  )
    .trim()
    .toUpperCase();
  return s === "TANKA 32" || (s.includes("TANKA") && s.includes("32"));
}

function addLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const key = (lote || "").trim() || "—";
  map.set(key, roundVolume((map.get(key) || 0) + vol));
}

function subtractFifo(map, volume) {
  let remaining = roundVolume(volume);
  const taken = [];
  for (const [key, qty] of map) {
    if (remaining <= 0) break;
    const available = Math.max(0, roundVolume(qty));
    const take = Math.min(available, remaining);
    if (take > 0) {
      map.set(key, roundVolume(available - take));
      remaining = roundVolume(remaining - take);
      taken.push({ lote: key, take });
    }
  }
  return { remaining, taken };
}

function subtractLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return { remaining: 0, taken: [] };
  const key = (lote || "").trim() || "—";
  const taken = [];
  if (map.has(key)) {
    const available = Math.max(0, roundVolume(map.get(key) || 0));
    const take = Math.min(available, vol);
    map.set(key, roundVolume(available - take));
    if (take > 0) taken.push({ lote: key, take });
    const leftover = roundVolume(vol - take);
    if (leftover > 0) {
      const spill = subtractFifo(map, leftover);
      return {
        remaining: spill.remaining,
        taken: [...taken, ...spill.taken],
        spilled: true,
      };
    }
    return { remaining: 0, taken };
  }
  const spill = subtractFifo(map, vol);
  return { ...spill, spilled: true };
}

const allTb = [];
for (let offset = 0; offset < 8000; offset += 1000) {
  const { data } = await sb
    .from("t_transbordos")
    .select("id,codigo_transbordo,data,created_at,origens,destinos")
    .order("created_at", { ascending: true })
    .range(offset, offset + 999);
  if (!data?.length) break;
  allTb.push(...data);
  if (data.length < 1000) break;
}

const t504 = allTb.find((t) => t.codigo_transbordo === "T504");
const t504ms = new Date(t504.created_at).getTime();

const map = new Map();
const steps = [];

for (const t of allTb) {
  const ms = new Date(t.created_at || 0).getTime();
  if (ms >= t504ms) break;

  // fills
  for (const d of t.destinos || []) {
    if (String(d.tipo_embalagem || "") !== "Tankagem" || !matchesTanka32(d)) {
      continue;
    }
    const volDest = roundVolume(d.volume_total || d.volume || 0);
    const comps = d.composicao || [];
    if (comps.length > 0) {
      for (const c of comps) addLote(map, c.lote, c.quantidade_l);
      steps.push({
        op: t.codigo_transbordo,
        dir: "IN",
        via: "composicao",
        detail: comps.map((c) => ({
          lote: c.lote,
          vol: c.quantidade_l,
        })),
        layers: Object.fromEntries(
          [...map.entries()].filter(([, v]) => v > 0)
        ),
        total: roundVolume([...map.values()].reduce((s, v) => s + v, 0)),
      });
      continue;
    }
    // derive from origens proportionally
    const origens = t.origens || [];
    const totalOrig = roundVolume(
      origens.reduce((s, o) => s + (o.volume_retirado || 0), 0)
    );
    const detail = [];
    if (origens.length === 0 || totalOrig <= 0) {
      addLote(map, d.lote || "", volDest);
      detail.push({ lote: d.lote || "—", vol: volDest });
    } else {
      let remaining = volDest;
      origens.forEach((o, oi) => {
        if (remaining <= 0) return;
        const oVol = roundVolume(o.volume_retirado || 0);
        const share =
          oi === origens.length - 1
            ? remaining
            : Math.min(remaining, roundVolume((oVol / totalOrig) * volDest));
        addLote(map, o.lote, share);
        detail.push({ lote: o.lote || "—", vol: share });
        remaining = roundVolume(remaining - share);
      });
    }
    steps.push({
      op: t.codigo_transbordo,
      dir: "IN",
      via: "origens/lote",
      detail,
      layers: Object.fromEntries([...map.entries()].filter(([, v]) => v > 0)),
      total: roundVolume([...map.values()].reduce((s, v) => s + v, 0)),
    });
  }

  // outs
  for (const o of t.origens || []) {
    if (String(o.tipo_origem || "") !== "tanka" || !matchesTanka32(o)) continue;
    const slices =
      Array.isArray(o.lotes_retirados) && o.lotes_retirados.length
        ? o.lotes_retirados
        : [{ lote: o.lote, volume_retirado: o.volume_retirado }];
    const detail = [];
    for (const s of slices) {
      const r = subtractLote(map, s.lote, s.volume_retirado);
      detail.push({
        declared: s.lote,
        vol: s.volume_retirado,
        taken: r.taken,
        spilled: !!r.spilled,
        leftover: r.remaining,
      });
    }
    // leftover volume_retirado not covered by slices
    const sliced = roundVolume(
      slices.reduce((s, x) => s + Number(x.volume_retirado || 0), 0)
    );
    const volTotal = roundVolume(o.volume_retirado || 0);
    const gap = roundVolume(volTotal - sliced);
    if (gap > 0) {
      const r = subtractFifo(map, gap);
      detail.push({ declared: "(gap)", vol: gap, taken: r.taken, leftover: r.remaining });
    }
    steps.push({
      op: t.codigo_transbordo,
      dir: "OUT",
      detail,
      layers: Object.fromEntries([...map.entries()].filter(([, v]) => v > 0)),
      total: roundVolume([...map.values()].reduce((s, v) => s + v, 0)),
    });
  }
}

// Also find where OF-1504-26 entered any tanka
const of1504fills = [];
for (const t of allTb) {
  for (const d of t.destinos || []) {
    if (String(d.tipo_embalagem || "") !== "Tankagem") continue;
    const comps = d.composicao || [];
    const hit =
      comps.some((c) => (c.lote || "").trim() === "OF-1504-26") ||
      (d.lote || "").trim() === "OF-1504-26" ||
      (t.origens || []).some((o) => (o.lote || "").trim() === "OF-1504-26");
    if (!hit) continue;
    of1504fills.push({
      op: t.codigo_transbordo,
      data: t.data,
      tanka: d.tanka_codigo || d.placa,
      volume: d.volume || d.volume_total,
      dest_lote: d.lote,
      origem_lotes: (t.origens || []).map((o) => ({
        lote: o.lote,
        vol: o.volume_retirado,
        tipo: o.tipo_origem,
      })),
      composicao: comps,
    });
  }
}

const out = {
  layers_before_T504: Object.fromEntries(
    [...map.entries()].filter(([, v]) => v > 0)
  ),
  total: roundVolume([...map.values()].reduce((s, v) => s + v, 0)),
  recent_steps: steps.slice(-15),
  of1504_tankagem_fills: of1504fills,
};

writeFileSync(
  resolve("scripts/diag-tanka32-layers-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out, null, 2));
