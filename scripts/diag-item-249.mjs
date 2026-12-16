/**
 * Diagnóstico item estoque 249 / E344 / REPCLEAN / TANKA 32 overdraw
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
if (!url || !key) {
  console.error("Missing Supabase URL/key");
  process.exit(1);
}
const sb = createClient(url, key);

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

const out = {};

const { data: item249, error: e249 } = await sb
  .from("estoque_produtos")
  .select("*")
  .eq("codigo_estoque", 249)
  .maybeSingle();
out.item249_error = e249;
out.item249 = item249
  ? {
      id: item249.id,
      legacy_estoque_id: item249.legacy_estoque_id,
      codigo_estoque: item249.codigo_estoque,
      lote: item249.lote,
      saldo_inicial: item249.saldo_inicial,
      saldo_final: item249.saldo_final,
      produto_codigo: item249.produto_codigo,
      produto_nome: item249.produto_nome,
      entrada_codigo: item249.entrada_codigo,
      legacy_entrada_id: item249.legacy_entrada_id,
      id_entrada: item249.id_entrada,
      densidade: item249.densidade,
      tipo_recebimento: item249.tipo_recebimento,
    }
  : null;

const lote249 = item249?.lote;
console.log("item249", out.item249);

const { data: ops, error: eOps } = await sb
  .from("t_transbordos")
  .select(
    "id,codigo_transbordo,data,created_at,status,origens,destinos,produto_nome"
  )
  .in("codigo_transbordo", ["T120", "T121", "T122", "T504"]);
out.ops_error = eOps;
out.ops = (ops || []).map((op) => ({
  id: op.id,
  codigo: op.codigo_transbordo,
  data: op.data,
  created_at: op.created_at,
  status: op.status,
  produto_nome: op.produto_nome,
  origens: (op.origens || []).map((o) => ({
    tipo_origem: o.tipo_origem,
    tanka_codigo: o.tanka_codigo,
    entrada_codigo: o.entrada_codigo,
    lote: o.lote,
    volume_retirado: o.volume_retirado,
    estoque_id: o.estoque_id,
    lotes_retirados: o.lotes_retirados,
    saldo_disponivel: o.saldo_disponivel,
  })),
  destinos: (op.destinos || []).map((d) => ({
    tipo_embalagem: d.tipo_embalagem,
    tanka_codigo: d.tanka_codigo,
    placa: d.placa,
    lote: d.lote,
    volume: d.volume ?? d.volume_total,
    composicao: d.composicao,
  })),
}));

// All fills/outs for TANKA 32 across ALL transbordos (paginated)
const allTb = [];
for (let offset = 0; offset < 8000; offset += 1000) {
  const { data, error } = await sb
    .from("t_transbordos")
    .select("id,codigo_transbordo,data,created_at,origens,destinos")
    .order("created_at", { ascending: true })
    .range(offset, offset + 999);
  if (error) {
    out.tb_page_error = error;
    break;
  }
  if (!data?.length) break;
  allTb.push(...data);
  if (data.length < 1000) break;
}

function matchesTanka32(ref) {
  const s = String(
    ref?.tanka_codigo || ref?.entrada_codigo || ref?.placa || ""
  )
    .trim()
    .toUpperCase();
  return s === "TANKA 32" || s.includes("TANKA 32");
}

const ledger = [];
for (const op of allTb) {
  for (const d of op.destinos || []) {
    if (
      String(d.tipo_embalagem || "").toLowerCase() === "tankagem" &&
      matchesTanka32(d)
    ) {
      ledger.push({
        op: op.codigo_transbordo,
        data: op.data,
        created_at: op.created_at,
        dir: "IN",
        volume: roundVolume(d.volume ?? d.volume_total),
        lote: d.lote,
        composicao: d.composicao,
      });
    }
  }
  for (const o of op.origens || []) {
    if (
      String(o.tipo_origem || "").toLowerCase() === "tanka" &&
      matchesTanka32(o)
    ) {
      ledger.push({
        op: op.codigo_transbordo,
        data: op.data,
        created_at: op.created_at,
        dir: "OUT",
        volume: roundVolume(o.volume_retirado),
        lote: o.lote,
        lotes_retirados: o.lotes_retirados,
      });
    }
  }
}
out.tanka32_ledger = ledger;

let bal = 0;
const running = [];
for (const row of ledger) {
  bal = roundVolume(bal + (row.dir === "IN" ? row.volume : -row.volume));
  running.push({ ...row, balance_after: bal });
}
out.tanka32_running = running;

if (lote249) {
  const { data: vas } = await sb
    .from("t_vasilhames")
    .select(
      "id,placa,tipo,status,volume,lote,codigo_op,numero_op,composicao,produto_nome,estoque_id,data_saida"
    )
    .ilike("produto_nome", "%REPCLEAN%");

  const related = (vas || []).filter((v) => {
    if ((v.lote || "").trim() === lote249) return true;
    const comp = Array.isArray(v.composicao) ? v.composicao : [];
    return comp.some((c) => (c.lote || "").trim() === lote249);
  });

  out.vasilhames_lote = related.map((v) => {
    const comp = Array.isArray(v.composicao) ? v.composicao : [];
    const volLote = roundVolume(
      comp
        .filter((c) => (c.lote || "").trim() === lote249)
        .reduce((s, c) => s + Number(c.quantidade_l || 0), 0)
    );
    return {
      id: v.id,
      placa: v.placa,
      tipo: v.tipo,
      status: v.status,
      volume: v.volume,
      lote: v.lote,
      codigo_op: v.codigo_op || v.numero_op,
      vol_lote: volLote || ((v.lote || "").trim() === lote249 ? Number(v.volume) : 0),
      composicao: comp,
      data_saida: v.data_saida,
    };
  });

  // Volumes attributed to lote249 in T504 destinos
  const t504 = (ops || []).find((o) => o.codigo_transbordo === "T504");
  if (t504) {
    const slices = [];
    for (const d of t504.destinos || []) {
      const comp = Array.isArray(d.composicao) ? d.composicao : [];
      for (const c of comp) {
        if ((c.lote || "").trim() === lote249) {
          slices.push({
            placa: d.placa,
            destino_lote: d.lote,
            quantidade_l: c.quantidade_l,
            origem_index: c.origem_index,
          });
        }
      }
      if (!comp.length && (d.lote || "").trim() === lote249) {
        slices.push({
          placa: d.placa,
          destino_lote: d.lote,
          quantidade_l: d.volume ?? d.volume_total,
          origem_index: null,
        });
      }
    }
    out.t504_slices_lote249 = slices;
    out.t504_total_lote249 = roundVolume(
      slices.reduce((s, x) => s + Number(x.quantidade_l || 0), 0)
    );
  }
}

writeFileSync(
  resolve("scripts/diag-item-249-out.json"),
  JSON.stringify(out, null, 2)
);
console.log("\nWrote scripts/diag-item-249-out.json");
console.log(
  "TANKA32 final balance",
  out.tanka32_running?.[out.tanka32_running.length - 1]?.balance_after
);
console.log("T504 lote249 total", out.t504_total_lote249);
console.log(
  "vasilhames count",
  out.vasilhames_lote?.length,
  "vol",
  roundVolume(
    (out.vasilhames_lote || []).reduce((s, v) => s + Number(v.vol_lote || 0), 0)
  )
);
