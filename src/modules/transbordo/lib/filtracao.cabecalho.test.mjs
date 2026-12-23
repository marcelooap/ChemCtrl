/**
 * Cabeçalho de validação não pode entrar na Filtração.
 * Executar: npx vite-node src/modules/transbordo/lib/filtracao.cabecalho.test.mjs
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
  filtracaoDeCabecalhoValidacao,
  filtrarFiltracoesOperacionais,
  isFiltracaoElegivel,
} = await import("./filtracao.js");

const tanque = {
  id: "tanque-1",
  tipo: "Vasilhame",
  placa: "129482002",
  fracionado: false,
  filtracao_omitida: false,
};

const cabecalho = {
  id: "cab-1",
  tipo: "Vasilhame",
  placa: null,
  numero_op: "T215",
  validacao_meta: {
    tipo: "transbordo",
    transbordo_payload: { codigo_transbordo: "T215" },
    cabecalho_historico: true,
    restaurado: true,
  },
};

const tanqueValidado = {
  ...tanque,
  id: "tanque-validado",
  placa: "18150-9",
  validacao: "VALIDADO",
  validacao_meta: {
    tipo: "transbordo",
    transbordo_id: "tb-1",
    transbordo_payload: { codigo_transbordo: "T679" },
  },
};

assert(isFiltracaoElegivel(tanque) === true, "tanque operacional deve entrar na filtração");
assert(
  isFiltracaoElegivel(tanqueValidado) === true,
  "tanque operacional com carimbo de validação deve entrar na filtração"
);
assert(
  isFiltracaoElegivel({ ...tanqueValidado, validacao: "PENDENTE" }) === false,
  "validação pendente fica fora da filtração"
);
assert(
  isFiltracaoElegivel({ ...tanqueValidado, placa: "", barril: "" }) === false,
  "cabeçalho de validação sem placa fica fora da filtração"
);
assert(
  filtracaoDeCabecalhoValidacao({ vasilhame_id: tanqueValidado.id }, tanqueValidado) === false,
  "espelho do tanque operacional validado permanece na filtração"
);
assert(
  isFiltracaoElegivel(cabecalho) === false,
  "cabeçalho de validação não pode entrar na filtração"
);
assert(
  isFiltracaoElegivel({ ...tanque, tipo: "Tankagem" }) === false,
  "tankagem fica fora da filtração"
);
assert(
  isFiltracaoElegivel({ ...tanque, fracionado: true }) === false,
  "tanque fracionado fica fora da filtração"
);
assert(
  isFiltracaoElegivel({ ...tanque, filtracao_omitida: true }) === false,
  "tanque omitido fica fora da filtração"
);

const vasById = new Map([
  [tanque.id, tanque],
  [cabecalho.id, cabecalho],
]);
const rows = filtrarFiltracoesOperacionais(
  [
    { id: "f1", vasilhame_id: tanque.id, codigo: "T695", placa: "129482002" },
    { id: "f2", vasilhame_id: cabecalho.id, codigo: "T215", placa: "" },
  ],
  vasById
);
assert(rows.length === 1 && rows[0].id === "f1", "lista operacional remove o cabeçalho");
assert(
  filtracaoDeCabecalhoValidacao({ vasilhame_id: cabecalho.id }, cabecalho) === true,
  "espelho do cabeçalho é identificado"
);

console.log("filtracao.cabecalho.test.mjs ok");
