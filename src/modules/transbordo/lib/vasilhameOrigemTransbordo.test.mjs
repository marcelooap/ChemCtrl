/**
 * Tanque de origem: litros da entrada, kg gravado como litro e baixa integral.
 * Executar: npx vite-node src/modules/transbordo/lib/vasilhameOrigemTransbordo.test.mjs
 */
import assert from "node:assert/strict";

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

const {
  buildOrigemVasilhameHealPatch,
  litrosRecebidosDoVasilhame,
  reconcileEntradasComVasilhames,
} = await import("./vasilhameOrigemTransbordo.js");

const entradaId = "11111111-1111-4111-8111-111111111111";
const tanqueId = "22222222-2222-4222-8222-222222222222";

const entrada = {
  id: entradaId,
  id_entrada: "E799",
  data: "2026-12-08",
  lote: "OS-2051-26",
  densidade: "1,4000",
  unidade_medida: "L",
  quantidade: 1500,
  lotes: [
    {
      placa: "12636-4",
      lote: "OS-2051-26",
      quantidade: 1500,
      volume: 1500,
      unidade_medida: "L",
      densidade: "1,4000",
      peso_liquido: 2100,
    },
  ],
};

const tanque = {
  id: tanqueId,
  tipo: "Vasilhame",
  codigo: "E799",
  numero_op: "E799",
  placa: "12636-4",
  lote: "OF-1541-26",
  densidade: "1,4000",
  volume: 2100,
  peso_liquido: 2940,
  tara: 463,
  status: "No Pátio",
  data_saida: null,
  composicao: [
    {
      lote: "OF-1541-26",
      quantidade_l: 2100,
      quantidade_kg: 2940,
      entrada_id: entradaId,
    },
  ],
};

const transbordo = {
  id: "33333333-3333-4333-8333-333333333333",
  data: "2026-12-15",
  codigo_transbordo: "T623",
  origens: [
    {
      tipo_origem: "vasilhame",
      entrada_id: tanqueId,
      placa: "12636-4",
      volume_retirado: 1500,
    },
  ],
  destinos: [{ placa: "11585-9", volume: 1500 }],
};

assert.equal(
  litrosRecebidosDoVasilhame(tanque, { entradas: [entrada] }),
  1500
);

const patch = buildOrigemVasilhameHealPatch(tanque, {
  entradas: [entrada],
  transbordos: [transbordo],
});
assert.equal(patch.volume, 1500);
assert.equal(patch.peso_liquido, 2100);
assert.equal(patch.status, "Expedido");
assert.equal(patch.data_saida, "2026-12-15");
assert.equal(patch.lote, "OS-2051-26");
assert.equal(patch.composicao[0].quantidade_l, 1500);
assert.equal(patch.composicao[0].quantidade_kg, 2100);

const kgNoLugarDoLitro = {
  ...tanque,
  volume: 2100,
  peso_liquido: 2100,
  composicao: [{ lote: "OS-2051-26", quantidade_l: 2100, quantidade_kg: 2100 }],
};
assert.equal(litrosRecebidosDoVasilhame(kgNoLugarDoLitro, {}), 1500);

const parcial = buildOrigemVasilhameHealPatch(
  { ...tanque, volume: 1500, peso_liquido: 2100, lote: "OS-2051-26", composicao: [{ lote: "OS-2051-26", quantidade_l: 1500, quantidade_kg: 2100 }] },
  {
    entradas: [entrada],
    transbordos: [
      {
        ...transbordo,
        origens: [{ ...transbordo.origens[0], volume_retirado: 400 }],
      },
    ],
  }
);
assert.equal(parcial.volume, 1100);
assert.equal(parcial.status, undefined);

const jaCorrigido = buildOrigemVasilhameHealPatch(
  {
    ...tanque,
    volume: 1500,
    peso_liquido: 2100,
    peso_bruto: 2563,
    lote: "OS-2051-26",
    status: "Expedido",
    data_saida: "2026-12-15",
    composicao: [{ lote: "OS-2051-26", quantidade_l: 1500, quantidade_kg: 2100 }],
  },
  { entradas: [entrada], transbordos: [transbordo] }
);
assert.equal(jaCorrigido, null);

const updates = [];
const recovered = await reconcileEntradasComVasilhames({
  entradas: [],
  vasilhames: [tanque],
  entities: {
    entradas: {
      filter: async () => [],
      get: async (id) => (id === entradaId ? { ...entrada, id_entrada: "" } : null),
    },
    estoque: {
      filter: async () => [{ id: "44444444-4444-4444-8444-444444444444" }],
      update: async (id, patchEstoque) => {
        updates.push({ id, ...patchEstoque });
        return patchEstoque;
      },
    },
  },
});
assert.equal(recovered.entradas.length, 1);
assert.equal(recovered.entradas[0].id_entrada, "E799");
assert.equal(updates[0].entrada_codigo, "E799");

console.log("vasilhameOrigemTransbordo.test.mjs ok");
