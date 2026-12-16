/**
 * Foco: T120/T122/T504 e saldo FIFO do lote OF-1442-26 na TANKA 32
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
  return s === "TANKA 32" || s.includes("TANKA 32");
}

function addLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const key = (lote || "").trim() || "—";
  map.set(key, roundVolume((map.get(key) || 0) + vol));
}

function subtractLote(map, lote, volume) {
  let remaining = roundVolume(volume);
  const key = (lote || "").trim() || "—";
  if (map.has(key)) {
    const avail = roundVolume(map.get(key) || 0);
    const take = Math.min(avail, remaining);
    map.set(key, roundVolume(avail - take));
    remaining = roundVolume(remaining - take);
  }
  // FIFO spill
  if (remaining > 0) {
    for (const [k, qty] of map) {
      if (remaining <= 0) break;
      const avail = Math.max(0, roundVolume(qty));
      const take = Math.min(avail, remaining);
      map.set(k, roundVolume(avail - take));
      remaining = roundVolume(remaining - take);
    }
  }
  return remaining; // overdraw leftover
}

const { data: ops } = await sb
  .from("t_transbordos")
  .select("id,codigo_transbordo,data,created_at,origens,destinos,densidade,produto_nome")
  .in("codigo_transbordo", ["T120", "T121", "T122", "T504"]);

const byCode = Object.fromEntries(
  (ops || []).map((o) => [o.codigo_transbordo, o])
);

const out = {
  T120: summarize(byCode.T120),
  T121: summarize(byCode.T121),
  T122: summarize(byCode.T122),
  T504: summarize(byCode.T504),
};

function summarize(op) {
  if (!op) return null;
  return {
    id: op.id,
    data: op.data,
    created_at: op.created_at,
    produto_nome: op.produto_nome,
    densidade: op.densidade,
    origens: op.origens,
    destinos: (op.destinos || []).map((d) => ({
      tipo_embalagem: d.tipo_embalagem,
      tanka_codigo: d.tanka_codigo,
      placa: d.placa,
      lote: d.lote,
      volume: d.volume ?? d.volume_total,
      status: d.status,
      composicao: d.composicao,
    })),
  };
}

// Replay FIFO layers on TANKA 32 until just before T504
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

const layers = new Map();
const snapshots = [];
const t504 = byCode.T504;
const t504At = t504 ? new Date(t504.created_at).getTime() : Infinity;

for (const op of allTb) {
  const opAt = new Date(op.created_at || op.data || 0).getTime();
  if (opAt >= t504At) break; // stop before T504

  for (const d of op.destinos || []) {
    if (
      String(d.tipo_embalagem || "").toLowerCase() !== "tankagem" ||
      !matchesTanka32(d)
    ) {
      continue;
    }
    const comp = Array.isArray(d.composicao) ? d.composicao : [];
    if (comp.length) {
      for (const c of comp) addLote(layers, c.lote, c.quantidade_l);
    } else {
      addLote(layers, d.lote, d.volume ?? d.volume_total);
    }
  }
  for (const o of op.origens || []) {
    if (
      String(o.tipo_origem || "").toLowerCase() !== "tanka" ||
      !matchesTanka32(o)
    ) {
      continue;
    }
    const slices = Array.isArray(o.lotes_retirados) && o.lotes_retirados.length
      ? o.lotes_retirados
      : [{ lote: o.lote, volume_retirado: o.volume_retirado }];
    for (const s of slices) {
      const leftover = subtractLote(layers, s.lote, s.volume_retirado);
      if (leftover > 0) {
        snapshots.push({
          note: "overdraw_during_replay",
          op: op.codigo_transbordo,
          lote: s.lote,
          leftover,
        });
      }
    }
  }
}

// clean zeros
const beforeT504 = [...layers.entries()]
  .filter(([, v]) => v > 0)
  .map(([lote, volume]) => ({ lote, volume }));

out.layers_before_T504 = beforeT504;
out.layers_before_T504_total = roundVolume(
  beforeT504.reduce((s, x) => s + x.volume, 0)
);
out.replay_notes = snapshots;

// How much OF-1442-26 remains
out.of1442_before_T504 =
  beforeT504.find((x) => x.lote === "OF-1442-26")?.volume || 0;

// Current T504 slices mentioning OF-1442-26
if (byCode.T504) {
  const o = byCode.T504.origens || [];
  out.T504_origens_tanka32 = o.filter(
    (x) =>
      String(x.tipo_origem || "").toLowerCase() === "tanka" && matchesTanka32(x)
  );
  const attributed = [];
  for (const d of byCode.T504.destinos || []) {
    for (const c of d.composicao || []) {
      if ((c.lote || "").trim() === "OF-1442-26") {
        attributed.push({
          placa: d.placa,
          quantidade_l: c.quantidade_l,
          origem_index: c.origem_index,
        });
      }
    }
  }
  out.T504_destinos_with_1442 = attributed;
  out.T504_total_1442 = roundVolume(
    attributed.reduce((s, x) => s + Number(x.quantidade_l || 0), 0)
  );
}

// Vasilhames with OF-1442-26 in composition from T504
const { data: vas } = await sb
  .from("t_vasilhames")
  .select("id,placa,tipo,status,volume,lote,codigo_op,numero_op,composicao,produto_nome")
  .or("codigo_op.eq.T504,numero_op.eq.T504");

out.vasilhames_T504 = (vas || []).map((v) => ({
  id: v.id,
  placa: v.placa,
  status: v.status,
  volume: v.volume,
  lote: v.lote,
  composicao: v.composicao,
  has1442: (Array.isArray(v.composicao) ? v.composicao : []).some(
    (c) => (c.lote || "").trim() === "OF-1442-26"
  ) || (v.lote || "").trim() === "OF-1442-26",
}));

writeFileSync(
  resolve("scripts/diag-item-249-t504-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify({
  of1442_before_T504: out.of1442_before_T504,
  layers_before_T504: out.layers_before_T504,
  layers_total: out.layers_before_T504_total,
  T504_total_1442: out.T504_total_1442,
  T504_destinos_with_1442: out.T504_destinos_with_1442,
  T504_origens_slices: out.T504_origens_tanka32?.map((o) => ({
    lote: o.lote,
    volume_retirado: o.volume_retirado,
    lotes_retirados: o.lotes_retirados,
  })),
  vasilhames_with_1442: out.vasilhames_T504?.filter((v) => v.has1442).map((v) => ({
    placa: v.placa,
    lote: v.lote,
    volume: v.volume,
    status: v.status,
  })),
}, null, 2));
