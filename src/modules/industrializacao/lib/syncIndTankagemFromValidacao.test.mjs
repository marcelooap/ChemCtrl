/**
 * Match / tank_entries da sync Tankagem Ind.
 * Executar: npx vite-node src/modules/industrializacao/lib/syncIndTankagemFromValidacao.test.mjs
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
  findPatioTankContainers,
  tankEntriesFromDestinos,
  applyTankEntriesToMpRows,
} = await import("./syncIndTankagemFromValidacao.js");

const list = [
  {
    id: "1",
    type: "Tankagem",
    status: "No Pátio",
    container_number: "TANKA 40",
    volume: 10000,
    product: "SISBRAX ACE 75",
  },
  {
    id: "2",
    type: "Tankagem",
    status: "Expedido",
    container_number: "TANKA 40",
    volume: 5000,
  },
];

assert(
  findPatioTankContainers(list, "tanka 40").length === 1,
  "deve achar 1 container No Pátio"
);

const entries = tankEntriesFromDestinos(
  {
    densidade: 1.05,
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_codigo: "TANKA 40",
        volume_total: 4761,
      },
      {
        tipo_embalagem: "Tankagem",
        tanka_codigo: "TANKA 40",
        volume_total: 1000,
      },
      { tipo_embalagem: "Vasilhame", volume_total: 500 },
    ],
  },
  1.05
);
assert(entries.length === 1, "agrupa por tanka");
assert(entries[0].tank_name === "TANKA 40", "nome da tanka");
assert(entries[0].volume === 5761, "soma volumes da mesma tanka");

const rows = applyTankEntriesToMpRows(
  [{ mp_name: "ÁCIDO", tank_storage: false, tank_entries: [] }],
  {
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_codigo: "TANKA 40",
        volume_total: 100,
      },
    ],
  },
  1
);
assert(rows[0].tank_storage === true, "liga tank_storage");
assert(rows[0].tank_entries[0].volume === 100, "volume na entrada");

console.log("syncIndTankagemFromValidacao.test.mjs: ok");
