/**
 * Regressão: bombonas consolidadas do mesmo OP (ex.: T595, 10 + 8 = 18)
 * não podem ter o volume reduzido ao primeiro destino.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/vasilhameComposicao.unitarioConsolidado.test.mjs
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
  expectedVolumeFromDestinos,
  repairEmbaladoKgStoredAsLitersPatch,
} = await import("./vasilhameComposicao.js");
const { roundVolume } = await import("./format.js");

const dens = 0.795;
const op = {
  id: "op-t595",
  codigo_transbordo: "T595",
  densidade: dens,
  destinos: [
    {
      tipo_embalagem: "Bombona de 20 L",
      volume: 200,
      volume_total: 200,
      volume_por_embalagem: 20,
      quantidade_embalagens: 10,
      peso_liquido: 159,
    },
    {
      tipo_embalagem: "Bombona de 20 L",
      volume: 160,
      volume_total: 160,
      volume_por_embalagem: 20,
      quantidade_embalagens: 8,
      peso_liquido: 127.2,
    },
  ],
  origens: [],
};

const consolidado = {
  id: "vas-t595",
  tipo: "Bombona de 20 L",
  placa: "18 x Bombonas de 20 L",
  volume: 360,
  peso_liquido: 286.2,
  densidade: dens,
  transbordo_id: "op-t595",
  numero_op: "T595",
  destino_index: 0,
  status: "No Pátio",
  composicao: [
    {
      quantidade_l: 200,
      quantidade_kg: 159,
      quantidade_embalagens: 18,
      volume_por_embalagem: 20,
    },
    { quantidade_l: 160, quantidade_kg: 127.2 },
  ],
};

const expected = expectedVolumeFromDestinos(consolidado, [op]);
assert(
  Math.abs(roundVolume(expected?.volume) - 360) < 0.01,
  `consolidado deve esperar 360 L, veio ${expected?.volume}`
);

const patch = repairEmbaladoKgStoredAsLitersPatch(consolidado, [op]);
assert(patch == null, "heal não pode reduzir o consolidado de 360 L para 200 L");

const separado = {
  ...consolidado,
  id: "vas-t506-a",
  placa: "10 x Bombonas de 20 L",
  volume: 190,
  peso_liquido: 151.05,
  destino_index: 0,
  composicao: [
    {
      quantidade_l: 190,
      quantidade_kg: 151.05,
      quantidade_embalagens: 10,
      volume_por_embalagem: 20,
    },
  ],
};
const opSplit = {
  id: "op-t506",
  codigo_transbordo: "T506",
  densidade: dens,
  destinos: [
    {
      tipo_embalagem: "Bombona de 20 L",
      volume: 190,
      volume_total: 190,
      volume_por_embalagem: 20,
      quantidade_embalagens: 10,
      peso_liquido: 151.05,
    },
    {
      tipo_embalagem: "Bombona de 20 L",
      volume: 90,
      volume_total: 90,
      volume_por_embalagem: 20,
      quantidade_embalagens: 5,
      peso_liquido: 71.55,
    },
  ],
  origens: [],
};
separado.transbordo_id = "op-t506";
separado.numero_op = "T506";

const expectedSplit = expectedVolumeFromDestinos(separado, [opSplit]);
assert(
  Math.abs(roundVolume(expectedSplit?.volume) - 190) < 0.01,
  `linha separada deve permanecer em 190 L, veio ${expectedSplit?.volume}`
);

console.log("ok: unitário consolidado preserva a soma dos destinos do OP");
