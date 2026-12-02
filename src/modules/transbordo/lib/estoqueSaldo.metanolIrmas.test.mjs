/**
 * Regressão METANOL Vibra: entradas irmãs do mesmo lote não podem
 * redistribuir o pátio drenado da tanka da irmã mais nova.
 *
 * Cenário (prints Estoque E718/E677):
 * - 630 (antiga) e 678 (nova) compartilham lote PA26-00936.001
 * - 678 enche TANKA 19 + TANKA 17
 * - T550 drena TANKA 19 → vasilhames No Pátio
 * - Antes: 630 reivindicava ~10.080 kg via composição/lote e 678 ficava
 *   com Tanque 6.947 enquanto o detalhe mostrava 17.028 No Pátio
 * - Depois: FIFO tanka atribui o pátio inteiro a 678
 *
 * Executar: npx vite-node src/modules/transbordo/lib/estoqueSaldo.metanolIrmas.test.mjs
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
  createEstoqueSaldoContext,
  computeEstoqueSaldo,
  computeEstoqueQuantidadesPorLocal,
  listHistoricoTransbordosEncadeados,
} = await import("./estoqueSaldo.js");

const DENS = 0.792;
const LOTE = "PA26-00936.001";
const ID_630 = "est-630";
const ID_662 = "est-662";
const ID_678 = "est-678";
const ID_TANKA19 = "tanka-19";
const ID_TANKA17 = "tanka-17";

const baseEstoque = {
  unidade_medida: "kg",
  densidade: DENS,
  tipo_recebimento: "granel",
  embalado: false,
  produto_nome: "METANOL",
  produto_codigo: "1024570",
  cliente_nome: "VIBRA ENERGIA",
  lote: LOTE,
};

const estoque630 = {
  ...baseEstoque,
  id: ID_630,
  codigo_estoque: 630,
  quantidade: 37800,
  saldo_inicial: 37800,
  lotes: [
    {
      lote: LOTE,
      densidade: DENS,
      quantidade: 37800,
      unidade_medida: "kg",
      tipo_recebimento: "granel",
    },
  ],
};

const estoque662 = {
  ...baseEstoque,
  id: ID_662,
  codigo_estoque: 662,
  quantidade: 1094,
  saldo_inicial: 1094,
  lotes: [
    {
      lote: LOTE,
      densidade: DENS,
      quantidade: 1094,
      unidade_medida: "kg",
      tipo_recebimento: "granel",
    },
  ],
};

const estoque678 = {
  ...baseEstoque,
  id: ID_678,
  codigo_estoque: 678,
  quantidade: 37940,
  saldo_inicial: 37940,
  lotes: [
    {
      lote: LOTE,
      densidade: DENS,
      quantidade: 37940,
      unidade_medida: "kg",
      tipo_recebimento: "granel",
    },
  ],
};

/** 5 tanques No Pátio drenados de TANKA 19 (21.500 L / 17.028 kg). */
const patioVolumesL = [1500, 5000, 5000, 5000, 5000];
const patioVasilhames = patioVolumesL.map((vol, i) => {
  const kg = Math.round(vol * DENS * 1000) / 1000;
  return {
    id: `vas-t550-${i}`,
    placa: `patio-${i}`,
    tipo: "Vasilhame",
    status: "No Pátio",
    volume: vol,
    peso_liquido: kg,
    densidade: DENS,
    lote: LOTE,
    produto_nome: "METANOL",
    produto_codigo: "1024570",
    cliente_nome: "VIBRA ENERGIA",
    numero_op: "T550",
    transbordo_id: "op-t550",
    composicao: [
      {
        lote: LOTE,
        // Stamp de tanka (legado origem tanka) — sem estoque_id real.
        estoque_id: ID_TANKA19,
        entrada_id: ID_TANKA19,
        quantidade_l: vol,
        quantidade_kg: kg,
        transbordo_codigo: "T550",
      },
    ],
  };
});

const PATIO_KG = patioVasilhames.reduce(
  (s, v) => s + (Number(v.peso_liquido) || 0),
  0
);
const PATIO_L = patioVolumesL.reduce((s, v) => s + v, 0);

