/**
 * Diagnóstico alinhado ao questionamento do cliente:
 * - OF-1515-26: sobrou 1244,409 L ao envasar 29246-3
 * - OF-1502-26: 5000 L disponíveis
 * - OF-1513-26: disponível, sem tanque atribuído
 * - 29246-3: FPAN ou NORMAL?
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
function norm(s) {
  return String(s || "").trim().toUpperCase();
}

const LOTES = ["OF-1515-26", "OF-1502-26", "OF-1513-26", "OF-1504-26"];

const { data: estoques } = await sb
  .from("estoque_produtos")
  .select(
    "codigo_estoque,lote,saldo_inicial,saldo_final,id_entrada,legacy_estoque_id,produto_nome"
  )
  .in("lote", LOTES)
  .eq("origem", "ARMAZENAGEM");

const { data: vas29246 } = await sb
  .from("t_vasilhames")
  .select(
    "id,placa,tipo,status,volume,lote,composicao,observacao,codigo,data_saida,produto_nome"
  )
  .eq("placa", "29246-3");

const { data: vas } = await sb
  .from("t_vasilhames")
  .select(
    "id,placa,tipo,status,volume,lote,composicao,observacao,codigo,data_saida,produto_nome"
  )
  .ilike("produto_nome", "%REPCLEAN%")
  .limit(500);

const patio = (vas || []).filter(
  (v) =>
    (v.tipo || "") !== "Tankagem" &&
    (v.status || "No Pátio") === "No Pátio" &&
    (v.data_saida == null || String(v.data_saida).trim() === "")
);

function volLote(v, lote) {
  const comp = Array.isArray(v.composicao) ? v.composicao : [];
  const fromComp = comp
    .filter((c) => norm(c.lote) === norm(lote))
    .reduce((s, c) => s + Number(c.quantidade_l || 0), 0);
  if (fromComp > 0) return roundVolume(fromComp);
  if (norm(v.lote) === norm(lote)) return roundVolume(v.volume);
  return 0;
}

const patioByLote = {};
for (const lote of LOTES) {
  const rows = patio
    .map((v) => ({
      placa: v.placa,
      vol: volLote(v, lote),
      lote_campo: v.lote,
      status: v.status,
      obs: v.observacao,
      op: v.codigo,
      composicao: v.composicao,
    }))
    .filter((r) => r.vol > 0);
  patioByLote[lote] = {
    total: roundVolume(rows.reduce((s, r) => s + r.vol, 0)),
    count: rows.length,
    rows,
  };
}

// Also any vasilhame (incl expedido) with these lotes
const allByLote = {};
for (const lote of LOTES) {
  const rows = (vas || [])
    .filter((v) => (v.tipo || "") !== "Tankagem")
    .map((v) => ({
      placa: v.placa,
      vol: volLote(v, lote),
      lote_campo: v.lote,
      status: v.status,
      obs: v.observacao,
      op: v.codigo,
      data_saida: v.data_saida,
    }))
    .filter((r) => r.vol > 0);
  allByLote[lote] = {
    total: roundVolume(rows.reduce((s, r) => s + r.vol, 0)),
    rows,
  };
}

const codes = ["T449", "T477", "T498", "T504", "T510", "T518", "T524", "T525"];
const ops = {};
for (const code of codes) {
  const { data } = await sb
    .from("t_transbordos")
    .select("id,codigo_transbordo,origens,destinos,created_at,data")
    .eq("codigo_transbordo", code)
    .maybeSingle();
  ops[code] = data
    ? {
        id: data.id,
        created_at: data.created_at,
        origens: (data.origens || []).map((o) => ({
          tipo: o.tipo_origem,
          tanka: o.tanka_codigo || o.entrada_codigo,
          lote: o.lote,
          vol: o.volume_retirado,
          slices: o.lotes_retirados,
        })),
        destinos: (data.destinos || []).map((d) => ({
          tipo: d.tipo_embalagem,
          placa: d.placa || d.tanka_codigo,
          lote: d.lote,
          vol: d.volume || d.volume_total,
          obs: d.observacao,
          composicao: d.composicao,
        })),
      }
    : null;
}

const d29246 = (ops.T504?.destinos || []).find((d) => d.placa === "29246-3");

const out = {
  cliente_esperado: {
    "OF-1515-26_restante": 1244.409,
    "OF-1502-26_disponivel": 5000,
    "OF-1513-26": "disponivel_sem_tanque",
    "29246-3": "questiona FPAN ou NORMAL",
  },
  estoques,
  placa_29246_3: vas29246,
  T504_destino_29246: d29246,
  patioByLote,
  allByLote,
  T504_slices: ops.T504?.origens,
  T525_slices: ops.T525?.origens,
  T477_slices: ops.T477?.origens,
  T524_slices: ops.T524?.origens,
  T510: ops.T510,
};

writeFileSync(
  resolve("scripts/diag-cliente-of1515-out.json"),
  JSON.stringify(out, null, 2)
);

console.log(
  JSON.stringify(
    {
      estoques,
      placa_29246: (vas29246 || []).map((v) => ({
        status: v.status,
        volume: v.volume,
        lote: v.lote,
        obs: v.observacao,
        composicao: v.composicao,
        data_saida: v.data_saida,
      })),
      T504_29246: d29246,
      patio: Object.fromEntries(
        Object.entries(patioByLote).map(([k, v]) => [
          k,
          { total: v.total, placas: v.rows.map((r) => `${r.placa}:${r.vol}`) },
        ])
      ),
      all_incl_expedido: Object.fromEntries(
        Object.entries(allByLote).map(([k, v]) => [
          k,
          {
            total: v.total,
            placas: v.rows.map(
              (r) => `${r.placa}:${r.vol}[${r.status}]`
            ),
          },
        ])
      ),
      T504_slices: ops.T504?.origens?.[0]?.slices || ops.T504?.origens,
      T525_slices: ops.T525?.origens?.[0]?.slices || ops.T525?.origens,
      T477_slices: ops.T477?.origens?.[0]?.slices || ops.T477?.origens,
      T524_slices: ops.T524?.origens?.[0]?.slices || ops.T524?.origens,
    },
    null,
    2
  )
);
