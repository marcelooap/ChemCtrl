/**
 * npx vite-node@3.2.4 src/modules/transbordo/lib/saidaFiscal.estoqueEmbalado.test.mjs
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

const { chemflowSupabase } = await import("@/services/supabase/chemflow");
// Tabela de ajustes manuais vazia.
const consulta = { select: () => consulta, order: () => consulta, range: async () => ({ data: [], error: null }) };
chemflowSupabase.from = () => consulta;
const { entities } = await import("@transbordo/services/entities");
const { applySaidaItemDevalidacao } = await import("./saidaFiscal.js");
const { computeEstoqueQuantidadesPorLocal } = await import("./estoqueSaldo.js");

const item = {
  id: "estoque-489",
  lote: "lote-489",
  quantidade: 13320,
  saldo_inicial: 13320,
  saldo_final: 6660,
  unidade_medida: "kg",
  tipo_recebimento: "embalado",
  embalado: true,
};
const tanque = {
  id: "tanque-t528",
  tipo: "Vasilhame",
  status: "No Pátio",
  lote: item.lote,
  volume: 1500,
  peso_liquido: 1665,
  densidade: 1.11,
  composicao: [{ estoque_id: item.id, lote: item.lote, quantidade_l: 1500, quantidade_kg: 1665 }],
};
const saidaItem = {
  item_uid: "item-489",
  tipo: "embalado",
  origem: "transbordo",
  entrada_id: item.id,
  lote: item.lote,
  produto_nome: "Produto de teste",
  quantidade_solicitada: 6660,
  quantidade_carregada: 6660,
  quantidade_carregada_origem: "fiscal",
  sem_reserva: true,
  validado: true,
};
const outroItem = {
  ...saidaItem,
  item_uid: "item-393",
  entrada_id: "estoque-393",
  lote: "lote-393",
};
const data = "2026-12-07T18:12:03.638Z";
const saida = {
  id: "s432",
  codigo: "S432",
  status: "enviado_fiscal",
  enviado_ao_fiscal: true,
  enviado_fiscal_usuario: "Fiscal original",
  enviado_fiscal_data: data,
  validacao_modulos: { transbordo: { validado: true, usuario: "Fiscal original", data } },
  itens: [saidaItem, outroItem],
};

let saidaPersistida = saida;
let estoquePersistido = item;
const chamadas = [];
entities.saidas.update = async (id, patch) => {
  assert.equal(id, saida.id);
  chamadas.push("persistir validação");
  saidaPersistida = { ...saidaPersistida, ...patch };
  return saidaPersistida;
};
entities.saidas.get = async () => saidaPersistida;
entities.saidas.list = async () => [saidaPersistida];
entities.estoque.list = async () => [estoquePersistido];
entities.transbordos.list = async () => [];
entities.vasilhames.list = async () => [tanque];
entities.estoque.bulkUpdate = async (patches) => {
  assert.deepEqual(patches, [
    {
      id: item.id,
      saldo_final: 13320,
      saldo_embalado: 11655,
      saldo_tanque: 1665,
      saldo_tanka: 0,
    },
  ]);
  chamadas.push("recalcular saldo");
  estoquePersistido = { ...estoquePersistido, ...patches[0] };
};

await applySaidaItemDevalidacao(saida, saidaItem, {
  estoque: [item],
  vasilhames: [tanque],
  userNome: "Operador do estorno",
});

assert.deepEqual(chamadas, ["persistir validação", "recalcular saldo"]);
assert.equal(saidaPersistida.itens[0].validado, false);
assert.equal(saidaPersistida.itens[0].validado_historico, true);
assert.deepEqual(saidaPersistida.itens[1], outroItem);
assert.equal(saidaPersistida.enviado_ao_fiscal, true);
assert.equal(saidaPersistida.enviado_fiscal_usuario, saida.enviado_fiscal_usuario);
assert.equal(saidaPersistida.enviado_fiscal_data, data);
assert.deepEqual(saidaPersistida.validacao_modulos, saida.validacao_modulos);
assert.deepEqual(
  computeEstoqueQuantidadesPorLocal(estoquePersistido, {
    vasilhames: [tanque],
    saidas: [saidaPersistida],
  }),
  { patio: 11655, vasilhames: 1665, tankas: 0, total: 13320, unidade: "kg" }
);
console.log("OK — estorno individual repõe apenas o lote correto e mantém o tanque no pátio");