/** E707 (662): aporte mínimo na TANKA 19, drenado em T509 antes do fill E718. */
const fill662L = Math.round((1094 / DENS) * 1000) / 1000;
const fill662 = {
  id: "op-t500",
  codigo_transbordo: "T500",
  created_at: "2026-11-25T10:00:00Z",
  data: "2026-11-25",
  densidade: DENS,
  origens: [
    {
      entrada_id: ID_662,
      estoque_id: ID_662,
      tipo_origem: "entrada",
      volume_retirado: fill662L,
      massa_retirada: 1094,
      lote: LOTE,
    },
  ],
  destinos: [
    {
      tipo_embalagem: "Tankagem",
      tanka_id: ID_TANKA19,
      tanka_codigo: "TANKA 19",
      volume: fill662L,
      volume_total: fill662L,
      peso_liquido: 1094,
    },
  ],
};

const drainT509 = {
  id: "op-t509",
  codigo_transbordo: "T509",
  created_at: "2026-11-26T10:00:00Z",
  data: "2026-11-26",
  densidade: DENS,
  origens: [
    {
      entrada_id: ID_TANKA19,
      tipo_origem: "tanka",
      tanka_codigo: "TANKA 19",
      volume_retirado: fill662L,
      massa_retirada: 1094,
      lote: LOTE,
      lotes_retirados: [{ lote: LOTE, volume_retirado: fill662L }],
    },
  ],
  destinos: [
    {
      placa: "exp-662",
      tipo_embalagem: "Vasilhame",
      volume: fill662L,
      volume_total: fill662L,
      peso_liquido: 1094,
      vasilhame_existente_id: "vas-t509-0",
    },
  ],
};

const vasExpedido662 = {
  id: "vas-t509-0",
  placa: "exp-662",
  tipo: "Vasilhame",
  status: "Expedido",
  volume: fill662L,
  peso_liquido: 1094,
  densidade: DENS,
  lote: LOTE,
  produto_nome: "METANOL",
  produto_codigo: "1024570",
  cliente_nome: "VIBRA ENERGIA",
  composicao: [
    {
      lote: LOTE,
      estoque_id: ID_TANKA19,
      entrada_id: ID_TANKA19,
      quantidade_l: fill662L,
      quantidade_kg: 1094,
    },
  ],
};

const fill678 = {
  id: "op-t521",
  codigo_transbordo: "T521",
  created_at: "2026-11-30T10:00:00Z",
  data: "2026-11-30",
  densidade: DENS,
  origens: [
    {
      entrada_id: ID_678,
      estoque_id: ID_678,
      tipo_origem: "entrada",
      volume_retirado: 47904,
      massa_retirada: 37940.368,
      lote: LOTE,
    },
  ],
  destinos: [
    {
      tipo_embalagem: "Tankagem",
      tanka_id: ID_TANKA19,
      tanka_codigo: "TANKA 19",
      volume: 25800,
      volume_total: 25800,
      peso_liquido: 20434,
    },
    {
      tipo_embalagem: "Tankagem",
      tanka_id: ID_TANKA17,
      tanka_codigo: "TANKA 17",
      volume: 22104,
      volume_total: 22104,
      peso_liquido: 17506.368,
    },
  ],
};

const drainT550 = {
  id: "op-t550",
  codigo_transbordo: "T550",
  created_at: "2026-12-02T10:00:00Z",
  data: "2026-12-02",
  densidade: DENS,
  origens: [
    {
      entrada_id: ID_TANKA19,
      tipo_origem: "tanka",
      tanka_codigo: "TANKA 19",
      volume_retirado: PATIO_L,
      massa_retirada: PATIO_KG,
      lote: LOTE,
      lotes_retirados: [{ lote: LOTE, volume_retirado: PATIO_L }],
    },
  ],
  destinos: patioVasilhames.map((v) => ({
    placa: v.placa,
    tipo_embalagem: "Vasilhame",
    volume: v.volume,
    volume_total: v.volume,
    peso_liquido: v.peso_liquido,
    vasilhame_existente_id: v.id,
  })),
};

const transbordos = [fill662, drainT509, fill678, drainT550];
const vasilhames = [vasExpedido662, ...patioVasilhames];
const estoques = [estoque630, estoque662, estoque678];

const ctx = createEstoqueSaldoContext(transbordos, [], vasilhames, [], estoques);
ctx.claimedLitersByVasilhameId.clear();
ctx.claimedLitersByVasilhameLote?.clear();

