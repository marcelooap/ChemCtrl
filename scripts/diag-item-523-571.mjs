import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Diagnóstico itens 523 e 571 (ALCOOL ANIDRO 1003687) —
 * Saldo Tanque + Saldo Tanka (grade) vs Histórico de embalagens (detalhe).
 *
 * Uso: npx vite-node@3.2.4 scripts/diag-item-523-571.mjs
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
  hydrateEstoqueFiscal,
  listDestinosFifoForEstoque,
  listHistoricoTransbordosEncadeados,
  somaLocaisEstoque,
  isVasilhameExpedido,
  quantidadesDestinoParaExibicao,
} = await import("../src/modules/transbordo/lib/estoqueSaldo.js");
const { listAllAjustesManuais } = await import(
  "../src/modules/transbordo/lib/estoqueAjusteManual.js"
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
    console.log(`[fetchAll ${table}] +${data?.length || 0} (total ${rows.length})`);
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const FOCUS_CODIGOS = new Set([523, 571]);

const estoqueRows = await fetchAll(
  "estoque_produtos",
  "*",
  (q) =>
    q
      .eq("origem", "ARMAZENAGEM")
      .or("produto_codigo.eq.1003687,produto_nome.ilike.%ALCOOL ANIDRO%")
);

console.log(
  "=== ALCOOL ANIDRO rows",
  estoqueRows.length,
  "codigos:",
  estoqueRows.map((r) => r.codigo_estoque).sort((a, b) => a - b)
);

function mapRow(row) {
  return hydrateEstoqueFiscal({
    id: row.legacy_estoque_id || row.id,
    codigo_estoque: row.codigo_estoque,
    entrada_id: row.legacy_entrada_id,
    entrada_codigo: row.id_entrada,
    produto_id: row.produto_id,
    produto_nome: row.produto_nome,
    produto_codigo: row.produto_codigo,
    cliente_id: row.cliente_id,
    cliente_nome: row.cliente_nome,
    lote: row.lote,
    densidade: row.densidade,
    saldo_inicial: row.saldo_inicial,
    quantidade: row.saldo_inicial,
    unidade_medida: row.unidade_medida,
    embalado: row.embalado,
    tipo_recebimento: row.tipo_recebimento,
    nota_fiscal: row.nota_fiscal,
    nota_fiscal_troca: row.nota_fiscal_troca,
    lotes: [
      {
        lote: row.lote,
        densidade: row.densidade,
        quantidade: row.saldo_inicial,
        unidade_medida: row.unidade_medida,
        tipo_recebimento: row.tipo_recebimento,
        embalado: row.embalado,
        nota_fiscal: row.nota_fiscal,
        nota_fiscal_troca: row.nota_fiscal_troca,
      },
    ],
  });
}

const estoquesAll = estoqueRows.map(mapRow);
for (const e of estoquesAll) {
  e.quantidade = getEstoqueQuantidade(e);
}

const focusRows = estoqueRows.filter((r) =>
  FOCUS_CODIGOS.has(Number(r.codigo_estoque))
);
if (focusRows.length === 0) {
  console.error("Itens 523/571 não encontrados");
  process.exit(1);
}

const [transbordos, saidas, vasilhames] = await Promise.all([
  fetchAll("t_transbordos", "*"),
  fetchAll("t_saidas", "*"),
  fetchAll("t_vasilhames", "*"),
]);

let ajustes = [];
try {
  ajustes = await listAllAjustesManuais();
} catch (e) {
  console.warn("ajustes:", e.message);
}

const saldoCtx = createEstoqueSaldoContext(
  transbordos,
  saidas,
  vasilhames,
  ajustes,
  estoquesAll
);

function apresentarVolume(item, row) {
  const ex = quantidadesDestinoParaExibicao(item, row);
  return {
    volumeL: Number(ex?.volumeL) || Number(row.volume) || 0,
    pesoKg: Number(ex?.pesoKg) || Number(row.peso) || 0,
  };
}

const out = { generatedAt: new Date().toISOString(), items: [] };

for (const row of focusRows.sort(
  (a, b) => Number(a.codigo_estoque) - Number(b.codigo_estoque)
)) {
  const item = estoquesAll.find(
    (e) => Number(e.codigo_estoque) === Number(row.codigo_estoque)
  );
  const saldo = computeEstoqueSaldo(
    item,
    transbordos,
    saidas,
    vasilhames,
    saldoCtx
  );
  const locais = computeEstoqueQuantidadesPorLocal(item, {
    transbordos,
    vasilhames,
    saidas,
    saldo,
    saldoCtx,
  });

  const fifo = listDestinosFifoForEstoque(item, transbordos, saldoCtx);
  const hist = listHistoricoTransbordosEncadeados(
    item,
    transbordos,
    vasilhames,
    saldoCtx
  );

  const fifoPresented = fifo.map((r) => {
    const ex = apresentarVolume(item, r);
    return {
      op: r.codigo || r.transbordoCodigo,
      transbordoId: r.transbordoId,
      tipo: r.tipo,
      codigo: r.codigo,
      status: r.status,
      volume_raw: Number(r.volume) || 0,
      volume_exib: ex.volumeL,
      peso_exib: ex.pesoKg,
      lote: r.lote,
      destino: r.rawDestino
        ? {
            tipo: r.rawDestino.tipo_embalagem,
            placa: r.rawDestino.placa,
            tanka: r.rawDestino.tanka_codigo,
            volume: r.rawDestino.volume_total || r.rawDestino.volume,
          }
        : null,
    };
  });

  const histPresented = hist.map((r) => {
    const ex = apresentarVolume(item, r);
    return {
      op: r.codigo || r.transbordoCodigo,
      transbordoId: r.transbordoId,
      tipo: r.tipo,
      codigo: r.codigo,
      status: r.status,
      volume_raw: Number(r.volume) || 0,
      volume_exib: ex.volumeL,
      peso_exib: ex.pesoKg,
      lote: r.lote,
      destino: r.rawDestino
        ? {
            tipo: r.rawDestino.tipo_embalagem,
            placa: r.rawDestino.placa,
            tanka: r.rawDestino.tanka_codigo,
            volume: r.rawDestino.volume_total || r.rawDestino.volume,
          }
        : null,
    };
  });

  const totalHistVol = histPresented.reduce((s, d) => s + d.volume_exib, 0);
  const totalFifoVol = fifoPresented.reduce((s, d) => s + d.volume_exib, 0);
  const gradeTanqueMaisTanka =
    (Number(locais.vasilhames) || 0) + (Number(locais.tankas) || 0);

  // Patio físico do mesmo produto/lote
  const patioSame = vasilhames.filter((v) => {
    if (isVasilhameExpedido(v)) return false;
    if ((v.status || "No Pátio") !== "No Pátio") return false;
    const sameProd =
      String(v.produto_nome || "")
        .toUpperCase()
        .includes("ALCOOL ANIDRO") ||
      String(v.produto_codigo || "") === "1003687";
    const sameLote =
      String(v.lote || "").replace(/^0+/, "") ===
      String(item.lote || "").replace(/^0+/, "");
    return sameProd && sameLote;
  });

  const entry = {
    codigo_estoque: row.codigo_estoque,
    id: item.id,
    db_id: row.id,
    produto: row.produto_nome,
    cliente: row.cliente_nome,
    lote: row.lote,
    densidade: row.densidade,
    unidade: row.unidade_medida,
    saldo_inicial: row.saldo_inicial,
    quantidade_op: item.quantidade,
    saldo_calculado: saldo,
    locais,
    soma_locais: somaLocaisEstoque(locais),
    grade: {
      embalado: locais.patio,
      tanque: locais.vasilhames,
      tanka: locais.tankas,
      tanque_mais_tanka: gradeTanqueMaisTanka,
    },
    historico_embalagens: {
      rows: histPresented.length,
      total_volume_exib: Math.round(totalHistVol * 1000) / 1000,
      total_volume_raw: histPresented.reduce((s, d) => s + d.volume_raw, 0),
      items: histPresented,
    },
    destinos_fifo: {
      rows: fifoPresented.length,
      total_volume_exib: Math.round(totalFifoVol * 1000) / 1000,
      items: fifoPresented,
    },
    gap_grade_vs_historico:
      Math.round((gradeTanqueMaisTanka - totalHistVol) * 1000) / 1000,
    patio_mesmo_lote: patioSame.map((v) => ({
      id: v.id,
      placa: v.placa || v.tanka,
      tipo: v.tipo,
      status: v.status,
      volume: v.volume,
      peso: v.peso_liquido,
      lote: v.lote,
      op: v.numero_op,
      composicao: Array.isArray(v.composicao)
        ? v.composicao.map((c) => ({
            estoque_id: c.estoque_id,
            entrada_id: c.entrada_id,
            lote: c.lote,
            qL: c.quantidade_l,
          }))
        : v.composicao,
    })),
  };

  out.items.push(entry);
  console.log("\n========== ITEM", row.codigo_estoque, "==========");
  console.log({
    lote: entry.lote,
    qtd: entry.quantidade_op,
    saldo: entry.saldo_calculado,
    grade: entry.grade,
    hist_total: entry.historico_embalagens.total_volume_exib,
    fifo_total: entry.destinos_fifo.total_volume_exib,
    gap: entry.gap_grade_vs_historico,
    hist_rows: entry.historico_embalagens.rows,
    fifo_rows: entry.destinos_fifo.rows,
    patio_mesmo_lote: entry.patio_mesmo_lote.length,
  });
}

const outPath = resolve("scripts/diag-item-523-571-out.json");
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log("\nWrote", outPath);
