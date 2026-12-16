import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Atribuição tanque×estoque para TRIETILENOGLICOL Vibra (foco 370).
 * Uso: npx vite-node@3.2.4 scripts/diag-item-370-attr.mjs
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
  computeEstoqueSaldo,
  computeEstoqueQuantidadesPorLocal,
  createEstoqueSaldoContext,
  getEstoqueQuantidade,
  isVasilhameExpedido,
} = await import("../src/modules/transbordo/lib/estoqueSaldo.js");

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
  "legacy_estoque_id,codigo_estoque,lote,saldo_inicial,unidade_medida,densidade,tipo_recebimento,embalado,legacy_entrada_id,id_entrada,produto_nome,cliente_nome,produto_codigo",
  (q) =>
    q
      .eq("origem", "ARMAZENAGEM")
      .ilike("produto_nome", "%TRIETILENOGLICOL%")
      .ilike("cliente_nome", "%VIBRA%")
      .not("legacy_estoque_id", "is", null)
);

const estoques = estoqueRows
  .map((row) => ({
    id: row.legacy_estoque_id,
    codigo_estoque: row.codigo_estoque,
    entrada_id: row.legacy_entrada_id,
    entrada_codigo: row.id_entrada,
    produto_nome: row.produto_nome,
    produto_codigo: row.produto_codigo,
    cliente_nome: row.cliente_nome,
    lote: row.lote,
    densidade: row.densidade,
    saldo_inicial: row.saldo_inicial,
    quantidade: row.saldo_inicial,
    unidade_medida: row.unidade_medida,
    embalado: row.embalado,
    tipo_recebimento: row.tipo_recebimento,
    lotes: [
      {
        lote: row.lote,
        densidade: row.densidade,
        quantidade: row.saldo_inicial,
        unidade_medida: row.unidade_medida,
        tipo_recebimento: row.tipo_recebimento,
        embalado: row.embalado,
      },
    ],
  }))
  .sort((a, b) => Number(a.codigo_estoque) - Number(b.codigo_estoque));

const transbordos = await fetchAll(
  "t_transbordos",
  "id,codigo_transbordo,data,created_at,origens,destinos,produto_nome,cliente_nome,densidade",
  (q) => q.ilike("produto_nome", "%TRIETILENOGLICOL%")
);
const vasilhames = await fetchAll(
  "t_vasilhames",
  "id,placa,tipo,status,volume,peso_liquido,capacidade,lote,produto_nome,cliente_nome,densidade,composicao,data_saida,barril,fracionado,transbordo_id,numero_op,codigo",
  (q) => q.ilike("produto_nome", "%TRIETILENOGLICOL%")
);

const ctx = createEstoqueSaldoContext(transbordos, [], vasilhames, [], estoques);

const patio = vasilhames.filter(
  (v) =>
    (v.status || "No Pátio") === "No Pátio" &&
    !isVasilhameExpedido(v) &&
    (v.tipo || "") !== "Tankagem" &&
    /vibra/i.test(v.cliente_nome || "")
);

// FIFO shares dump for patio tanks
const fifoDump = patio.map((v) => {
  const byEst = ctx.tankaFifoSharesByVasilhameId?.get(v.id);
  const shares = [];
  if (byEst) {
    for (const [estId, vol] of byEst) {
      const e = estoques.find((x) => String(x.id) === String(estId));
      shares.push({
        estId,
        codigo: e?.codigo_estoque,
        lote: e?.lote,
        vol,
      });
    }
  }
  return {
    placa: v.placa,
    tipo: v.tipo,
    volume: v.volume,
    lote: v.lote,
    op: v.numero_op,
    shares,
  };
});

// Simulate claim order and record who took what
ctx.claimedLitersByVasilhameId.clear();
ctx.claimedLitersByVasilhameLote?.clear();
const claims = [];
for (const e of estoques) {
  const q = getEstoqueQuantidade(e);
  const item = { ...e, quantidade: q, unidade_medida: e.unidade_medida || "L" };
  const claimedBefore = new Map(ctx.claimedLitersByVasilhameId);
  const saldo = computeEstoqueSaldo(item, transbordos, [], vasilhames, ctx);
  const locais = computeEstoqueQuantidadesPorLocal(item, {
    transbordos,
    vasilhames,
    saidas: [],
    saldo,
    saldoCtx: ctx,
  });
  const claimedAfter = [];
  for (const [vasId, lit] of ctx.claimedLitersByVasilhameId) {
    const prev = claimedBefore.get(vasId) || 0;
    const delta = lit - prev;
    if (delta > 0.001) {
      const v = vasilhames.find((x) => x.id === vasId);
      claimedAfter.push({
        placa: v?.placa,
        tipo: v?.tipo,
        delta,
        totalClaimed: lit,
        tankVol: v?.volume,
        tankLote: v?.lote,
      });
    }
  }
  claims.push({
    codigo: e.codigo_estoque,
    lote: e.lote,
    saldo,
    locais,
    claimedThisPass: claimedAfter,
  });
}

const out = { fifoDump, claims };
writeFileSync(
  resolve("scripts/diag-item-370-attr-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out, null, 2));
process.exit(0);
