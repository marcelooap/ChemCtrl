/**
 * Regressão: matéria-prima (ex.: DOWSIL 9902) não deve ser tratada como
 * produto de tanque/vasilhame no Estoque Envio.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/estoqueEnvioVasilhames.test.mjs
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
  buildMateriaPrimaIndex,
  isMateriaPrimaProduto,
} = await import("./estoqueEnvioVasilhames.js");

const index = buildMateriaPrimaIndex({
  indStock: [
    { mp_code: "017490", mp_name: "DOWSIL 9902", current_stock: 24160 },
  ],
  indRecipes: [
    {
      product_name: "RO SC F656 (Baixo Teor)",
      code: "F656",
      raw_materials: [
        { mp_code: "017490", mp_name: "DOWSIL 9902" },
      ],
    },
    {
      product_name: "RO SC F611 (Alto Teor)",
      code: "F611",
      raw_materials: [
        { mp_code: "017490", mp_name: "DOWSIL 9902" },
      ],
    },
  ],
});

assert(
  isMateriaPrimaProduto("017490", "DOWSIL 9902", index),
  "DOWSIL 9902 (código) deve ser MP"
);
assert(
  isMateriaPrimaProduto("", "DOWSIL 9902", index),
  "DOWSIL 9902 (nome) deve ser MP"
);
assert(
  isMateriaPrimaProduto("017490", "dowsil 9902", index),
  "match de MP case-insensitive"
);
assert(
  !isMateriaPrimaProduto("F656", "RO SC F656 (Baixo Teor)", index),
  "RO SC F656 é PA — não filtrar"
);
assert(
  !isMateriaPrimaProduto("F611", "RO SC F611 (Alto Teor)", index),
  "RO SC F611 é PA — não filtrar"
);

const empty = buildMateriaPrimaIndex({});
assert(
  !isMateriaPrimaProduto("017490", "DOWSIL 9902", empty),
  "sem índice → não classifica como MP"
);

console.log("estoqueEnvioVasilhames.test.mjs: ok");
