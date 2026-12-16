/**
 * Limpa residual de glacial na TANKA 36 após envase ACE 75 + esvaziamento.
 * - Zera container No Pátio do produto antigo (glacial)
 * - Zera tank_entries de estoque_produtos apontando para Tanka 36
 *
 * Uso:
 *   node scripts/fix-tanka36-residual-glacial.mjs --dry-run
 *   node scripts/fix-tanka36-residual-glacial.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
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
  env.VITE_CHEMFLOW_SUPABASE_SERVICE_ROLE_KEY ||
  env.CHEMFLOW_SUPABASE_SERVICE_ROLE_KEY ||
  env.VITE_CHEMFLOW_SUPABASE_ANON_KEY ||
  env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error("Missing Supabase URL/key in .env");
  process.exit(1);
}

const dryRun = process.argv.includes("--dry-run");
const sb = createClient(url, key);

const normTank = (v) =>
  String(v || "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();

const normProduct = (v) =>
  String(v || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const isTanka36 = (name) => {
  const s = normTank(name);
  return s === "TANKA 36" || /^TANKA\s*0*36$/.test(s);
};

const parseArr = (v) => {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  try {
    const parsed = typeof v === "string" ? JSON.parse(v) : v;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const isNoPatio = (status) =>
  String(status || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") === "NO PATIO";

const isAce75 = (product) => {
  const p = normProduct(product);
  return p.includes("ACE 75") || p.includes("ACE75");
};

const isGlacial = (product) => {
  const p = normProduct(product);
  return p.includes("GLACIAL") || p.includes("ACIDO ACETICO");
};

console.log(dryRun ? "=== DRY RUN ===" : "=== APPLY ===");

const { data: containers, error: cErr } = await sb
  .from("ind_lista_vasilhames")
  .select(
    "id,container_number,product,volume,status,type,lot,op_number,tare,net_weight,gross_weight"
  )
  .ilike("container_number", "%36%")
  .limit(200);

if (cErr) {
  console.error("containers error:", cErr.message);
  process.exit(1);
}

const tankContainers = (containers || []).filter(
  (c) =>
    isTanka36(c.container_number) &&
    String(c.type || "")
      .toLowerCase()
      .includes("tank")
);

console.log("\nContainers Tanka 36:");
for (const c of tankContainers) {
  console.log(
    `  ${c.id} | ${c.status} | vol=${c.volume} | ${c.product || "—"} | lot=${c.lot || "—"} | op=${c.op_number || "—"}`
  );
}

const patioPositive = tankContainers.filter(
  (c) => isNoPatio(c.status) && (Number(c.volume) || 0) > 0.001
);
const patioAce = patioPositive.filter((c) => isAce75(c.product));
const patioGlacial = patioPositive.filter((c) => isGlacial(c.product));
const patioOther = patioPositive.filter(
  (c) => !isAce75(c.product) && !isGlacial(c.product)
);

console.log(`\nPatio > 0: ACE=${patioAce.length}, glacial=${patioGlacial.length}, outros=${patioOther.length}`);

// Cenário do bug: ACE já esvaziado (sem ACE no pátio), glacial residual ainda No Pátio.
const shouldClearGlacialPatio =
  patioAce.length === 0 && patioGlacial.length > 0 && patioOther.length === 0;

if (!shouldClearGlacialPatio && patioPositive.length > 0) {
  console.log(
    "\nNão é o cenário ACE-esvaziado+glacial-residual. Abortando limpeza de containers."
  );
  if (patioAce.length > 0) {
    console.log("Ainda há ACE 75 No Pátio com volume — tanka não está vazia.");
  }
  if (patioOther.length > 0) {
    console.log("Há outros produtos No Pátio:", patioOther.map((c) => c.product));
  }
} else if (shouldClearGlacialPatio) {
  console.log("\nZerando containers No Pátio de glacial residual...");
  for (const c of patioGlacial) {
    const tare = Number(c.tare) || 0;
    const patch = {
      volume: 0,
      net_weight: 0,
      gross_weight: tare,
      is_fractional: false,
      status: "Expedido",
      departure_date: new Date().toISOString().slice(0, 10),
    };
    console.log(
      `${dryRun ? "[dry-run]" : "[update]"} container ${c.id} (${c.product} lot=${c.lot}) vol ${c.volume} → 0 / Expedido`
    );
    if (!dryRun) {
      const { error: uErr } = await sb
        .from("ind_lista_vasilhames")
        .update(patch)
        .eq("id", c.id);
      if (uErr) console.error("  container update failed:", uErr.message);
    }
  }
} else {
  console.log("\nNenhum container glacial residual No Pátio.");
}

// Estoque MP — só tank_entries / tank_storage
const { data: stocks, error: sErr } = await sb
  .from("estoque_produtos")
  .select(
    "id,id_entrada,produto_nome,lote,saldo_final,tank_storage,tank_entries"
  )
  .eq("tank_storage", true)
  .limit(5000);

if (sErr) {
  console.error("estoque (tank_storage) error:", sErr.message);
}

const { data: stocksAll, error: sErr2 } = await sb
  .from("estoque_produtos")
  .select(
    "id,id_entrada,produto_nome,lote,saldo_final,tank_storage,tank_entries"
  )
  .not("tank_entries", "is", null)
  .limit(5000);

if (sErr2) {
  console.error("estoque (tank_entries) error:", sErr2.message);
  process.exit(1);
}

const byId = new Map();
for (const row of [...(stocks || []), ...(stocksAll || [])]) {
  byId.set(row.id, row);
}

const residual = [];
for (const row of byId.values()) {
  const entries = parseArr(row.tank_entries);
  let positiveVol = 0;
  let touches = false;
  const nextEntries = entries.map((te) => {
    if (!isTanka36(te.tank_name)) return te;
    touches = true;
    const vol = Number(te.volume) || 0;
    const mass = Number(te.mass) || 0;
    if (vol > 0 || mass > 0) {
      positiveVol += vol;
      return { ...te, volume: 0, mass: 0 };
    }
    return te;
  });
  if (!touches || !(positiveVol > 0.001)) continue;
  residual.push({ row, entries, nextEntries, positiveVol });
}

console.log(`\nEstoque residual Tanka 36 com volume > 0: ${residual.length}`);
for (const h of residual) {
  const r = h.row;
  console.log(
    `  ${r.id_entrada || r.id} | ${r.produto_nome} | lote=${r.lote || "—"} | tankVol=${h.positiveVol}`
  );
  const stillPositive = h.nextEntries.some(
    (te) => (Number(te.volume) || 0) > 0 || (Number(te.mass) || 0) > 0
  );
  const patch = { tank_entries: h.nextEntries };
  if (!stillPositive) patch.tank_storage = false;

  console.log(
    `${dryRun ? "[dry-run]" : "[update]"} estoque ${r.id_entrada || r.id}`,
    patch
  );
  if (!dryRun) {
    const { error: uErr } = await sb
      .from("estoque_produtos")
      .update(patch)
      .eq("id", r.id);
    if (uErr) console.error("  estoque update failed:", uErr.message);
  }
}

console.log(
  `\nConcluído${dryRun ? " (dry-run)" : ""}. Recarregue a tela de Tankagem.`
);
