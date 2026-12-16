import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Diagnóstico item 652 (IDOS 143 AGA / 10090) —
 * Quantidade 5000 L, destinos 3000 L expedidos, saldo UI 500 L (esperado 2000).
 *
 * Uso: npx vite-node@3.2.4 scripts/diag-item-652.mjs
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
  createEstoqueSaldoContext,
  getEstoqueQuantidade,
  hydrateEstoqueFiscal,
  listDestinosFifoForEstoque,
  listHistoricoTransbordosEncadeados,
  calcSaidasEmbalado,
  calcSaidasConvencional,
  calcVasilhamesExpedidosPatio,
  quantidadesDestinoParaExibicao,
  isVasilhameExpedido,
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
  for (let offset = 0; offset < 50000; offset += 1000) {
    let q = sb.from(table).select(select).range(offset, offset + 999);
    q = apply(q);
    const { data, error } = await q;
    if (error) throw new Error(`[${table}] ${error.message || error}`);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const FOCUS = 652;

const estoqueRows = await fetchAll(
  "estoque_produtos",
  "*",
  (q) =>
    q
      .eq("origem", "ARMAZENAGEM")
      .or(
        `codigo_estoque.eq.${FOCUS},produto_codigo.eq.10090,produto_nome.ilike.%IDOS 143%`
      )
);

console.log(
  "IDOS/10090 rows:",
  estoqueRows.map((r) => ({
    codigo: r.codigo_estoque,
    id: r.id,
    legacy: r.legacy_estoque_id,
    qtd: r.saldo_inicial,
    saldo: r.saldo_atual ?? r.saldo_final,
    nf: r.nota_fiscal,
    emb: r.embalado,
  }))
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
    saldo_atual: row.saldo_atual,
    saldo_final: row.saldo_final,
    unidade_medida: row.unidade_medida,
    embalado: row.embalado,
    tipo_recebimento: row.tipo_recebimento,
    nota_fiscal: row.nota_fiscal,
    nota_fiscal_troca: row.nota_fiscal_troca,
    preco_unitario: row.preco_unitario,
    peso_liquido: row.peso_liquido,
    quantidade_embalagens: row.quantidade_embalagens,
    local_armazenagem: row.local_armazenagem,
    lotes: [
      {
        lote: row.lote,
        densidade: row.densidade,
        quantidade: row.saldo_inicial,
        unidade_medida: row.unidade_medida,
        tipo_recebimento: row.tipo_recebimento,
        embalado: row.embalado,
        nota_fiscal: row.nota_fiscal,
      },
    ],
  });
}

const focusRow = estoqueRows.find((r) => Number(r.codigo_estoque) === FOCUS);
if (!focusRow) {
  console.error("Item 652 não encontrado");
  process.exit(1);
}

const item = mapRow(focusRow);
item.quantidade = getEstoqueQuantidade(item);

const [transbordos, saidas, vasilhames, estoqueAllRows] = await Promise.all([
  fetchAll("t_transbordos", "*"),
  fetchAll("t_saidas", "*"),
  fetchAll("t_vasilhames", "*"),
  fetchAll("estoque_produtos", "*", (q) => q.eq("origem", "ARMAZENAGEM")),
]);

let ajustes = [];
try {
  ajustes = await listAllAjustesManuais();
} catch (e) {
  console.warn("ajustes:", e.message);
}

const estoquesAll = estoqueAllRows.map(mapRow);
const saldoCtx = createEstoqueSaldoContext(
  transbordos,
  saidas,
  vasilhames,
  ajustes,
  estoquesAll
);

const qtd = getEstoqueQuantidade(item);
const saidoEmb = calcSaidasEmbalado(item, saidas);
const saidoConv = calcSaidasConvencional(
  item,
  saidas,
  vasilhames,
  transbordos,
  saldoCtx
);
const saidoPatio = calcVasilhamesExpedidosPatio(
  item,
  vasilhames,
  transbordos,
  saidas,
  saldoCtx
);
const saldo = computeEstoqueSaldo(
  item,
  transbordos,
  saidas,
  vasilhames,
  saldoCtx
);

const fifo = listDestinosFifoForEstoque(item, transbordos, saldoCtx);
const hist = listHistoricoTransbordosEncadeados(
  item,
  transbordos,
  vasilhames,
  saldoCtx
);

function present(rows) {
  return rows.map((r) => {
    const ex = quantidadesDestinoParaExibicao(item, r);
    const d = r.rawDestino || {};
    const vas =
      (d.vasilhame_existente_id &&
        vasilhames.find((v) => String(v.id) === String(d.vasilhame_existente_id))) ||
      vasilhames.find(
        (v) =>
          String(v.placa || "").toUpperCase() ===
            String(d.placa || d.tanka_codigo || "").toUpperCase() &&
          String(v.barril || "") === String(d.barril || "")
      );
    return {
      op: r.codigo,
      tipo: r.tipo,
      volume_exib: Number(ex.volumeL) || 0,
      peso_exib: Number(ex.pesoKg) || 0,
      volume_raw: Number(r.volume) || 0,
      destino: {
        tipo: d.tipo_embalagem,
        placa: d.placa || d.tanka_codigo,
        barril: d.barril,
        vasId: d.vasilhame_existente_id,
        vol: d.volume_total || d.volume,
      },
      vas: vas
        ? {
            id: vas.id,
            placa: vas.placa,
            status: vas.status,
            volume: vas.volume,
            expedido: isVasilhameExpedido(vas),
            data_saida: vas.data_saida,
          }
        : null,
    };
  });
}

// Saídas ligadas a este estoque
const saidasLigadas = [];
for (const s of saidas) {
  for (const it of s.itens || []) {
    const ids = [
      it.estoque_id,
      it.entrada_id,
      ...(it.estoque_ids || []),
      ...(it.origens || []).map((o) => o.estoque_id || o.entrada_id),
    ]
      .filter(Boolean)
      .map(String);
    if (!ids.includes(String(item.id))) continue;
    saidasLigadas.push({
      saida: s.codigo,
      status: s.status,
      validado_modulo: s.validado_modulo ?? s.validado,
      itemTipo: it.tipo,
      itemValidado: it.validado,
      qtd: it.quantidade_solicitada,
      vol: it.volume_solicitado,
      peso: it.peso_liquido,
      vasId: it.vasilhame_id,
      estoque_id: it.estoque_id,
      estoque_ids: it.estoque_ids,
      origens: it.origens,
    });
  }
}

const out = {
  generatedAt: new Date().toISOString(),
  item: {
    codigo: item.codigo_estoque,
    id: item.id,
    produto: item.produto_nome,
    quantidade: qtd,
    unidade: item.unidade_medida,
    embalado: item.embalado,
    tipo_recebimento: item.tipo_recebimento,
    nf: item.nota_fiscal,
    db_saldo: focusRow.saldo_atual ?? focusRow.saldo_final,
  },
  breakdown: {
    saidoEmb,
    saidoConv,
    saidoPatio,
    saidoTotal: saidoEmb + saidoConv + saidoPatio,
    saldoCalculado: saldo,
    esperadoSeSoDestinos3000: qtd - 3000,
  },
  fifo: present(fifo),
  hist: present(hist),
  saidasLigadas,
};

const outPath = resolve("scripts/diag-item-652-out.json");
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log("Wrote", outPath);
