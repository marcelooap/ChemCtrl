/**
 * TEG Vibra: os tambores de T511 pertencem ao item 356, enquanto o Saldo
 * Tanque do item 370 recebe T481 e sua fatia de T542.
 *
 * Uso: npx vite-node@3.2.4 src/modules/transbordo/lib/estoqueSaldo.teg370.test.mjs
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

const assert = (await import("node:assert/strict")).default;
const {
  createEstoqueSaldoContext,
  computeEstoqueSaldo,
  computeEstoqueQuantidadesPorLocal,
  getEstoqueQuantidade,
} = await import("./estoqueSaldo.js");

const EST_348 = "b49492ed-e74d-4a7e-b9a2-fcb77bb29a24";
const EST_350 = "aaaaaaaa-3500-4000-8000-000000000350";
const EST_356 = "2da3273b-c93b-45fa-9ef8-e0557b22bba3";
const EST_370 = "1744a30d-46ba-43ea-9056-5ebad1ba2db0";
const EST_639 = "35b72f85-3978-4d38-8f3d-43e659dc7575";

const TANKA_51 = "88017e5c-2825-49ba-a0f3-f5f2a630efb2";

function est({ id, codigo, lote, qtd }) {
  return {
    id,
    codigo_estoque: codigo,
    lote,
    densidade: 1.12,
    saldo_inicial: qtd,
    quantidade: qtd,
    unidade_medida: "L",
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    tipo_recebimento: "granel",
    lotes: [
      {
        lote,
        densidade: 1.12,
        quantidade: qtd,
        unidade_medida: "L",
        tipo_recebimento: "granel",
      },
    ],
  };
}

const estoques = [
  est({ id: EST_348, codigo: 348, lote: "F-210426080621", qtd: 1714 }),
  est({ id: EST_350, codigo: 350, lote: "F-210926101311", qtd: 11500 }),
  est({ id: EST_356, codigo: 356, lote: "F-210926101311", qtd: 12931 }),
  est({ id: EST_370, codigo: 370, lote: "F-210926102410", qtd: 28964 }),
  est({ id: EST_639, codigo: 639, lote: "BP26-00585", qtd: 42.742 }),
].sort((a, b) => a.codigo_estoque - b.codigo_estoque);

const transbordos = [
  {
    id: "t174",
    codigo_transbordo: "T174",
    data: "2026-10-26",
    created_at: "2026-10-26T14:01:14.000Z",
    densidade: 1.12,
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "entrada",
        lote: "F-210926101311",
        volume_retirado: 12931,
        entrada_id: EST_356,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        placa: "TANKA 51",
        volume: 12931,
        volume_total: 12931,
      },
    ],
  },
  {
    id: "t182",
    codigo_transbordo: "T182",
    data: "2026-10-26",
    created_at: "2026-10-26T19:20:41.000Z",
    densidade: 1.12,
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "entrada",
        lote: "F-210926102410",
        volume_retirado: 28964,
        entrada_id: EST_370,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        placa: "TANKA 51",
        volume: 13756.258,
        volume_total: 13756.258,
      },
      {
        tipo_embalagem: "Tankagem",
        tanka_codigo: "TANKA 50",
        placa: "TANKA 50",
        volume: 15207.742,
        volume_total: 15207.742,
      },
    ],
  },
  {
    id: "t467",
    codigo_transbordo: "T467",
    data: "2026-11-24",
    created_at: "2026-11-24T14:36:04.000Z",
    densidade: 1.12,
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "entrada",
        lote: "BP26-00585",
        volume_retirado: 42.742,
        entrada_id: EST_639,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        placa: "TANKA 51",
        volume: 42.742,
        volume_total: 42.742,
      },
    ],
  },
  {
    id: "t481",
    codigo_transbordo: "T481",
    data: "2026-11-25",
    created_at: "2026-11-25T12:26:28.000Z",
    densidade: 1.12,
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "tanka",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        lote: "F-210926102410",
        volume_retirado: 13286,
        entrada_id: TANKA_51,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "13543-5",
        lote: "F-210926102410",
        volume: 3286,
        volume_total: 3286,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "05209-4",
        lote: "F-210926102410",
        volume: 5000,
        volume_total: 5000,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "09409-4",
        lote: "F-210926102410",
        volume: 5000,
        volume_total: 5000,
      },
    ],
  },
  {
    id: "t511",
    codigo_transbordo: "T511",
    data: "2026-11-27",
    created_at: "2026-11-27T13:18:14.000Z",
    densidade: 1.12,
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "tanka",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        lote: "F-210926101311",
        volume_retirado: 7400,
        entrada_id: TANKA_51,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Tambor 200 L",
        lote: "F-210926101311",
        volume: 7400,
        volume_total: 7400,
        quantidade_embalagens: 37,
      },
    ],
  },
  {
    id: "t542",
    codigo_transbordo: "T542",
    data: "2026-12-01",
    created_at: "2026-12-02T12:17:33.000Z",
    densidade: 1.12,
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "tanka",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        lote: "F-210926101311",
        volume_retirado: 4031,
        entrada_id: TANKA_51,
      },
      {
        tipo_origem: "tanka",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        lote: "F-210926102410",
        volume_retirado: 470.258,
        entrada_id: TANKA_51,
      },
      {
        tipo_origem: "tanka",
        tanka_id: TANKA_51,
        tanka_codigo: "TANKA 51",
        lote: "BP26-00585",
        volume_retirado: 42.742,
        entrada_id: TANKA_51,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "10764-5",
        lote: "F-210926101311",
        volume: 4544,
        volume_total: 4544,
      },
    ],
  },
];

const vasilhames = [
  {
    id: "v-05209",
    placa: "05209-4",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 5600,
    lote: "F-210926102410",
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 1.12,
    numero_op: "T481",
    composicao: [
      { estoque_id: null, lote: "F-210926102410", quantidade_l: 5000 },
    ],
  },
  {
    id: "v-09409",
    placa: "09409-4",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 5600,
    lote: "F-210926102410",
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 1.12,
    numero_op: "T481",
    composicao: [
      { estoque_id: null, lote: "F-210926102410", quantidade_l: 5000 },
    ],
  },
  {
    id: "v-13543",
    placa: "13543-5",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 5600,
    lote: "F-210926102410",
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 1.12,
    numero_op: "T481",
    composicao: [
      {
        estoque_id: EST_348,
        entrada_id: EST_348,
        lote: "F-210426080621",
        quantidade_l: 1714,
      },
      { estoque_id: null, lote: "F-210926102410", quantidade_l: 3286 },
    ],
  },
  {
    id: "v-10764",
    placa: "10764-5",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 4544,
    peso_liquido: 5089.28,
    lote: "F-210926101311",
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 1.12,
    numero_op: "T542",
    composicao: [
      { estoque_id: null, lote: "F-210926101311", quantidade_l: 4031 },
      { estoque_id: null, lote: "F-210926102410", quantidade_l: 470.258 },
      { estoque_id: null, lote: "BP26-00585", quantidade_l: 42.742 },
    ],
  },
  {
    id: "v-tambor",
    placa: "37 x Tambores 200 L",
    tipo: "Tambor 200 L",
    status: "No Pátio",
    volume: 7400,
    peso_liquido: 8288,
    lote: "F-210926101311",
    produto_nome: "TRIETILENOGLICOL",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 1.12,
    numero_op: "T511",
    transbordo_id: "t511",
    destino_index: 0,
    composicao: [
      { estoque_id: null, lote: "F-210926101311", quantidade_l: 7400 },
    ],
  },
];

const ctx = createEstoqueSaldoContext(transbordos, [], vasilhames, [], estoques);
assert.deepEqual(
  [...(ctx.tankaFifoSharesByVasilhameId.get("v-tambor") || [])],
  [[EST_356, 7400]],
  "o destino unitário sem placa no OP é vinculado ao vasilhame pelo índice"
);
ctx.claimedLitersByVasilhameId.clear();
ctx.claimedLitersByVasilhameLote.clear();

const results = [];
for (const e of estoques) {
  const q = getEstoqueQuantidade(e);
  const item = { ...e, quantidade: q, unidade_medida: "L" };
  const saldo = computeEstoqueSaldo(item, transbordos, [], vasilhames, ctx);
  const locais = computeEstoqueQuantidadesPorLocal(item, {
    transbordos,
    vasilhames,
    saidas: [],
    saldo,
    saldoCtx: ctx,
  });
  results.push({
    codigo: e.codigo_estoque,
    lote: e.lote,
    saldo,
    tanque: locais.vasilhames,
    tanka: locais.tankas,
    embalado: locais.patio,
    total: locais.total,
  });
}

const r350 = results.find((r) => r.codigo === 350);
const r356 = results.find((r) => r.codigo === 356);
assert.equal(r356.embalado, 7400, "356 recebe os 37 tambores de T511");
assert.equal(r350.embalado, 0, "350 não recebe o volume de T511, mesmo com o mesmo lote");
assert.equal(r350.tanque, 0, "350 não recebe a fatia de T542 registrada para 356");
assert.equal(r356.tanque, 4031, "356 recebe apenas sua fatia do tanque de T542");

const r370 = results.find((r) => r.codigo === 370);
assert.ok(r370, "item 370 presente");
assert.ok(
  Math.abs(r370.tanque - 13756.258) < 0.05,
  `370 Saldo Tanque deve ser 13756,258 (T481 13286 + T542 470,258); veio ${r370.tanque}`
);

const r348 = results.find((r) => r.codigo === 348);
assert.ok(
  Math.abs(r348.tanque - 1714) < 0.05,
  `348 mantém fatia stamp em 13543-5; veio ${r348.tanque}`
);

console.log("estoqueSaldo.teg370.test.mjs: OK", {
  embalado356: r356.embalado,
  tanque370: r370.tanque,
  tanque356: r356.tanque,
  tanque348: r348.tanque,
});
process.exit(0);
