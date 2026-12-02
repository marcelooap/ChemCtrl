/**
 * Corrige overdraws REPCLEAN conhecidos (T525, T477, T524) em sequência.
 *
 * Uso:
 *   node scripts/fix-repclean-all-overdraws.mjs           # dry-run
 *   node scripts/fix-repclean-all-overdraws.mjs --apply  # grava
 *
 * Depois valide com:
 *   node scripts/audit-repclean-saldos.mjs
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const APPLY = process.argv.includes("--apply");
const script = resolve("scripts/fix-repclean-reattribute.mjs");

const STEPS = [
  {
    label: "T525 TANKA 32 — OF-1515 só tinha 5.000 L (resto OF-1513)",
    args: [
      "T525",
      "TANKA 32",
      "--slices",
      "OF-1515-26:5000,OF-1513-26:20000",
    ],
  },
  {
    label: "T477 TANKA 32 — spill FIFO OF-1502 → OF-1504",
    args: [
      "T477",
      "TANKA 32",
      "--slices",
      "OF-1502-26:15000.409,OF-1504-26:4999.591",
    ],
  },
  {
    label: "T524 TANKA 31 — reatribuir FIFO automático (remove OF-1444/1449 fantasmas)",
    args: ["T524", "TANKA 31"],
  },
];

function run(args) {
  const full = [script, ...args, ...(APPLY ? ["--apply"] : [])];
  console.log("\n════════════════════════════════════════");
  console.log(`$ node ${full.join(" ")}`);
  console.log("════════════════════════════════════════");
  const r = spawnSync(process.execPath, full, {
    cwd: resolve("."),
    encoding: "utf8",
    stdio: "inherit",
  });
  if (r.status !== 0) {
    console.error(`Falhou com exit ${r.status}`);
    process.exit(r.status || 1);
  }
}

console.log(
  APPLY
    ? "MODO APPLY — gravando no banco"
    : "DRY-RUN — nenhuma gravação (passe --apply para gravar)"
);

for (const step of STEPS) {
  console.log(`\n>>> ${step.label}`);
  run(step.args);
}

console.log("\nConcluído. Rode: node scripts/audit-repclean-saldos.mjs");
