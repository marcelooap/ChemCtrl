import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Diagnóstico item 323 (DESCALEX) — saldo Estoque vs Reserva de Material.
 * Uso: npx vite-node@3.2.4 scripts/diag-item-323.mjs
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
const { readFileSync } = await import("node:fs");
const { resolve } = await import("node:path");
const {
  computeEstoqueSaldo,
  computeEstoqueQuantidadesPorLocal,
  createEstoqueSaldoContext,
  getEstoqueQuantidade,
  hydrateEstoqueFiscal,
  somaLocaisEstoque,
} = await import("../src/modules/transbordo/lib/estoqueSaldo.js");
const { listAllAjustesManuais } = await import(
  "../src/modules/transbordo/lib/estoqueAjusteManual.js"
);
const { aggregateEstoqueByLote } = await import(
  "../src/modules/painel/lib/materialReservas.js"
);
const { resolveTipoRecebimentoEstoque } = await import(
  "../src/modules/transbordo/lib/tipoRecebimento.js"
);
const { isEstoqueEmbalagemUnitaria } = await import(
  "../src/modules/transbordo/lib/transbordoEmbalado.js"
);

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
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const estoqueRows = await fetchAll(
  "estoque_produtos",
  "*",
  (q) => q.eq("codigo_estoque", 323)
);
console.log("=== ESTOQUE rows", estoqueRows.length);
for (const r of estoqueRows) {
  console.log({
    id: r.id,
    legacy_estoque_id: r.legacy_estoque_id,
    codigo_estoque: r.codigo_estoque,
    produto: r.produto_nome,
    cliente: r.cliente_nome,
    lote: r.lote,
    saldo_inicial: r.saldo_inicial,
    saldo_final: r.saldo_final,
    unidade: r.unidade_medida,
    embalado: r.embalado,
    tipo_recebimento: r.tipo_recebimento,
    origem: r.origem,
  });
}

const focus = estoqueRows[0];
if (!focus) {
  console.error("Item 323 não encontrado");
  process.exit(1);
}

const legacyId = focus.legacy_estoque_id || focus.id;
const ajustesAll = await listAllAjustesManuais().catch((e) => {
  console.warn("listAllAjustesManuais failed", e);
  return [];
});
const ajustesFocus = (ajustesAll || []).filter(
  (a) =>
    String(a.estoque_id) === String(legacyId) ||
    String(a.estoque_id) === String(focus.id)
);
console.log("=== AJUSTES for 323", ajustesFocus.length);
console.log(JSON.stringify(ajustesFocus, null, 2));

const reservasLote = await fetchAll(
  "t_material_reservas",
  "*",
  (q) => q.eq("lote", "250604053")
);
const reservasDescalex = await fetchAll(
  "t_material_reservas",
  "*",
  (q) => q.ilike("produto_nome", "%DESCALEX%")
);
console.log("=== RESERVAS lote", reservasLote.length);
for (const r of reservasLote) {
  console.log({
    id: r.id,
    status: r.status,
    quantidade: r.quantidade,
    unidade: r.unidade_medida,
    chave: r.chave,
    cliente_id: r.cliente_id,
    cliente_nome: r.cliente_nome,
    produto_codigo: r.produto_codigo,
    lote: r.lote,
  });
}
console.log("=== RESERVAS DESCALEX", reservasDescalex.length);
for (const r of reservasDescalex) {
  console.log({
    id: r.id,
    status: r.status,
    quantidade: r.quantidade,
    chave: r.chave,
    lote: r.lote,
  });
}

// Map like entities.estoque would
const estoqueItem = {
  id: focus.legacy_estoque_id || focus.id,
  codigo_estoque: focus.codigo_estoque,
  entrada_id: focus.legacy_entrada_id,
  entrada_codigo: focus.id_entrada,
  produto_id: focus.produto_id,
  produto_nome: focus.produto_nome,
  produto_codigo: focus.produto_codigo,
  cliente_id: focus.cliente_id,
  cliente_nome: focus.cliente_nome,
  lote: focus.lote,
  densidade: focus.densidade,
  saldo_inicial: focus.saldo_inicial,
  quantidade: focus.saldo_inicial,
  unidade_medida: focus.unidade_medida,
  embalado: focus.embalado,
  tipo_recebimento: focus.tipo_recebimento,
  lotes: [
    {
      lote: focus.lote,
      densidade: focus.densidade,
      quantidade: focus.saldo_inicial,
      unidade_medida: focus.unidade_medida,
      tipo_recebimento: focus.tipo_recebimento,
      embalado: focus.embalado,
    },
  ],
};

const [trans, saidas, vascs] = await Promise.all([
  fetchAll("t_transbordos", "*"),
  fetchAll("t_saidas", "*"),
  fetchAll("t_vasilhames", "*"),
]);

const hydrated = hydrateEstoqueFiscal(estoqueItem);
hydrated.quantidade = getEstoqueQuantidade(hydrated);

const saldoSemCtx = computeEstoqueSaldo(hydrated, trans, saidas, vascs);
const ctx = createEstoqueSaldoContext(trans, saidas, vascs, ajustesAll, [hydrated]);
const saldoComCtx = computeEstoqueSaldo(hydrated, trans, saidas, vascs, ctx);
const locais = computeEstoqueQuantidadesPorLocal(hydrated, {
  transbordos: trans,
  vasilhames: vascs,
  saidas,
  saldo: saldoComCtx,
  saldoCtx: ctx,
});

console.log("=== SALDOS");
console.log({
  quantidade: hydrated.quantidade,
  saldoSemCtx,
  saldoComCtx,
  locais,
  somaLocais: somaLocaisEstoque(locais),
  tipoRecebimento: resolveTipoRecebimentoEstoque(hydrated),
  isUnitaria: isEstoqueEmbalagemUnitaria(hydrated),
});

const estoqueWithSaldo = [
  {
    ...hydrated,
    saldo_atual: saldoComCtx,
  },
];
const aggregated = aggregateEstoqueByLote(
  estoqueWithSaldo,
  [...reservasLote, ...reservasDescalex].filter(
    (r, i, arr) => arr.findIndex((x) => x.id === r.id) === i
  ),
  saidas
);
console.log("=== AGGREGATE");
console.log(JSON.stringify(aggregated, null, 2));