// Ordem da grade: antiga (630) reivindica antes — sem o fix, ela rouba o pátio.
{
  const saldo630 = computeEstoqueSaldo(
    estoque630,
    transbordos,
    [],
    vasilhames,
    ctx
  );
  const locais630 = computeEstoqueQuantidadesPorLocal(estoque630, {
    transbordos,
    vasilhames,
    saidas: [],
    saldo: saldo630,
    saldoCtx: ctx,
  });
  assert(
    Math.abs(locais630.vasilhames) < 0.05,
    `630 não deve reivindicar pátio da tanka de 678; Tanque=${locais630.vasilhames}`
  );
  console.log("630 ok", locais630);
}

// E707: Tanque nunca pode exceder a quantidade de entrada (print: 2.376 > 1.094).
{
  const saldo662 = computeEstoqueSaldo(
    estoque662,
    transbordos,
    [],
    vasilhames,
    ctx
  );
  const locais662 = computeEstoqueQuantidadesPorLocal(estoque662, {
    transbordos,
    vasilhames,
    saidas: [],
    saldo: saldo662,
    saldoCtx: ctx,
  });
  const soma662 =
    locais662.vasilhames + locais662.tankas + locais662.patio;
  assert(
    soma662 <= 1094 + 0.5,
    `662 locais ≤ entrada 1094; veio ${soma662}`
  );
  assert(
    locais662.vasilhames <= 1094 + 0.5,
    `662 Tanque ≤ 1094; veio ${locais662.vasilhames}`
  );
  console.log("662 teto ok", locais662);
}

{
  const saldo678 = computeEstoqueSaldo(
    estoque678,
    transbordos,
    [],
    vasilhames,
    ctx
  );
  const locais678 = computeEstoqueQuantidadesPorLocal(estoque678, {
    transbordos,
    vasilhames,
    saidas: [],
    saldo: saldo678,
    saldoCtx: ctx,
  });
  assert(
    Math.abs(locais678.vasilhames - PATIO_KG) < 0.05,
    `678 Tanque deve igualar histórico No Pátio ~${PATIO_KG}; veio ${locais678.vasilhames}`
  );
  // Residual TANKA 19 (4300 L) + TANKA 17 (22104 L) → kg via densidade.
  const tankaEsperadaKg =
    Math.round((4300 + 22104) * DENS * 1000) / 1000;
  assert(
    Math.abs(locais678.tankas - tankaEsperadaKg) < 1,
    `678 Tanka deve ser ~${tankaEsperadaKg}; veio ${locais678.tankas}`
  );
  const somaLocais = locais678.vasilhames + locais678.tankas + locais678.patio;
  assert(
    Math.abs(somaLocais - 37940) < 50,
    `678 Tanque+Tanka deve ≈ 37940; veio ${somaLocais} (tanque=${locais678.vasilhames}, tanka=${locais678.tankas})`
  );
  console.log("678 ok", locais678, { PATIO_KG, tankaEsperadaKg });
}

// E707: histórico não pode listar o envase T550 das irmãs (44k L no print).
{
  const hist662 = listHistoricoTransbordosEncadeados(
    estoque662,
    transbordos,
    vasilhames,
    ctx
  );
  const volHist = hist662.reduce((s, r) => s + (Number(r.volume) || 0), 0);
  const volT550 = hist662
    .filter((r) => r.codigo === "T550")
    .reduce((s, r) => s + (Number(r.volume) || 0), 0);
  assert(
    volT550 === 0,
    `662 não deve listar T550 das irmãs; veio ${volT550} L`
  );
  assert(
    volHist < fill662L + 1,
    `662 histórico deve ser ≤ ~${fill662L} L; veio ${volHist}`
  );
  console.log("662 histórico ok", { volHist, volT550, rows: hist662.length });
}

{
  const hist678 = listHistoricoTransbordosEncadeados(
    estoque678,
    transbordos,
    vasilhames,
    ctx
  );
  const volHist = hist678.reduce((s, r) => s + (Number(r.volume) || 0), 0);
  assert(
    Math.abs(volHist - PATIO_L) < 1,
    `678 histórico No Pátio deve ser ~${PATIO_L} L; veio ${volHist}`
  );
  console.log("678 histórico ok", { volHist });
}

console.log("estoqueSaldo.metanolIrmas.test.mjs: OK");
