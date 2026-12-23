/**
 * Regressão: embalado em gal (item 1134 / E891) não converte o saldo inicial
 * duas vezes quando a visão de estoque já gravou litros mantendo unidade gal.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/estoqueSaldo.galEmbalado1134.test.mjs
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
  getEstoqueQuantidade,
  getEstoqueQuantidadeEntrada,
  getEstoqueUnidade,
  valorNaUnidadeEntrada,
} = await import("./estoqueSaldo.js");

const lote = {
  lote: "L488275-10",
  quantidade: 440,
  unidade_medida: "gal",
  embalado: true,
  tipo_recebimento: "embalado",
};
const stored = {
  id: "efadbf09-689d-4694-aec0-314cdf6b95ea",
  codigo_estoque: 1134,
  embalado: true,
  tipo_recebimento: "embalado",
  saldo_inicial: 440,
  quantidade: 440,
  unidade_medida: "gal",
  lotes: [lote],
};

const operacional = getEstoqueQuantidade(stored);
assert(Math.abs(operacional - 1665.58) < 0.02, `operacional esperado em litros, veio ${operacional}`);
assert(getEstoqueQuantidadeEntrada(stored) === 440, "saldo inicial a partir do registro deve ser 440 gal");

const viewItem = {
  ...stored,
  saldo_inicial: operacional,
  quantidade: operacional,
  unidade_medida: getEstoqueUnidade(stored),
};
assert(viewItem.unidade_medida === "gal", "embalado em gal mantém a unidade gal");
assert(
  Math.abs(getEstoqueQuantidade(viewItem) - operacional) < 0.02,
  "segunda leitura do saldo inicial não pode converter galões de novo"
);
assert(
  valorNaUnidadeEntrada(viewItem, getEstoqueQuantidade(viewItem)) === 440,
  "Saldo Inicial da grade deve permanecer 440 gal"
);

const litros = {
  id: "litros",
  embalado: true,
  tipo_recebimento: "embalado",
  saldo_inicial: 1000,
  quantidade: 1000,
  unidade_medida: "L",
  lotes: [{ quantidade: 1000, unidade_medida: "L", embalado: true }],
};
assert(getEstoqueQuantidadeEntrada(litros) === 1000, "embalado em litros permanece 1000 L");

console.log("ok - embalado gal 1134 saldo inicial 440 gal");
