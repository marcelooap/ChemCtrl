import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

/**
 * Detalha contribuições de calcSaidasConvencional no item 652.
 * Uso: npx vite-node@3.2.4 scripts/diag-item-652-conv.mjs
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
  hydrateEstoqueFiscal,
  getEstoqueWeightsForVasilhame,
  calcSaidasConvencional,
  createEstoqueSaldoContext,
  isVasilhameExpedido,
} = await import("../src/modules/transbordo/lib/estoqueSaldo.js");
const { isSaidaValidadaNoModulo, ORIGEM_TRANSBORDO } = await import(
  "../src/modules/transbordo/lib/saidaStatus.js"
).catch(async () => {
  // fallbacks de path
  try {
    return await import("../src/modules/transbordo/lib/saidaValidacao.js");
  } catch {
    return await import("../src/shared/lib/saidaStatus.js").catch(() => ({}));
  }
});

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
  for (let o = 0; o < 50000; o += 1000) {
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

const [estoqueRows, transbordos, saidas, vasilhames] = await Promise.all([
  fetchAll("estoque_produtos", "*"),
  fetchAll("t_transbordos", "*"),
  fetchAll("t_saidas", "*"),
  fetchAll("t_vasilhames", "*"),
]);

const focus = estoqueRows.find((r) => Number(r.codigo_estoque) === 652);
const sister = estoqueRows.find((r) => Number(r.codigo_estoque) === 651);
const item = hydrateEstoqueFiscal({
  id: focus.legacy_estoque_id || focus.id,
  codigo_estoque: focus.codigo_estoque,
  produto_nome: focus.produto_nome,
  produto_codigo: focus.produto_codigo,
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
});

const details = [];
let total = 0;
let skippedValidation = 0;
let skippedPatio = 0;
let skippedWeight = 0;

for (const saida of saidas) {
  const validada =
    typeof isSaidaValidadaNoModulo === "function"
      ? isSaidaValidadaNoModulo(saida, ORIGEM_TRANSBORDO)
      : true;
  for (const it of saida.itens || []) {
    if (it.validado === false) continue;
    if (it.tipo !== "convencional" || !it.vasilhame_id) continue;
    const v = vasilhames.find((x) => String(x.id) === String(it.vasilhame_id));
    if (!v) continue;

    const weights = getEstoqueWeightsForVasilhame(v, transbordos, item);
    let w = Number(weights.get(item.id)) || 0;
    if (!(w > 0)) {
      for (const [k, weight] of weights) {
        if (String(k) === String(item.id)) {
          w = Number(weight) || 0;
          break;
        }
      }
    }
    if (!(w > 0)) {
      skippedWeight += 1;
      continue;
    }

    if (!validada) {
      skippedValidation += 1;
      details.push({
        skip: "not_validada",
        saida: saida.codigo,
        placa: v.placa,
        w,
      });
      continue;
    }

    const aindaNoPatio =
      (v.status || "No Pátio") === "No Pátio" &&
      (v.data_saida == null || String(v.data_saida).trim() === "") &&
      ((Number(v.volume) || 0) > 0 || (Number(v.peso_liquido) || 0) > 0);
    if (aindaNoPatio) {
      skippedPatio += 1;
      details.push({
        skip: "ainda_no_patio",
        saida: saida.codigo,
        placa: v.placa,
        w,
      });
      continue;
    }

    const qtd =
      Number(it.volume_solicitado) || Number(it.quantidade_solicitada) || 0;
    const contrib = qtd * w;
    total += contrib;
    details.push({
      saida: saida.codigo,
      status: saida.status,
      validado: saida.validado,
      validado_modulo: saida.validado_modulo,
      itemValidado: it.validado,
      vasId: it.vasilhame_id,
      placa: v.placa,
      vasStatus: v.status,
      vasVol: v.volume,
      data_saida: v.data_saida,
      numero_op: v.numero_op,
      volSol: it.volume_solicitado,
      qtdSol: it.quantidade_solicitada,
      w,
      contrib,
      weights: [...weights.entries()].map(([k, val]) => ({
        id: String(k),
        w: val,
      })),
      composicao: (v.composicao || []).map((c) => ({
        estoque_id: c.estoque_id,
        entrada_id: c.entrada_id,
        qL: c.quantidade_l,
        qKg: c.quantidade_kg,
        lote: c.lote,
        op: c.transbordo_codigo,
      })),
    });
  }
}

// T522 destinos + vasilhames 04987-7 / 13062-3
const t522 = transbordos.find((t) => t.codigo === "T522");
const vasFocus = vasilhames.filter(
  (v) =>
    String(v.placa || "").toUpperCase() === "04987-7" ||
    String(v.placa || "").toUpperCase() === "13062-3"
);

const saldoCtx = createEstoqueSaldoContext(
  transbordos,
  saidas,
  vasilhames,
  [],
  [
    item,
    sister
      ? hydrateEstoqueFiscal({
          id: sister.legacy_estoque_id || sister.id,
          codigo_estoque: sister.codigo_estoque,
          produto_nome: sister.produto_nome,
          produto_codigo: sister.produto_codigo,
          lote: sister.lote,
          densidade: sister.densidade,
          saldo_inicial: sister.saldo_inicial,
          quantidade: sister.saldo_inicial,
          unidade_medida: sister.unidade_medida,
          embalado: sister.embalado,
          tipo_recebimento: sister.tipo_recebimento,
          lotes: [
            {
              lote: sister.lote,
              quantidade: sister.saldo_inicial,
              unidade_medida: sister.unidade_medida,
              embalado: sister.embalado,
              tipo_recebimento: sister.tipo_recebimento,
            },
          ],
        })
      : null,
  ].filter(Boolean)
);

const out = {
  total,
  calcSaidasConvencional: calcSaidasConvencional(
    item,
    saidas,
    vasilhames,
    transbordos,
    saldoCtx
  ),
  skippedValidation,
  skippedPatio,
  skippedWeight,
  details,
  sister: sister
    ? {
        codigo: sister.codigo_estoque,
        id: sister.legacy_estoque_id || sister.id,
        qtd: sister.saldo_inicial,
        saldo: sister.saldo_atual ?? sister.saldo_final,
        lote: sister.lote,
        nf: sister.nota_fiscal,
      }
    : null,
  t522: t522
    ? {
        id: t522.id,
        codigo: t522.codigo,
        data: t522.data,
        status: t522.status,
        origens: (t522.origens || []).map((o) => ({
          estoque_id: o.estoque_id,
          entrada_id: o.entrada_id,
          volume: o.volume_retirado ?? o.volume,
          tipo: o.tipo,
          placa: o.placa,
        })),
        destinos: (t522.destinos || []).map((d) => ({
          tipo: d.tipo_embalagem,
          placa: d.placa,
          vol: d.volume_total || d.volume,
          vasId: d.vasilhame_existente_id,
        })),
      }
    : null,
  vasFocus: vasFocus.map((v) => ({
    id: v.id,
    placa: v.placa,
    status: v.status,
    volume: v.volume,
    data_saida: v.data_saida,
    numero_op: v.numero_op,
    produto: v.produto_nome,
    lote: v.lote,
    composicao: v.composicao,
    expedido: isVasilhameExpedido(v),
  })),
};

writeFileSync(
  resolve("scripts/diag-item-652-conv-out.json"),
  JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out, null, 2));
