/**
 * Diagnóstico E752 — detalhe da validação correta (NF 159373).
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
    // ignore
  }
  return env;
}

function asObj(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? value : null;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
const sb = createClient(url, key);

const VALIDACAO_ID = "ad7e86f6-7196-4530-9867-d1e129c8b4c7";
const { data: v, error } = await sb
  .from("ind_validacoes")
  .select("*")
  .eq("id", VALIDACAO_ID)
  .maybeSingle();

console.log("err", error?.message);
const payload = asObj(v?.entrada_payload);
const tb = asObj(v?.transbordo_payload);
console.log({
  id: v?.id,
  numero: v?.numero,
  status: v?.status,
  lote: v?.lote,
  quantidade: v?.quantidade,
  entrada_id: v?.entrada_id,
  estoque_mp_ids: v?.estoque_mp_ids,
  transbordo_id: v?.transbordo_id,
  pesagem: {
    granel_pesagem: payload?.granel_pesagem,
    granel_ticket: payload?.granel_ticket,
    granel_peso_bruto: payload?.granel_peso_bruto,
    granel_validacao_bruto: payload?.granel_validacao_bruto,
    granel_peso_liquido: payload?.granel_peso_liquido,
    granel_validacao_liquido: payload?.granel_validacao_liquido,
    granel_erro_admissivel: payload?.granel_erro_admissivel,
    granel_peso_minimo: payload?.granel_peso_minimo,
    granel_peso_maximo: payload?.granel_peso_maximo,
    granel_margem: payload?.granel_margem,
  },
  destinos: (tb?.destinos || []).map((d) => ({
    tanka: d.tanka_codigo,
    vol: d.volume || d.volume_total,
    massa: d.peso_liquido,
  })),
});

const { data: ep } = await sb
  .from("estoque_produtos")
  .select("id,legacy_entrada_id,legacy_mp_id_text,id_entrada,grupo_entrada")
  .eq("id_entrada", "E752")
  .maybeSingle();
console.log("estoque E752", ep);
