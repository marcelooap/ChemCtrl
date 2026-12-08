import assert from "node:assert/strict";
import {
  buildVasilhamesTankagemPa,
  isProdutoAcabadoDaOrdem,
  isValidacaoPaGranel,
  saveVasilhamesTankagemPa,
} from "./paValidacaoOrdem.js";
import { computeIndTankState } from "@transbordo/lib/tankaUnificada";

const produto = { codigo: "1023175", nome: "SISBRAX ACE 75", cliente: "VIBRA ENERGIA" };
const receitas = [{ code: "01023175", product_name: produto.nome, client: produto.cliente }];
assert.equal(isProdutoAcabadoDaOrdem(produto, receitas), true);
assert.equal(isProdutoAcabadoDaOrdem({ ...produto, cliente: "Outro cliente" }, receitas), false);
assert.equal(isProdutoAcabadoDaOrdem({ ...produto, nome: "Outro produto" }, receitas), false);
assert.equal(isProdutoAcabadoDaOrdem({ ...produto, codigo: "1023021" }, receitas), false);

const validacao = { numero: 140, produto_nome: produto.nome, cliente_nome: produto.cliente };
const payload = {
  produto_acabado_industrializacao: true,
  densidade: "1.068",
  destinos: [
    { tipo_embalagem: "Tankagem", tanka_codigo: "TANKA 56", volume_total: 25000, peso_liquido: 26700, lote: "LOTE-A" },
    { tipo_embalagem: "Tankagem", tanka_codigo: "TANKA 55", volume_total: 5636, peso_liquido: 6020, lote: "LOTE-B" },
  ],
};
assert.equal(isValidacaoPaGranel("granel_transbordo", payload), true);
assert.equal(isValidacaoPaGranel("entrada", payload), false);

const rows = buildVasilhamesTankagemPa(validacao, payload);
assert.deepEqual(rows.map((row) => [row.container_number, row.volume, row.net_weight, row.lot, row.op_number]), [
  ["TANKA 56", 25000, 26700, "LOTE-A", "OT-140"],
  ["TANKA 55", 5636, 6020, "LOTE-B", "OT-140"],
]);
assert.equal(computeIndTankState("TANKA 56", [], rows).volume, 25000);
assert.equal(computeIndTankState("TANKA 55", [], rows).volume, 5636);

const repeatedDestinos = buildVasilhamesTankagemPa(validacao, {
  ...payload,
  destinos: [...payload.destinos, {
    tipo_embalagem: "Tankagem", tanka_codigo: "tanka 55", volume_total: 100, lote: "LOTE-C",
  }],
});
assert.equal(repeatedDestinos.length, 2);
assert.equal(repeatedDestinos[1].volume, 5736);
assert.equal(repeatedDestinos[1].lot, "LOTE-B / LOTE-C");

const stored = [{ ...rows[0], registration_id: 566 }];
const mockContainer = {
  filter: async ({ op_number }) => stored.filter((row) => row.op_number === op_number),
  list: async () => stored,
  bulkCreate: async (created) => stored.push(...created),
};
await saveVasilhamesTankagemPa(mockContainer, rows);
await saveVasilhamesTankagemPa(mockContainer, rows);
assert.deepEqual(stored.map((row) => [row.container_number, row.volume, row.registration_id]), [
  ["TANKA 56", 25000, 566],
  ["TANKA 55", 5636, 567],
]);
console.log("paValidacaoOrdem.test.mjs: ok");
