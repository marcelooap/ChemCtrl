/**
 * Volume persistido corrompido (massa rotulada como L) não pode vazar
 * para boleta/detalhe quando a composição tem os litros reais.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/vasilhameDisplayMetrics.test.mjs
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

const { resolveVasilhameDisplayMetrics } = await import(
  "./vasilhameComposicao.js"
);

const dens = 1.25;
const vasilhame = {
  id: "tank-29184",
  placa: "29184-8",
  tipo: "Vasilhame",
  status: "Expedido",
  densidade: dens,
  // Corrupção clássica: massa (6125 kg) gravada em volume.
  volume: 6125,
  peso_liquido: 6125,
  tara: 2600,
  composicao: [
    {
      lote: "3696992",
      quantidade_l: 4900,
      quantidade_kg: 6125,
    },
  ],
};

const metrics = resolveVasilhameDisplayMetrics(vasilhame, { densidade: dens });

assert(
  metrics.volume === 4900,
  `volume deve vir da composição (4900 L), recebeu ${metrics.volume}`
);
assert(
  metrics.massa === 6125,
  `massa canônica 4900 × 1,25 = 6125 kg, recebeu ${metrics.massa}`
);

console.log("ok: display metrics preferem composição sobre volume corrompido");
