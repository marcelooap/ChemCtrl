/**
 * Corrige E752: pesagem granel não foi espelhada na efetivação.
 *
 * Fonte: ind_validacoes #18 (ad7e86f6-7196-4530-9867-d1e129c8b4c7)
 *   ticket 03010 | bruto 51700 | líquido 33100 | margem 33090–33370 (dentro)
 *
 * Uso:
 *   node scripts/fix-e752-pesagem.mjs --dry-run
 *   node scripts/fix-e752-pesagem.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

const DRY_RUN = process.argv.includes("--dry-run");
const ENTRADA = "E752";
const ESTOQUE_ID = 930;
const VALIDACAO_ID = "ad7e86f6-7196-4530-9867-d1e129c8b4c7";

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

const { data: validacao, error: valErr } = await sb
  .from("ind_validacoes")
  .select("id,numero,status,lote,quantidade,entrada_id,entrada_payload")
  .eq("id", VALIDACAO_ID)
  .maybeSingle();

if (valErr) throw new Error(valErr.message);
if (!validacao) throw new Error(`Validação ${VALIDACAO_ID} não encontrada`);

const payload = asObj(validacao.entrada_payload) || {};
const patch = {
  granel_pesagem: true,
  granel_ticket: payload.granel_ticket ?? null,
  granel_peso_bruto: payload.granel_peso_bruto ?? null,
  granel_validacao_bruto: payload.granel_validacao_bruto ?? null,
  granel_peso_liquido: payload.granel_peso_liquido ?? null,
  granel_validacao_liquido: payload.granel_validacao_liquido ?? null,
  granel_erro_admissivel: payload.granel_erro_admissivel ?? null,
  granel_peso_minimo: payload.granel_peso_minimo ?? null,
  granel_peso_maximo: payload.granel_peso_maximo ?? null,
  granel_margem: payload.granel_margem ?? null,
  updated_at: new Date().toISOString(),
};

const { data: before, error: beforeErr } = await sb
  .from("estoque_produtos")
  .select(
    "id,id_entrada,legacy_entrada_id,granel_pesagem,granel_ticket,granel_peso_bruto,granel_peso_liquido,granel_margem,granel_peso_minimo,granel_peso_maximo"
  )
  .eq("id", ESTOQUE_ID)
  .maybeSingle();

if (beforeErr) throw new Error(beforeErr.message);
if (!before || before.id_entrada !== ENTRADA) {
  throw new Error(`Estoque ${ESTOQUE_ID} não corresponde a ${ENTRADA}`);
}

console.log("Validação:", {
  id: validacao.id,
  numero: validacao.numero,
  status: validacao.status,
  lote: validacao.lote,
  quantidade: validacao.quantidade,
});
console.log("Antes:", before);
console.log("Patch:", patch);
console.log(DRY_RUN ? "DRY-RUN — nenhuma alteração" : "Aplicando...");

if (!DRY_RUN) {
  const { data: after, error: updErr } = await sb
    .from("estoque_produtos")
    .update(patch)
    .eq("id", ESTOQUE_ID)
    .eq("id_entrada", ENTRADA)
    .select(
      "id,id_entrada,granel_pesagem,granel_ticket,granel_peso_bruto,granel_peso_liquido,granel_margem,granel_peso_minimo,granel_peso_maximo"
    )
    .maybeSingle();
  if (updErr) throw new Error(updErr.message);
  console.log("Depois:", after);
}

console.log("OK");
