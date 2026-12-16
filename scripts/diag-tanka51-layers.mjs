import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Camadas FIFO TANKA 51 + OPs TRIETILENOGLICOL Vibra.
 * Uso: npx vite-node@3.2.4 scripts/diag-tanka51-layers.mjs
 */
const fakeStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
globalThis.document = globalThis.document || { title: "" };
globalThis.window = globalThis.window || {
  location: { href: "http://localhost/", pathname: "/", search: "", hash: "" },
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
  tankaFifoDestinoShareKey,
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

async function fetchAll(table, select, apply = (q) => q) {
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    let q = sb.from(table).select(select).range(offset, offset + 999);
    q = apply(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const estoqueRows = await fetchAll(
  "estoque_produtos",
  "legacy_estoque_id,codigo_estoque,lote,saldo_inicial,produto_nome,cliente_nome",
  (q) =>
    q
      .eq("origem", "ARMAZENAGEM")
      .ilike("produto_nome", "%TRIETILENOGLICOL%")
      .ilike("cliente_nome", "%VIBRA%")
      .not("legacy_estoque_id", "is", null)
);
const byId = new Map(
  estoqueRows.map((r) => [
    String(r.legacy_estoque_id),
    { codigo: r.codigo_estoque, lote: r.lote },
  ])
);

const transbordos = await fetchAll(
  "t_transbordos",
  "id,codigo_transbordo,data,created_at,origens,destinos,produto_nome,cliente_nome,densidade",
  (q) => q.ilike("produto_nome", "%TRIETILENOGLICOL%")
);

const norm = (s) => String(s || "").trim().toUpperCase();
const involvesTanka51 = (t) => {
  const inOrig = (t.origens || []).some(
    (o) =>
      norm(o.tanka_codigo || o.placa || o.tanka) === "TANKA 51" ||
      norm(o.tanka_nome).includes("TANKA 51")
  );
  const inDest = (t.destinos || []).some(
    (d) =>
      norm(d.tanka_codigo || d.placa) === "TANKA 51" ||
      (d.tipo_embalagem === "Tankagem" && norm(d.placa) === "TANKA 51")
  );
  return inOrig || inDest;
};

const related = transbordos
  .filter(involvesTanka51)
  .sort((a, b) => {
    const da = new Date(a.data || a.created_at || 0).getTime();
    const db = new Date(b.data || b.created_at || 0).getTime();
    if (da !== db) return da - db;
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });

const timeline = related.map((t) => ({
  code: t.codigo_transbordo,
  data: t.data,
  created_at: t.created_at,
  origens: (t.origens || []).map((o) => ({
    tipo: o.tipo_origem || o.tipo,
    tanka: o.tanka_codigo || o.placa || o.tanka,
    lote: o.lote,
    vol: o.volume_retirado ?? o.volume ?? o.quantidade_l,
    estoque_id: o.estoque_id,
    entrada_id: o.entrada_id,
    est: o.estoque_id ? byId.get(String(o.estoque_id)) : null,
  })),
  destinos: (t.destinos || []).map((d) => ({
    tipo: d.tipo_embalagem,
    placa: d.placa || d.tanka_codigo,
    lote: d.lote,
    vol: d.volume_total ?? d.volume ?? d.quantidade_l,
  })),
}));

const shares = computeTankaFifoVasilhameShares(transbordos);
const shareRows = [];
for (const t of related) {
  for (const d of t.destinos || []) {
    if (d.tipo_embalagem === "Tankagem") continue;
    const key = tankaFifoDestinoShareKey(t.id, d);
    const byEst = shares.get(key);
    if (!byEst) continue;
    const mapped = [...byEst.entries()].map(([estId, vol]) => ({
      estId,
      vol,
      ...(byId.get(String(estId)) || {}),
    }));
    shareRows.push({
      op: t.codigo_transbordo,
      placa: d.placa,
      destLote: d.lote,
      destVol: d.volume_total ?? d.volume,
      shares: mapped,
    });
  }
}

const out = { timeline, shareRows };
writeFileSync(
  resolve("scripts/diag-tanka51-layers-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out, null, 2));
