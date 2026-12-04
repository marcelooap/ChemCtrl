/**
 * Regressão IDOS 143 AGA id 652:
 * Destinos T522 = 2×1.500 L expedidos → saldo 2.000 L (de 5.000).
 * Não pode debitar 4.500 quando a mesma placa (13062-3) aparece em
 * S354 (válida) e S020 (legado apontando o mesmo vasilhame_id).
 *
 * Uso: npx vite-node@3.2.4 src/modules/transbordo/lib/estoqueSaldo.idos652.test.mjs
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

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const {
  computeEstoqueSaldo,
  calcSaidasConvencional,
  createEstoqueSaldoContext,
} = await import("./estoqueSaldo.js");

const EST_ID = "est-652-idos";
const VAS_A = "vas-04987-7";
const VAS_B = "vas-13062-3";

const estoqueItem = {
  id: EST_ID,
  codigo_estoque: 652,
  produto_nome: "IDOS 143 AGA",
  produto_codigo: "10090",
  quantidade: 5000,
  saldo_inicial: 5000,
  unidade_medida: "L",
  densidade: 1.07,
  embalado: true,
  tipo_recebimento: "embalado",
  lote: "OS-2023-26",
  lotes: [
    {
      lote: "OS-2023-26",
      densidade: 1.07,
      quantidade: 5000,
      unidade_medida: "L",
      embalado: true,
      tipo_recebimento: "embalado",
    },
  ],
};

const vasilhames = [
  {
    id: VAS_A,
    placa: "04987-7",
    status: "Expedido",
    volume: 1500,
    peso_liquido: 1605,
    data_saida: "2026-12-01",
    numero_op: "T522",
    tipo: "Vasilhame",
    composicao: [
      {
        estoque_id: EST_ID,
        entrada_id: EST_ID,
        quantidade_l: 1500,
        quantidade_kg: 1605,
        lote: "OS-2023-26",
        transbordo_codigo: "T522",
      },
    ],
  },
  {
    id: VAS_B,
    placa: "13062-3",
    status: "Expedido",
    volume: 1500,
    peso_liquido: 1605,
    data_saida: "2026-12-01",
    numero_op: "T522",
    tipo: "Vasilhame",
    composicao: [
      {
        estoque_id: EST_ID,
        entrada_id: EST_ID,
        quantidade_l: 1500,
        quantidade_kg: 1605,
        lote: "OS-2023-26",
        transbordo_codigo: "T522",
      },
    ],
  },
];

const transbordos = [
  {
    id: "t522",
    codigo: "T522",
    data: "2026-11-30",
    status: "Validado",
    origens: [
      {
        estoque_id: EST_ID,
        entrada_id: EST_ID,
        volume_retirado: 3000,
        tipo: "embalado",
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "04987-7",
        volume_total: 1500,
        volume: 1500,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "13062-3",
        volume_total: 1500,
        volume: 1500,
      },
    ],
  },
];

/** S354 (correta) + S020 legado no mesmo vas B — bug histórico. */
const saidas = [
  {
    id: "s354",
    codigo: "S354",
    status: "enviado_fiscal",
    validado: true,
    origem: "transbordo",
    itens: [
      {
        tipo: "convencional",
        validado: true,
        vasilhame_id: VAS_A,
        volume_solicitado: 1500,
        quantidade_solicitada: 1605,
      },
      {
        tipo: "convencional",
        validado: true,
        vasilhame_id: VAS_B,
        volume_solicitado: 1500,
        quantidade_solicitada: 1605,
      },
    ],
  },
  {
    id: "s020",
    codigo: "S020",
    status: "enviado_fiscal",
    validado: true,
    origem: "transbordo",
    itens: [
      {
        tipo: "convencional",
        validado: true,
        vasilhame_id: VAS_B, // mesmo id — não pode somar de novo
        volume_solicitado: 1500,
        quantidade_solicitada: 1605,
      },
    ],
  },
];

const ctx = createEstoqueSaldoContext(
  transbordos,
  saidas,
  vasilhames,
  [],
  [estoqueItem]
);

const saidoConv = calcSaidasConvencional(
  estoqueItem,
  saidas,
  vasilhames,
  transbordos,
  ctx
);
assert(
  Math.abs(saidoConv - 3000) < 0.01,
  `calcSaidasConvencional: esperado 3000, veio ${saidoConv}`
);

const saldo = computeEstoqueSaldo(
  estoqueItem,
  transbordos,
  saidas,
  vasilhames,
  ctx
);
assert(
  Math.abs(saldo - 2000) < 0.01,
  `saldo atual: esperado 2000, veio ${saldo}`
);

// Parciais legítimas no mesmo tanque ainda somam até o teto
{
  const saidasParciais = [
    {
      id: "s1",
      codigo: "S1",
      status: "enviado_fiscal",
      validado: true,
      origem: "transbordo",
      itens: [
        {
          tipo: "convencional",
          validado: true,
          vasilhame_id: VAS_A,
          volume_solicitado: 500,
          quantidade_solicitada: 535,
        },
      ],
    },
    {
      id: "s2",
      codigo: "S2",
      status: "enviado_fiscal",
      validado: true,
      origem: "transbordo",
      itens: [
        {
          tipo: "convencional",
          validado: true,
          vasilhame_id: VAS_A,
          volume_solicitado: 1000,
          quantidade_solicitada: 1070,
        },
      ],
    },
  ];
  const saidasSoA = [...saidasParciais];
  const convParcial = calcSaidasConvencional(
    estoqueItem,
    saidasSoA,
    vasilhames,
    transbordos,
    createEstoqueSaldoContext(transbordos, saidasSoA, vasilhames, [], [
      estoqueItem,
    ])
  );
  assert(
    Math.abs(convParcial - 1500) < 0.01,
    `parciais no mesmo tanque: esperado 1500, veio ${convParcial}`
  );
}

console.log("ok: estoqueSaldo.idos652 — saldo 2000 L sem double-count S020/S354");
