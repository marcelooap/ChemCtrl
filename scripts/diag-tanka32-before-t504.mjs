/**
 * Snapshot oficial computeTankaLotesDisponiveis na TANKA 32 antes de T504.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
const sb = createClient(url, key);

const tankaVolumeUrl = pathToFileURL(
  resolve("src/modules/transbordo/lib/tankaVolume.js")
).href;
const { computeTankaLotesDisponiveis, computeTankaSaldo } = await import(
  tankaVolumeUrl
);

const allTb = [];
for (let offset = 0; offset < 8000; offset += 1000) {
  const { data, error } = await sb
    .from("t_transbordos")
    .select(
      "id,codigo_transbordo,data,created_at,origens,destinos,densidade,operadores"
    )
    .order("created_at", { ascending: true })
    .range(offset, offset + 999);
  if (error) throw error;
  if (!data?.length) break;
  allTb.push(...data);
  if (data.length < 1000) break;
}

const t504 = allTb.find((t) => t.codigo_transbordo === "T504");
if (!t504) {
  console.error("T504 not found");
  process.exit(1);
}

const tankaId =
  (t504.origens || []).find((o) => o.tanka_codigo === "TANKA 32")?.tanka_id ||
  "23fec488-0726-4c02-8d8f-dbb2b069c0f6";

const before = allTb.filter((t) => {
  if (t.id === t504.id) return false;
  const ms = new Date(t.created_at || t.data || 0).getTime();
  const t504ms = new Date(t504.created_at || 0).getTime();
  return ms < t504ms;
});

const lotes = computeTankaLotesDisponiveis({
  isotanqueId: tankaId,
  tankaCodigo: "TANKA 32",
  transbordos: before,
  excludeTransbordoId: t504.id,
});

const saldo = computeTankaSaldo({
  isotanqueId: tankaId,
  tankaCodigo: "TANKA 32",
  transbordos: before,
});

// Also snapshot if we IGNORE lotes_retirados (pure declared lote / FIFO only on outs)
function stripLotesRetirados(transbordos) {
  return transbordos.map((t) => ({
    ...t,
    origens: (t.origens || []).map((o) => {
      const { lotes_retirados, ...rest } = o;
      return rest;
    }),
  }));
}

const lotesNoSlices = computeTankaLotesDisponiveis({
  isotanqueId: tankaId,
  tankaCodigo: "TANKA 32",
  transbordos: stripLotesRetirados(before),
  excludeTransbordoId: t504.id,
});

// Restore original T504 from backup and compare current
const backup = JSON.parse(
  readFileSync(resolve("scripts/fix-lote-overdraw-1504-1512-backup.json"), "utf8")
);
const backupT504 = backup.targets.find((t) => t.codigo === "T504");

const out = {
  tankaId,
  saldo_before_T504: saldo,
  lotes_before_T504: lotes,
  lotes_total: lotes.reduce((s, l) => s + Number(l.quantidade_l || 0), 0),
  lotes_before_T504_no_slices: lotesNoSlices,
  current_T504_lotes_retirados: (t504.origens || [])[0]?.lotes_retirados,
  backup_T504_had_lotes_retirados: (backupT504?.origens || [])[0]?.lotes_retirados,
  of1442_in_official: lotes.find((l) => l.lote === "OF-1442-26") || null,
  of1504_in_official: lotes.find((l) => l.lote === "OF-1504-26") || null,
  of1515_in_official: lotes.find((l) => l.lote === "OF-1515-26") || null,
};

writeFileSync(
  resolve("scripts/diag-tanka32-before-t504-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out, null, 2));
