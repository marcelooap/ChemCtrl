/**
 * Corrige E740: pesagem foi sobrescrita com dados de outra entrada (E731).
 *
 * Fonte da verdade: ind_validacoes #17 (validado em industrialização)
 *   ticket 03004 | bruto 51980 | líquido 34380 | margem 34200–34480
 *
 * Uso:
 *   node scripts/fix-e740-peso-liquido.mjs --dry-run
 *   node scripts/fix-e740-peso-liquido.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

const DRY_RUN = process.argv.includes("--dry-run");
const ENTRADA = "E740";
const ESTOQUE_ID = 900;
const VALIDACAO_ID = "c71ede8b-8122-4750-8a1a-9765db8e0afd";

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

function parsePayload(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error("Configure VITE_CHEMFLOW/VITE_SUPABASE URL+KEY no .env");
  process.exit(1);
}
const sb = createClient(url, key);

const { data: ep, error: epErr } = await sb
  .from("estoque_produtos")
  .select("*")
  .eq("id", ESTOQUE_ID)
  .eq("id_entrada", ENTRADA)
  .maybeSingle();

if (epErr || !ep) {
  console.error("E740 não encontrada:", epErr?.message || "sem row");
  process.exit(1);
}

const { data: val, error: valErr } = await sb
  .from("ind_validacoes")
  .select("*")
  .eq("id", VALIDACAO_ID)
  .maybeSingle();

if (valErr || !val) {
  console.error("Validação #17 não encontrada:", valErr?.message || "sem row");
  process.exit(1);
}

const payload = parsePayload(val.entrada_payload);
if (!payload?.granel_peso_liquido) {
  console.error("entrada_payload sem pesagem");
  process.exit(1);
}

const patch = {
  granel_pesagem: true,
  granel_ticket: payload.granel_ticket ?? null,
  granel_peso_bruto: Number(payload.granel_peso_bruto),
  granel_validacao_bruto: Number(payload.granel_validacao_bruto),
  granel_peso_liquido: Number(payload.granel_peso_liquido),
  granel_validacao_liquido: Number(payload.granel_validacao_liquido),
  granel_erro_admissivel: Number(payload.granel_erro_admissivel),
  granel_peso_minimo: Number(payload.granel_peso_minimo),
  granel_peso_maximo: Number(payload.granel_peso_maximo),
  granel_margem: payload.granel_margem || "dentro",
  updated_at: new Date().toISOString(),
};

const before = {
  granel_ticket: ep.granel_ticket,
  granel_peso_bruto: ep.granel_peso_bruto,
  granel_peso_liquido: ep.granel_peso_liquido,
  granel_validacao_bruto: ep.granel_validacao_bruto,
  granel_validacao_liquido: ep.granel_validacao_liquido,
  granel_erro_admissivel: ep.granel_erro_admissivel,
  granel_peso_minimo: ep.granel_peso_minimo,
  granel_peso_maximo: ep.granel_peso_maximo,
  granel_margem: ep.granel_margem,
};

console.log("Antes:", before);
console.log("Depois:", {
  granel_ticket: patch.granel_ticket,
  granel_peso_bruto: patch.granel_peso_bruto,
  granel_peso_liquido: patch.granel_peso_liquido,
  granel_validacao_bruto: patch.granel_validacao_bruto,
  granel_validacao_liquido: patch.granel_validacao_liquido,
  granel_erro_admissivel: patch.granel_erro_admissivel,
  granel_peso_minimo: patch.granel_peso_minimo,
  granel_peso_maximo: patch.granel_peso_maximo,
  granel_margem: patch.granel_margem,
});

const backupPath = resolve(
  `scripts/fix-e740-peso-liquido-backup-${Date.now()}.json`
);
writeFileSync(
  backupPath,
  JSON.stringify(
    {
      at: new Date().toISOString(),
      dryRun: DRY_RUN,
      estoque_id: ESTOQUE_ID,
      before: ep,
      patch,
      validacao_id: VALIDACAO_ID,
    },
    null,
    2
  )
);
console.log("Backup:", backupPath);

if (DRY_RUN) {
  console.log("Dry-run: nenhuma alteração aplicada.");
  process.exit(0);
}

const { data: updated, error: updErr } = await sb
  .from("estoque_produtos")
  .update(patch)
  .eq("id", ESTOQUE_ID)
  .eq("id_entrada", ENTRADA)
  .select(
    "id,id_entrada,granel_ticket,granel_peso_bruto,granel_peso_liquido,granel_peso_minimo,granel_peso_maximo,granel_margem,saldo_inicial,saldo_final"
  )
  .maybeSingle();

if (updErr) {
  console.error("Falha ao atualizar:", updErr.message || updErr);
  process.exit(1);
}

console.log("Atualizado:", updated);

if (Number(updated?.granel_peso_liquido) !== 34380) {
  console.error("Verificação falhou: peso líquido != 34380");
  process.exit(1);
}

console.log("OK — E740 peso líquido restaurado para 34380 kg (validação #17).");
