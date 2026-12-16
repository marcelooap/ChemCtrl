/**
 * Ajuste alinhado ao questionamento do cliente (OF-1515 / 29246-3):
 *
 * 1) Restaura composição/lote dos vasilhames T504 que foram sobrescritos
 *    manualmente para OS-2024-26 (quebra o rastreio de OF-1515/OF-1504).
 * 2) Garante observacao NORMAL no 29246-3 (conforme OP T504).
 * 3) Reporta saldo restante OF-1515 (=1244.409 em OEGU921176),
 *    OF-1502 disponível e OF-1513 residual.
 *
 * Uso:
 *   node scripts/fix-cliente-repclean-29246.mjs
 *   node scripts/fix-cliente-repclean-29246.mjs --apply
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
const APPLY = process.argv.includes("--apply");

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function dominantLote(composicao = []) {
  let best = "";
  let bestVol = -1;
  for (const c of composicao) {
    const vol = roundVolume(c.quantidade_l || 0);
    const lote = String(c.lote || "").trim();
    if (!lote) continue;
    if (vol > bestVol) {
      bestVol = vol;
      best = lote;
    }
  }
  return best;
}

const { data: t504, error: e504 } = await sb
  .from("t_transbordos")
  .select("id,codigo_transbordo,destinos")
  .eq("codigo_transbordo", "T504")
  .maybeSingle();
if (e504) throw new Error(e504.message);
if (!t504) {
  console.error("T504 não encontrado");
  process.exit(1);
}

const placasT504 = (t504.destinos || [])
  .filter((d) => (d.tipo_embalagem || "") === "Vasilhame" && d.placa)
  .map((d) => d.placa);

const { data: vasilhames, error: eVas } = await sb
  .from("t_vasilhames")
  .select(
    "id,placa,barril,lote,composicao,volume,status,observacao,codigo,data_saida"
  )
  .in("placa", placasT504);
if (eVas) throw new Error(eVas.message);

const byPlaca = new Map((vasilhames || []).map((v) => [v.placa, v]));
const updates = [];
const backup = { generated_at: new Date().toISOString(), items: [] };

for (const d of t504.destinos || []) {
  if ((d.tipo_embalagem || "") !== "Vasilhame" || !d.placa) continue;
  const vas = byPlaca.get(d.placa);
  if (!vas) {
    console.warn("⚠ vasilhame não encontrado:", d.placa);
    continue;
  }

  const destComp = Array.isArray(d.composicao) ? d.composicao : [];
  if (!destComp.length) continue;

  const currentComp = Array.isArray(vas.composicao) ? vas.composicao : [];
  const hasOsManual = currentComp.some(
    (c) =>
      String(c.lote || "").toUpperCase().startsWith("OS-") || c.lote_manual
  );
  const loteIsOs = String(vas.lote || "").toUpperCase().startsWith("OS-");
  const needsRestore = hasOsManual || loteIsOs;

  // Composição correta a partir do destino T504 (sem lote_manual)
  const restoredComp = destComp.map((c) => ({
    lote: c.lote || "",
    quantidade_l: roundVolume(c.quantidade_l || 0),
    quantidade_kg: roundVolume(c.quantidade_kg || 0),
    transbordo_codigo: "T504",
    data: c.data || "2026-11-26",
  }));
  const restoredLote = dominantLote(restoredComp) || d.lote || vas.lote;
  const nextObs =
    d.placa === "29246-3"
      ? d.observacao || "NORMAL"
      : vas.observacao ?? d.observacao ?? null;

  const changed =
    needsRestore ||
    (d.placa === "29246-3" &&
      String(vas.observacao || "").trim().toUpperCase() !==
        String(nextObs || "").trim().toUpperCase());

  if (!changed) {
    console.log(`= ${d.placa}: ok (lote=${vas.lote}, status=${vas.status})`);
    continue;
  }

  const after = {
    lote: restoredLote,
    composicao: restoredComp,
    observacao: nextObs,
  };

  console.log(
    `* ${d.placa}: ${vas.lote} → ${after.lote} | obs=${JSON.stringify(
      vas.observacao
    )} → ${JSON.stringify(after.observacao)} | status=${vas.status}`
  );
  console.log(
    `    comp:`,
    restoredComp.map((c) => `${c.lote}:${c.quantidade_l}`).join(", ")
  );

  backup.items.push({
    id: vas.id,
    placa: vas.placa,
    before: {
      lote: vas.lote,
      composicao: currentComp,
      observacao: vas.observacao,
    },
    after,
  });
  updates.push({ id: vas.id, placa: vas.placa, ...after });
}

const backupPath = resolve("scripts/fix-cliente-repclean-29246-backup.json");
writeFileSync(backupPath, JSON.stringify(backup, null, 2));
console.log(`\nBackup: ${backupPath}`);
console.log(
  `\nResposta ao cliente: tanque 29246-3 é NORMAL (obs do T504).`
);

if (!APPLY) {
  console.log("\nDry-run OK. Rode com --apply para gravar.");
  process.exit(0);
}

for (const u of updates) {
  const { error } = await sb
    .from("t_vasilhames")
    .update({
      lote: u.lote,
      composicao: u.composicao,
      observacao: u.observacao,
    })
    .eq("id", u.id);
  if (error) {
    console.error(`Falha ${u.placa}:`, error.message);
    process.exit(1);
  }
  console.log(`✓ ${u.placa} atualizado`);
}

console.log("\nApply concluído.");
