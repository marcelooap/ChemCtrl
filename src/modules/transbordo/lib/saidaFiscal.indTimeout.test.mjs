/**
 * Validação de saída só da Industrialização não pode depender de
 * 01_transbordos.list — essa listagem estoura statement timeout.
 *
 * npx vite-node@3.2.4 src/modules/transbordo/lib/saidaFiscal.indTimeout.test.mjs
 */
import assert from "node:assert/strict";

const storage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = globalThis.document || { title: "" };
globalThis.localStorage = globalThis.localStorage || storage;
globalThis.window = globalThis.window || {
  location: new URL("http://localhost/"),
  localStorage: storage,
  history: { replaceState() {} },
  document: globalThis.document,
  addEventListener() {},
  removeEventListener() {},
};

const { entities } = await import("@transbordo/services/entities");
const { base44 } = await import("@industrializacao/api/base44Client");
const { applySaidaFiscalToggle } = await import("./saidaFiscal.js");

const container = {
  id: "ctr-s559",
  container_number: "IBC-559",
  volume: 9200,
  status: "No Pátio",
  departure_date: null,
};

const saida = {
  id: "saida-s559",
  codigo: "S559",
  cliente_nome: "CLARIANT",
  status: "aguardando",
  enviado_ao_fiscal: false,
  data_programada: "2026-12-22",
  modulo_origem: "industrializacao",
  itens: [
    {
      item_uid: "item-s559",
      tipo: "ind_vasilhame",
      origem: "industrializacao",
      container_id: container.id,
      produto_nome: "MULTITREAT DF 15918",
      volume_solicitado: 9200,
      quantidade_solicitada: 9200,
      validado: false,
    },
  ],
};

let listCalls = 0;
let persisted = null;
let containerPatch = null;

entities.transbordos.list = async () => {
  listCalls += 1;
  throw new Error(
    "[01_transbordos.transbordos.list] canceling statement due to statement timeout"
  );
};
entities.saidas.update = async (id, patch) => {
  assert.equal(id, saida.id);
  persisted = { ...saida, ...patch };
  return persisted;
};
entities.saidas.get = async () => persisted || saida;
entities.vasilhames.list = async () => [];
base44.entities.Container.get = async (id) => {
  assert.equal(id, container.id);
  return container;
};
base44.entities.Container.getByIds = async (ids = []) => {
  assert.deepEqual(ids, [container.id]);
  return [container];
};
base44.entities.Container.update = async (id, patch) => {
  assert.equal(id, container.id);
  containerPatch = patch;
  return { ...container, ...patch };
};

const updated = await applySaidaFiscalToggle(saida, true, {
  userNome: "Operador",
  estoque: [],
  vasilhames: [],
  transbordos: [],
});

assert.equal(listCalls, 0, "saída de Industrialização não deve listar 01_transbordos");
assert.equal(updated.enviado_ao_fiscal, true);
assert.equal(updated.status, "enviado_fiscal");
assert.equal(persisted?.enviado_ao_fiscal, true);
assert.equal(containerPatch?.status, "Expedido");
assert.ok(containerPatch?.departure_date);

console.log("OK — validação IND s559 não lista 01_transbordos");
process.exit(0);
