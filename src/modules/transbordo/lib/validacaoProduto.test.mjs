import assert from "node:assert/strict";
import {
  applyProdutoToGranel,
  applyProdutoToTransbordo,
  buildValidacaoProdutoOptions,
  hasOrigemDeEstoque,
  isSameProduto,
  resolveProdutoHeaderPatch,
  toProdutoColumns,
} from "./validacaoProduto.js";

const OLD_ID = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "22222222-2222-4222-8222-222222222222";
const anterior = { produto_id: OLD_ID, produto_nome: "ANTIGO", produto_codigo: "A1" };
const novo = { id: NEW_ID, codigo: "B2", produto: "NOVO", cliente_nome: "CLARIANT" };
const next = toProdutoColumns(novo);

assert.deepEqual(next, { produto_id: NEW_ID, produto_nome: "NOVO", produto_codigo: "B2" });
assert.equal(toProdutoColumns({ id: "ind-mp:x", produto: "MP" }).produto_id, null);
assert.equal(resolveProdutoHeaderPatch({ lote: "L1" }), null);
assert.deepEqual(resolveProdutoHeaderPatch({ ...next, produto_codigo: null }), {
  ...next,
  produto_codigo: null,
});

assert.equal(isSameProduto({ id: "x", codigo: "a1", produto: "antigo" }, anterior), true);
assert.equal(isSameProduto(novo, anterior), false);

const granel = applyProdutoToGranel(
  {
    ...anterior,
    lotes: [
      { ...anterior, lote: "L1" },
      { produto_id: "outro", produto_nome: "OUTRO", produto_codigo: "Z9", lote: "L2" },
    ],
  },
  next,
  anterior,
  { densidadeTabelada: true }
);
assert.equal(granel.produto_id, NEW_ID);
assert.equal(granel.densidade_tabelada, true);
assert.equal(granel.lotes[0].produto_codigo, "B2");
assert.equal(granel.lotes[1].produto_codigo, "Z9");

const transbordo = applyProdutoToTransbordo(
  {
    ...anterior,
    origens: [{ entrada_codigo: "E1 - ANTIGO — Lote L1" }],
    destinos: [{ placa: "X" }],
  },
  next,
  anterior
);
assert.equal(transbordo.produto_nome, "NOVO");
assert.equal(transbordo.origens[0].entrada_codigo, "E1 - NOVO — Lote L1");
assert.equal("produto_nome" in transbordo.destinos[0], false);

const expedicao = applyProdutoToTransbordo({ product: "ANTIGO" }, next, anterior);
assert.equal(expedicao.product, "NOVO");

const catalogo = [novo, { ...novo, id: "dup" }, { id: "c", produto: "C", cliente_nome: "OUTRO" }];
const doCliente = buildValidacaoProdutoOptions(catalogo, { clienteNome: "Clariant" });
assert.equal(doCliente.filtradoPorCliente, true);
assert.equal(doCliente.options.length, 1);
const fallback = buildValidacaoProdutoOptions(catalogo, { clienteNome: "SEM PRODUTO" });
assert.equal(fallback.filtradoPorCliente, false);
assert.equal(fallback.options.length, 2);

assert.equal(hasOrigemDeEstoque({ origem_tipo: "tanka" }), true);
assert.equal(hasOrigemDeEstoque({ origem_tipo: "granel" }), false);

console.log("validacaoProduto: ok");
