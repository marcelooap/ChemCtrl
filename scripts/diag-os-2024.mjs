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

const { data: vasOs } = await sb
  .from("t_vasilhames")
  .select("id,placa,lote,status,volume,composicao,observacao,codigo,data_saida,produto_nome")
  .or("lote.ilike.OS-2024%,composicao.cs.{\"lote\":\"OS-2024-26\"}")
  .ilike("produto_nome", "%REPCLEAN%");

const { data: saidas } = await sb
  .from("t_saidas")
  .select("id,codigo,data,status,itens,cliente_nome,produto_nome")
  .or("codigo.ilike.%2024%,codigo.eq.OS-2024-26")
  .limit(20);

const { data: vasPlacas } = await sb
  .from("t_vasilhames")
  .select("id,placa,lote,status,volume,composicao,observacao,codigo,data_saida")
  .in("placa", [
    "29246-3",
    "29252-7",
    "29272-2",
    "29335-4",
    "29108-6",
    "OEGU921159",
    "OEGU921176",
  ]);

const out = {
  vasOs,
  saidas: (saidas || []).map((s) => ({
    id: s.id,
    codigo: s.codigo,
    data: s.data,
    status: s.status,
    itens: s.itens,
  })),
  placas: vasPlacas,
};

writeFileSync(resolve("scripts/diag-os-2024-out.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify({
  vasOs: (vasOs || []).map((v) => ({
    placa: v.placa,
    lote: v.lote,
    status: v.status,
    vol: v.volume,
    data_saida: v.data_saida,
    op: v.codigo,
  })),
  saidasCount: (saidas || []).length,
  saidas: (saidas || []).slice(0, 5).map((s) => ({ codigo: s.codigo, data: s.data })),
  placas: (vasPlacas || []).map((v) => ({
    placa: v.placa,
    lote: v.lote,
    status: v.status,
    vol: v.volume,
    obs: v.observacao,
    data_saida: v.data_saida,
    comp: (v.composicao || []).map((c) => `${c.lote}:${c.quantidade_l}`),
  })),
}, null, 2));
