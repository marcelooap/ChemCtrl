import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * FIFO shares T425/T512/T549 + residual TANKA 14/15/16 (ALCOOL ANIDRO 523/571).
 * Uso: npx vite-node@3.2.4 scripts/diag-alcool-fifo-shares.mjs
 */
const fakeStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
globalThis.document = globalThis.document || { title: "" };
globalThis.window = globalThis.window || {
  location: { href: "http://localhost/" },
  localStorage: fakeStorage,
  history: { replaceState: () => {} },
  document: globalThis.document,
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.localStorage = globalThis.localStorage || fakeStorage;

const { createClient } = await import("@supabase/supabase-js");
const { readFileSync, writeFileSync } = await import("node:fs");
const { resolve } = await import("node:path");
const {
  computeTankaFifoVasilhameShares,
  computeTankaRemainingByEstoqueId,
  tankaFifoDestinoShareKey,
  computeTankaLotesDisponiveis,
} = await import("../src/modules/transbordo/lib/tankaVolume.js");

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
      )
        v = v.slice(1, -1);
      env[k] = v;
    }
  } catch {}
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const sb = createClient(url, env.VITE_CHEMFLOW_SUPABASE_ANON_KEY);

async function fetchAll(table, select) {
  const rows = [];
  for (let o = 0; o < 20000; o += 1000) {
    const { data, error } = await sb
      .from(table)
      .select(select)
      .range(o, o + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const trans = await fetchAll(
  "t_transbordos",
  "id,codigo_transbordo,data,created_at,origens,destinos,densidade,produto_nome"
);

const byCode = (c) => trans.find((t) => t.codigo_transbordo === c);
const ops = ["T373", "T425", "T429", "T512", "T549"].map((c) => ({
  code: c,
  tb: byCode(c),
}));

const id523 = "9c4e5bad-1184-44b3-bdfe-64a570b75596";
const id571 = "0d9658a1-97bd-48fb-a236-df511131b352";
const shares = computeTankaFifoVasilhameShares(trans);

const out = { ops: [], tankas: {} };

for (const { code, tb } of ops) {
  if (!tb) {
    out.ops.push({ code, missing: true });
    continue;
  }
  const entry = {
    code,
    origens: (tb.origens || []).map((o) => ({
      tipo: o.tipo_origem,
      tanka: o.tanka_codigo || o.entrada_codigo,
      vol: o.volume_retirado,
      lote: o.lote,
      entrada_id: o.entrada_id,
    })),
    destinos: (tb.destinos || []).map((d) => {
      const key =
        d.tipo_embalagem === "Tankagem"
          ? null
          : tankaFifoDestinoShareKey(tb.id, d);
      const byEst = key ? shares.get(key) : null;
      return {
        tipo: d.tipo_embalagem,
        placa: d.placa || d.tanka_codigo,
        vol: d.volume_total || d.volume,
        lote: d.lote,
        share523: byEst
          ? [...byEst]
              .filter(([e]) => e === id523)
              .reduce((s, [, v]) => s + Number(v), 0)
          : null,
        share571: byEst
          ? [...byEst]
              .filter(([e]) => e === id571)
              .reduce((s, [, v]) => s + Number(v), 0)
          : null,
        allShares: byEst ? Object.fromEntries(byEst) : null,
      };
    }),
  };
  out.ops.push(entry);
  console.log("\n===", code);
  console.log("origens", entry.origens);
  console.log("destinos", entry.destinos);
}

for (const tanka of ["TANKA 14", "TANKA 15", "TANKA 16"]) {
  const rem = computeTankaRemainingByEstoqueId({
    tankaCodigo: tanka,
    transbordos: trans,
  });
  const lotes = computeTankaLotesDisponiveis({
    tankaCodigo: tanka,
    transbordos: trans,
  });
  out.tankas[tanka] = {
    rem: Object.fromEntries(rem),
    rem523: rem.get(id523) || 0,
    rem571: rem.get(id571) || 0,
    lotes: lotes.map((l) => ({ lote: l.lote, qL: l.quantidade_l })),
  };
  console.log("\n===", tanka, out.tankas[tanka]);
}

writeFileSync(
  resolve("scripts/diag-alcool-fifo-shares-out.json"),
  JSON.stringify(out, null, 2)
);
console.log("\nWrote scripts/diag-alcool-fifo-shares-out.json");
