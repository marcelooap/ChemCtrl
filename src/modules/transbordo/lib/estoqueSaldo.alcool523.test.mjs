/**
 * ALCOOL ANIDRO 523/571: histórico de embalagem não pode dobrar volume quando
 * o OP tem 2 origens tanka, nem colidir fatias FIFO da mesma placa.
 *
 * Cenário reduzido de T373 → T425 (mesma placa em 2 linhas) → T512.
 *
 * Uso: npx vite-node@3.2.4 src/modules/transbordo/lib/estoqueSaldo.alcool523.test.mjs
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
  listHistoricoTransbordosEncadeados,
  listDestinosFifoForEstoque,
  computeEstoqueQuantidadesPorLocal,
  computeEstoqueSaldo,
} = await import("./estoqueSaldo.js");
const {
  computeTankaFifoVasilhameShares,
  tankaFifoDestinoShareKey,
} = await import("./tankaVolume.js");

const EST_523 = "9c4e5bad-1184-44b3-bdfe-64a570b75596";
const EST_571 = "0d9658a1-97bd-48fb-a236-df511131b352";
const TANKA_14 = "tanka-14-id";
const TANKA_15 = "tanka-15-id";

function est(id, codigo, lote, qtd) {
  return {
    id,
    codigo_estoque: codigo,
    lote,
    densidade: 0.7909,
    saldo_inicial: qtd,
    quantidade: qtd,
    unidade_medida: "L",
    produto_nome: "ALCOOL ANIDRO",
    produto_codigo: "1003687",
    cliente_nome: "VIBRA ENERGIA",
    tipo_recebimento: "granel",
    lotes: [
      {
        lote,
        densidade: 0.7909,
        quantidade: qtd,
        unidade_medida: "L",
        tipo_recebimento: "granel",
      },
    ],
  };
}

const estoques = [
  est(EST_523, 523, "50003045856", 44730),
  est(EST_571, 571, "050003050191", 44405),
];

const transbordos = [
  {
    id: "t373",
    codigo_transbordo: "T373",
    data: "2026-01-10",
    created_at: "2026-01-10T10:00:00.000Z",
    densidade: 0.7909,
    produto_nome: "ALCOOL ANIDRO",
    origens: [
      {
        tipo_origem: "entrada",
        entrada_id: EST_523,
        volume_retirado: 44730,
        lote: "50003045856",
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_14,
        tanka_codigo: "TANKA 14",
        volume: 25239,
        volume_total: 25239,
      },
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_15,
        tanka_codigo: "TANKA 15",
        volume: 19491,
        volume_total: 19491,
      },
    ],
  },
  {
    id: "t425",
    codigo_transbordo: "T425",
    data: "2026-01-20",
    created_at: "2026-01-20T10:00:00.000Z",
    densidade: 0.7909,
    produto_nome: "ALCOOL ANIDRO",
    origens: [
      {
        tipo_origem: "tanka",
        entrada_id: TANKA_15,
        tanka_id: TANKA_15,
        tanka_codigo: "TANKA 15",
        volume_retirado: 13172,
        lote: "50003045856",
      },
      {
        tipo_origem: "tanka",
        entrada_id: TANKA_14,
        tanka_id: TANKA_14,
        tanka_codigo: "TANKA 14",
        volume_retirado: 11828,
        lote: "50003045856",
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "10800-9",
        volume: 5000,
        volume_total: 5000,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "108150502",
        volume: 5000,
        volume_total: 5000,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "1210142010",
        volume: 3172,
        volume_total: 3172,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "1210142010",
        volume: 1828,
        volume_total: 1828,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "13215-4",
        volume: 5000,
        volume_total: 5000,
      },
      {
        tipo_embalagem: "Vasilhame",
        placa: "17656-9",
        volume: 5000,
        volume_total: 5000,
      },
    ],
  },
];

const vasilhames = [
  {
    id: "v-10800",
    placa: "10800-9",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 3955,
    lote: "50003045856",
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 0.7909,
    composicao: [{ lote: "50003045856", quantidade_l: 5000 }],
    numero_op: "T425",
  },
  {
    id: "v-108150502",
    placa: "108150502",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 3955,
    lote: "50003045856",
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 0.7909,
    composicao: [{ lote: "50003045856", quantidade_l: 5000 }],
    numero_op: "T425",
  },
  {
    id: "v-1210142010",
    placa: "1210142010",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 3955,
    lote: "50003045856",
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 0.7909,
    composicao: [{ lote: "50003045856", quantidade_l: 5000 }],
    numero_op: "T425",
  },
  {
    id: "v-13215",
    placa: "13215-4",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 3955,
    lote: "50003045856",
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 0.7909,
    composicao: [{ lote: "50003045856", quantidade_l: 5000 }],
    numero_op: "T425",
  },
  {
    id: "v-17656",
    placa: "17656-9",
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: 5000,
    peso_liquido: 3955,
    lote: "50003045856",
    produto_nome: "ALCOOL ANIDRO",
    cliente_nome: "VIBRA ENERGIA",
    densidade: 0.7909,
    composicao: [{ lote: "50003045856", quantidade_l: 5000 }],
    numero_op: "T425",
  },
];

const shares = computeTankaFifoVasilhameShares(transbordos);
const t425 = transbordos[1];
const keyDupA = tankaFifoDestinoShareKey(t425.id, t425.destinos[2], 2);
const keyDupB = tankaFifoDestinoShareKey(t425.id, t425.destinos[3], 3);
assert.notEqual(keyDupA, keyDupB, "mesma placa em linhas distintas → chaves distintas");
assert.equal(shares.get(keyDupA)?.get(EST_523), 3172);
assert.equal(shares.get(keyDupB)?.get(EST_523), 1828);

const ctx = createEstoqueSaldoContext(transbordos, [], vasilhames, [], estoques);
const item523 = estoques[0];

const fifo = listDestinosFifoForEstoque(item523, transbordos, ctx);
assert.equal(
  fifo.reduce((s, r) => s + (Number(r.volume) || 0), 0),
  44730
);

const hist = listHistoricoTransbordosEncadeados(
  item523,
  transbordos,
  vasilhames,
  ctx
);
const histTotal = hist.reduce((s, r) => s + (Number(r.volume) || 0), 0);
assert.equal(hist.length, 6, `esperado 6 destinos T425, veio ${hist.length}`);
assert.equal(
  histTotal,
  25000,
  `histórico deve somar 25.000 L (não dobrar), veio ${histTotal}`
);

for (const row of hist) {
  const destVol = Number(row.rawDestino?.volume_total || row.rawDestino?.volume) || 0;
  assert.ok(
    Number(row.volume) <= destVol + 0.001,
    `volume hist ${row.volume} > destino ${destVol} (${row.destino})`
  );
}

const saldo = computeEstoqueSaldo(item523, transbordos, [], vasilhames, ctx);
const locais = computeEstoqueQuantidadesPorLocal(item523, {
  transbordos,
  vasilhames,
  saidas: [],
  saldo,
  saldoCtx: ctx,
});

assert.equal(locais.vasilhames, 25000, `Saldo Tanque esperado 25000, veio ${locais.vasilhames}`);
assert.ok(
  (locais.tankas || 0) >= 0,
  "Saldo Tanka não pode ser negativo"
);

console.log("ok - alcool 523 historico sem double-count / placa duplicada");
console.log({
  histTotal,
  histRows: hist.map((r) => ({
    placa: r.rawDestino?.placa,
    vol: r.volume,
  })),
  locais,
  saldo,
});
