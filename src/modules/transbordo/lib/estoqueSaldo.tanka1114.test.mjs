/**
 * ALCOOL ANIDRO 1114 / T732: o residual físico da tanka desta entrada não
 * pode ser descartado quando os tanques No Pátio esgotam o orçamento do livro.
 *
 * Uso: npx vite-node@3.2.4 src/modules/transbordo/lib/estoqueSaldo.tanka1114.test.mjs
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
const { createEstoqueSaldoContext, computeEstoqueQuantidadesPorLocal } =
  await import("./estoqueSaldo.js");

const EST = "23fc322e-5f82-48c5-bd56-c3f6799af38a";
const TANKA_14 = "tanka-14-id";
const LOTE = "050003067015";

const item = {
  id: EST,
  codigo_estoque: 1114,
  lote: LOTE,
  densidade: 0.791,
  saldo_inicial: 44573,
  quantidade: 44573,
  unidade_medida: "L",
  produto_nome: "ALCOOL ANIDRO",
  produto_codigo: "1003687",
  cliente_nome: "VIBRA ENERGIA",
  tipo_recebimento: "granel",
  lotes: [
    {
      lote: LOTE,
      densidade: 0.791,
      quantidade: 44573,
      unidade_medida: "L",
      tipo_recebimento: "granel",
    },
  ],
};

const placas = [
  "075500503",
  "1311232019",
  "10961-2",
  "1210132015",
  "06855-5",
  "17528-9",
  "129502014",
  "118750502",
];

function vasilhame(placa, extra = {}) {
  return {
    id: `v-${placa}`,
    placa,
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 3955,
    lote: LOTE,
    produto_nome: "ALCOOL ANIDRO",
    produto_codigo: "1003687",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 0.791,
    composicao: [{ lote: LOTE, quantidade_l: 5000, estoque_id: EST }],
    numero_op: "T732",
    transbordo_id: "t732",
    ...extra,
  };
}

const transbordos = [
  {
    id: "t732",
    codigo_transbordo: "T732",
    data: "2026-12-22",
    created_at: "2026-12-22T10:00:00.000Z",
    densidade: 0.791,
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "entrada",
        entrada_id: EST,
        volume_retirado: 44573,
        lote: LOTE,
      },
    ],
    destinos: [
      ...placas.map((placa) => ({
        tipo_embalagem: "Vasilhame",
        placa,
        volume: 5000,
        volume_total: 5000,
        lote: LOTE,
      })),
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_14,
        tanka_codigo: "TANKA 14",
        volume: 4573,
        volume_total: 4573,
        lote: LOTE,
      },
    ],
  },
  {
    id: "t740",
    codigo_transbordo: "T740",
    data: "2026-12-22",
    created_at: "2026-12-22T15:00:00.000Z",
    densidade: 0.791,
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    origens: [
      {
        tipo_origem: "vasilhame",
        entrada_id: "v-129502014",
        volume_retirado: 5000,
        lote: LOTE,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "11598-9",
        volume: 5000,
        volume_total: 5000,
        lote: LOTE,
      },
    ],
  },
];

const vasilhames = [
  ...placas.map((placa) =>
    placa === "129502014"
      ? vasilhame(placa, { status: "Expedido", data_saida: "2026-12-22" })
      : vasilhame(placa)
  ),
  vasilhame("11598-9", {
    numero_op: "T740",
    transbordo_id: "t740",
    composicao: [
      {
        lote: LOTE,
        quantidade_l: 5000,
        estoque_id: "v-129502014",
        entrada_id: "v-129502014",
        transbordo_codigo: "T740",
      },
    ],
  }),
];

const ctx = createEstoqueSaldoContext(transbordos, [], vasilhames, [], [item]);
const locais = computeEstoqueQuantidadesPorLocal(item, {
  transbordos,
  vasilhames,
  saidas: [],
  saldo: 39573,
  saldoCtx: ctx,
});

assert.equal(locais.vasilhames, 40000, `Saldo Tanque esperado 40000, veio ${locais.vasilhames}`);
assert.equal(locais.tankas, 4573, `Saldo Tanka esperado 4573, veio ${locais.tankas}`);
assert.equal(locais.total, 44573, `Saldo Atual esperado 44573, veio ${locais.total}`);

console.log("ok - 1114 saldo tanka", locais);

// Registro Tankagem sem placa já contado no pátio não pode somar de novo.
{
  const estId = "est-1043";
  const tankaId = "tanka-12-id";
  const lote = "OF-1555-26";
  const e = {
    ...item,
    id: estId,
    codigo_estoque: 1043,
    lote,
    saldo_inicial: 22653,
    quantidade: 22653,
    produto_nome: "BACTIREP 50 QT",
    produto_codigo: "10012",
    cliente_nome: "REP BRASIL",
    lotes: [{ ...item.lotes[0], lote, quantidade: 22653 }],
  };
  const tbs = [
    {
      id: "t656",
      codigo_transbordo: "T656",
      data: "2026-12-14",
      created_at: "2026-12-14T12:00:00.000Z",
      densidade: 0.98,
      produto_nome: "BACTIREP 50 QT",
      cliente_nome: "REP BRASIL",
      origens: [
        {
          tipo_origem: "entrada",
          entrada_id: estId,
          volume_retirado: 22653,
          lote,
        },
      ],
      destinos: [
        {
          tipo_embalagem: "Tankagem",
          tanka_id: tankaId,
          tanka_codigo: "TANKA 12",
          volume: 22653,
          volume_total: 22653,
          lote,
        },
      ],
    },
  ];
  const vs = [
    {
      id: "v-tanka-12",
      placa: null,
      tipo: "Tankagem",
      status: "No Pátio",
      volume: 22653,
      lote,
      produto_nome: "BACTIREP 50 QT",
      produto_codigo: "10012",
      cliente_nome: "REP BRASIL",
      densidade: 0.98,
      composicao: [],
      numero_op: "T656",
      transbordo_id: "t656",
    },
  ];
  const c = createEstoqueSaldoContext(tbs, [], vs, [], [e]);
  const l = computeEstoqueQuantidadesPorLocal(e, {
    transbordos: tbs,
    vasilhames: vs,
    saidas: [],
    saldo: 8153,
    saldoCtx: c,
  });
  assert.equal(l.tankas, 8153, `Saldo Tanka 1043 esperado 8153, veio ${l.tankas}`);
  console.log("ok - tanka via vasilhame sem duplicar", l);
}
