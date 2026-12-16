/**
 * Detalhe das reservas do lote DESCALEX 250604053.
 * Uso: npx vite-node@3.2.4 scripts/diag-reservas-323.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

function loadEnv(filePath) {
  const env = {};
  try {
    for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i < 0) continue;
      let k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      env[k] = v;
    }
  } catch {
    /* ignore */
  }
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
const sb = createClient(url, key);

const { data, error } = await sb
  .from("t_material_reservas")
  .select("*")
  .eq("lote", "250604053")
  .order("created_at");

if (error) {
  console.error(error);
  process.exit(1);
}

for (const r of data || []) {
  console.log({
    id: r.id,
    status: r.status,
    quantidade: r.quantidade,
    created_at: r.created_at,
    updated_at: r.updated_at,
    solicitante: r.solicitante_nome || r.solicitante || r.usuario_nome,
    observacao: r.observacao || r.motivo,
    chave: r.chave,
  });
}
