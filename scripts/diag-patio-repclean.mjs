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
  } catch {}
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
const sb = createClient(url, key);

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

const { data: vas, error: vasErr } = await sb
  .from("t_vasilhames")
  .select(
    "id,placa,tipo,status,volume,lote,composicao,data_saida,produto_nome"
  )
  .ilike("produto_nome", "%REPCLEAN%")
  .limit(500);
if (vasErr) throw new Error(vasErr.message);

const patio = (vas || []).filter(
  (v) =>
    (v.tipo || "") !== "Tankagem" &&
    (v.status || "No Pátio") === "No Pátio" &&
    (v.data_saida == null || String(v.data_saida).trim() === "")
);

const by = {};
for (const v of patio) {
  const comp = Array.isArray(v.composicao) ? v.composicao : [];
  if (comp.length) {
    for (const c of comp) {
      const l = (c.lote || "").trim() || "(vazio)";
      by[l] = by[l] || { vol: 0, n: 0, placas: [] };
      by[l].vol = roundVolume(by[l].vol + Number(c.quantidade_l || 0));
      by[l].n += 1;
      by[l].placas.push(`${v.placa}:${c.quantidade_l}`);
    }
  } else {
    const l = (v.lote || "").trim() || "(vazio)";
    by[l] = by[l] || { vol: 0, n: 0, placas: [] };
    by[l].vol = roundVolume(by[l].vol + Number(v.volume || 0));
    by[l].n += 1;
    by[l].placas.push(`${v.placa}:${v.volume}`);
  }
}

const codes = ["T510", "T524", "T525", "T477", "T486", "T518"];
const ops = {};
for (const code of codes) {
  const { data } = await sb
    .from("t_transbordos")
    .select("id,codigo_transbordo,origens,destinos,created_at,densidade")
    .eq("codigo_transbordo", code)
    .maybeSingle();
  ops[code] = data;
}

const { data: e1513 } = await sb
  .from("estoque_produtos")
  .select("codigo_estoque,lote,saldo_inicial,saldo_final,id_entrada")
  .eq("lote", "OF-1513-26");

const { data: e625 } = await sb
  .from("estoque_produtos")
  .select("codigo_estoque,lote,saldo_inicial,saldo_final,legacy_estoque_id")
  .eq("codigo_estoque", 625)
  .maybeSingle();

const out = {
  patio_count: patio.length,
  patio_total: roundVolume(patio.reduce((s, v) => s + Number(v.volume || 0), 0)),
  by,
  e1513,
  e625,
  T525: {
    id: ops.T525?.id,
    origens: ops.T525?.origens,
    destinos: (ops.T525?.destinos || []).map((d) => ({
      placa: d.placa,
      lote: d.lote,
      vol: d.volume,
      composicao: d.composicao,
    })),
  },
  T510: {
    id: ops.T510?.id,
    origens: (ops.T510?.origens || []).map((o) => ({
      tipo: o.tipo_origem,
      lote: o.lote,
      vol: o.volume_retirado,
    })),
    destinos: (ops.T510?.destinos || []).map((d) => ({
      tipo: d.tipo_embalagem,
      placa: d.placa || d.tanka_codigo,
      lote: d.lote,
      vol: d.volume || d.volume_total,
      composicao: d.composicao,
    })),
  },
  T524: {
    id: ops.T524?.id,
    origens: ops.T524?.origens,
  },
  T477: {
    id: ops.T477?.id,
    origens: ops.T477?.origens,
  },
  T486: {
    origens: (ops.T486?.origens || []).map((o) => ({
      tanka: o.tanka_codigo,
      lote: o.lote,
      vol: o.volume_retirado,
      slices: o.lotes_retirados,
    })),
  },
  T518: {
    origens: (ops.T518?.origens || []).map((o) => ({
      tanka: o.tanka_codigo,
      lote: o.lote,
      vol: o.volume_retirado,
      slices: o.lotes_retirados,
    })),
  },
};

writeFileSync(resolve("scripts/diag-patio-repclean-out.json"), JSON.stringify(out, null, 2));
console.log("patio", out.patio_count, out.patio_total);
console.log("by lote", Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { vol: v.vol, n: v.n }])));
console.log("e1513", e1513);
console.log("T525 slices/lote", ops.T525?.origens?.[0]?.lotes_retirados || ops.T525?.origens?.[0]?.lote);
console.log("T510", out.T510);
console.log("T524 slices", ops.T524?.origens?.[0]?.lotes_retirados);
