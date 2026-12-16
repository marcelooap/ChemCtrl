import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Diagnóstico item 370 (TRIETILENOGLICOL / VIBRA) — Saldo Tanque vs No Pátio.
 * Uso: npx vite-node@3.2.4 scripts/diag-item-370.mjs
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
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error("Missing Supabase URL/key");
  process.exit(1);
}
const sb = createClient(url, key);

async function fetchAll(table, select, apply = (q) => q) {
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    let q = sb.from(table).select(select).range(offset, offset + 999);
    q = apply(q);
    const { data, error } = await q;
    if (error) {
      console.error(`[fetchAll ${table}]`, error.message || error);
      throw new Error(`[fetchAll ${table}] ${error.message || error}`);
    }
    rows.push(...(data || []));
    console.log(`[fetchAll ${table}] +${data?.length || 0} (total ${rows.length})`);
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const estoqueRows = await fetchAll(
  "estoque_produtos",
  "id,legacy_estoque_id,codigo_estoque,lote,saldo_inicial,saldo_final,unidade_medida,densidade,tipo_recebimento,embalado,legacy_entrada_id,id_entrada,produto_nome,cliente_nome,produto_codigo,origem",
  (q) =>
    q
      .eq("origem", "ARMAZENAGEM")
      .ilike("produto_nome", "%TRIETILENOGLICOL%")
      .ilike("cliente_nome", "%VIBRA%")
      .not("legacy_estoque_id", "is", null)
);

const focusRow = estoqueRows.find((r) => Number(r.codigo_estoque) === 370);
if (!focusRow) {
  console.error("Item 370 não encontrado. Codigos:", estoqueRows.map((r) => r.codigo_estoque));
  process.exit(1);
}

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

const focusMapped = estoques.find((e) => Number(e.codigo_estoque) === 370);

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

let saidas = [];
try {
  saidas = await fetchAll(
    "t_saidas",
    "id,codigo,enviado_ao_fiscal,cancelada,itens,cliente_nome,created_at,origem_modulo",
    (q) => q.ilike("cliente_nome", "%VIBRA%")
  );
} catch (e) {
  console.warn("saidas:", e.message);
}

const patioFocus = vasilhames.filter((v) => {
  const sameProd = /trietilenoglicol/i.test(String(v.produto_nome || ""));
  const sameCli = /vibra/i.test(String(v.cliente_nome || ""));
  const noPatio =
    (v.status || "No Pátio") === "No Pátio" && !isVasilhameExpedido(v);
  return sameProd && sameCli && noPatio && (v.tipo || "") !== "Tankagem";
});

const opsCodes = ["T352", "T440", "T481", "T542", "T182"];
const ops = {};
for (const code of opsCodes) {
  const matches = transbordos.filter((t) => t.codigo_transbordo === code);
  ops[code] = matches.map((tb) => ({
    id: tb.id,
    produto: tb.produto_nome,
    cliente: tb.cliente_nome,
    destinos: (tb.destinos || []).map((d) => ({
      tipo: d.tipo_embalagem || d.tipo,
      placa: d.placa || d.codigo || d.tanka_codigo,
      volume: d.volume ?? d.quantidade_l ?? d.quantidade,
      estoque_id: d.estoque_id,
      lote: d.lote,
      qtd_saida: d.qtd_saida,
    })),
    origens: (tb.origens || []).map((o) => ({
      tipo: o.tipo_embalagem || o.tipo,
      tanka: o.tanka_codigo || o.placa || o.tanka,
      volume: o.volume ?? o.quantidade_l ?? o.quantidade,
      estoque_id: o.estoque_id,
      lote: o.lote,
    })),
  }));
}

const patioSummary = patioFocus.map((v) => ({
  id: v.id,
  placa: v.placa,
  tipo: v.tipo,
  status: v.status,
  volume: v.volume,
  peso: v.peso_liquido,
  lote: v.lote,
  op: v.codigo_op || v.numero_op,
  data_saida: v.data_saida,
  composicao: Array.isArray(v.composicao)
    ? v.composicao.map((c) => ({
        estoque_id: c.estoque_id,
        lote: c.lote,
        qL: c.quantidade_l,
        entrada_id: c.entrada_id,
      }))
    : v.composicao,
}));

const ctx = createEstoqueSaldoContext(
  transbordos,
  saidas,
  vasilhames,
  [],
  estoques
);
ctx.claimedLitersByVasilhameId.clear();
ctx.claimedLitersByVasilhameLote?.clear();

const quantidade = getEstoqueQuantidade(focusMapped);
const itemOp = {
  ...focusMapped,
  quantidade,
  unidade_medida: focusMapped.unidade_medida || "L",
};
const saldo = computeEstoqueSaldo(
  itemOp,
  transbordos,
  saidas,
  vasilhames,
  ctx
);
const locais = computeEstoqueQuantidadesPorLocal(itemOp, {
  transbordos,
  vasilhames,
  saidas,
  saldo,
  saldoCtx: ctx,
});

// Recompute sibling claim order like buildEstoqueView
ctx.claimedLitersByVasilhameId.clear();
ctx.claimedLitersByVasilhameLote?.clear();
const siblings = [];
for (const e of estoques) {
  const q = getEstoqueQuantidade(e);
  const item = { ...e, quantidade: q, unidade_medida: e.unidade_medida || "L" };
  const s = computeEstoqueSaldo(item, transbordos, saidas, vasilhames, ctx);
  const l = computeEstoqueQuantidadesPorLocal(item, {
    transbordos,
    vasilhames,
    saidas,
    saldo: s,
    saldoCtx: ctx,
  });
  siblings.push({
    codigo: e.codigo_estoque,
    lote: e.lote,
    inicial: q,
    saldo: s,
    embalado: l.patio,
    tanque: l.vasilhames,
    tanka: l.tankas,
    total: l.total,
  });
}

const out = {
  focus: {
    id: focusMapped.id,
    codigo: focusMapped.codigo_estoque,
    lote: focusMapped.lote,
    produto: focusMapped.produto_nome,
    cliente: focusMapped.cliente_nome,
    saldo_inicial: quantidade,
    saldo_final_db: focusRow.saldo_final,
    unidade: focusMapped.unidade_medida,
    densidade: focusMapped.densidade,
    tipo_recebimento: focusMapped.tipo_recebimento,
  },
  computedSolo: { saldo, locais },
  siblings,
  patioNoPatioCount: patioFocus.length,
  patioNoPatioVol: patioFocus.reduce((s, v) => s + (Number(v.volume) || 0), 0),
  patioSummary,
  ops,
};

writeFileSync(
  resolve("scripts/diag-item-370-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out.computedSolo, null, 2));
console.log(
  "sibling370",
  JSON.stringify(
    out.siblings.find((s) => Number(s.codigo) === 370),
    null,
    2
  )
);
process.exit(0);
