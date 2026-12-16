/**
 * Verifica se item 249 (OF-1442-26) ainda aparece no T504 e
 * soma volumes de saída tanka atribuídos a esse lote.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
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
  } catch {}
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
const sb = createClient(url, key);

const LOTE = "OF-1442-26";

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

const { data: t504 } = await sb
  .from("t_transbordos")
  .select("id,codigo_transbordo,origens,destinos")
  .eq("codigo_transbordo", "T504")
  .maybeSingle();

const origem = (t504?.origens || [])[0];
const has1442Origem = (origem?.lotes_retirados || []).some(
  (l) => (l.lote || "").trim() === LOTE
);
const destHits = [];
for (const d of t504?.destinos || []) {
  for (const c of d.composicao || []) {
    if ((c.lote || "").trim() === LOTE) {
      destHits.push({ placa: d.placa, vol: c.quantidade_l });
    }
  }
}

console.log("T504 lotes_retirados:", origem?.lotes_retirados);
console.log("T504 ainda referencia OF-1442 em origem?", has1442Origem);
console.log("T504 destinos com OF-1442:", destHits);

// Sum tanka outs labeled with OF-1442 across all OPs (for historico estimate)
const allTb = [];
for (let offset = 0; offset < 8000; offset += 1000) {
  const { data } = await sb
    .from("t_transbordos")
    .select("codigo_transbordo,origens,destinos,created_at")
    .order("created_at", { ascending: true })
    .range(offset, offset + 999);
  if (!data?.length) break;
  allTb.push(...data);
  if (data.length < 1000) break;
}

let attributedOut = 0;
const outs = [];
for (const t of allTb) {
  for (const o of t.origens || []) {
    if ((o.tipo_origem || "") !== "tanka") continue;
    const slices =
      Array.isArray(o.lotes_retirados) && o.lotes_retirados.length
        ? o.lotes_retirados
        : [{ lote: o.lote, volume_retirado: o.volume_retirado }];
    for (const s of slices) {
      if ((s.lote || "").trim() !== LOTE) continue;
      const vol = roundVolume(s.volume_retirado);
      attributedOut = roundVolume(attributedOut + vol);
      outs.push({
        op: t.codigo_transbordo,
        tanka: o.tanka_codigo || o.entrada_codigo,
        vol,
      });
    }
  }
}

// Also check destinos tankagem fills for this lote (entrada into tanks)
let filled = 0;
const fills = [];
for (const t of allTb) {
  for (const d of t.destinos || []) {
    if ((d.tipo_embalagem || "") !== "Tankagem") continue;
    const comps = d.composicao || [];
    if (comps.length) {
      for (const c of comps) {
        if ((c.lote || "").trim() !== LOTE) continue;
        filled = roundVolume(filled + Number(c.quantidade_l || 0));
        fills.push({
          op: t.codigo_transbordo,
          tanka: d.tanka_codigo || d.placa,
          vol: c.quantidade_l,
        });
      }
    } else if ((d.lote || "").trim() === LOTE) {
      filled = roundVolume(filled + Number(d.volume || d.volume_total || 0));
      fills.push({
        op: t.codigo_transbordo,
        tanka: d.tanka_codigo || d.placa,
        vol: d.volume || d.volume_total,
      });
    } else {
      // fill from origem lote
      for (const o of t.origens || []) {
        if ((o.lote || "").trim() === LOTE) {
          // proportional — for T120 both destinos from same origem
        }
      }
    }
  }
}

// T120 specifically: origens from entrada OF-1442
for (const t of allTb) {
  if (t.codigo_transbordo !== "T120") continue;
  const hasOrig = (t.origens || []).some((o) => (o.lote || "").trim() === LOTE);
  if (!hasOrig) continue;
  for (const d of t.destinos || []) {
    if ((d.tipo_embalagem || "") !== "Tankagem") continue;
    const already = fills.some(
      (f) => f.op === "T120" && f.tanka === (d.tanka_codigo || d.placa)
    );
    if (already) continue;
    const vol = Number(d.volume || d.volume_total || 0);
    filled = roundVolume(filled + vol);
    fills.push({
      op: "T120",
      tanka: d.tanka_codigo || d.placa,
      vol,
      via: "origem",
    });
  }
}

console.log("\nFills OF-1442 → tankagem:", fills, "total", filled);
console.log("Outs OF-1442 ← tanka:", outs, "total", attributedOut);
console.log(
  "\nDelta outs-fills (deve ~0 se só T121/T122):",
  roundVolume(attributedOut - filled)
);
console.log(
  "Esperado histórico embalagens item 249 ≈ 30000 L (25k T121 + 5k T122)"
);

const { data: vas } = await sb
  .from("t_vasilhames")
  .select("placa,lote,composicao,codigo_op,numero_op,status")
  .or(
    `lote.eq.${LOTE},composicao.cs.[{"lote":"${LOTE}"}]`
  );

console.log(
  "\nVasilhames ainda com OF-1442:",
  (vas || []).map((v) => ({
    placa: v.placa,
    lote: v.lote,
    op: v.codigo_op || v.numero_op,
    status: v.status,
    comp1442: (v.composicao || [])
      .filter((c) => (c.lote || "").trim() === LOTE)
      .map((c) => c.quantidade_l),
  }))
);
