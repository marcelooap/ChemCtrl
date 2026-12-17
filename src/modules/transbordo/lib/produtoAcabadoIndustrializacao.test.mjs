/**
 * PA da Industrialização não deve aparecer no Estoque convencional.
 * Executar: node --test src/modules/transbordo/lib/produtoAcabadoIndustrializacao.test.mjs
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isEstoqueProdutoAcabadoIndustrializacao } from "./produtoAcabadoIndustrializacao.js";

const receitas = [
  {
    code: "01023175",
    product_name: "SISBRAX ACE 75",
    client: "VIBRA ENERGIA",
  },
];

describe("isEstoqueProdutoAcabadoIndustrializacao", () => {
  it("reconhece SISBRAX ACE 75 da OT 140 mesmo sem receita carregada", () => {
    assert.equal(
      isEstoqueProdutoAcabadoIndustrializacao({
        produto_codigo: "1023175",
        produto_nome: "SISBRAX ACE 75",
        cliente_nome: "VIBRA ENERGIA",
      }),
      true
    );
  });

  it("casa código com zero à esquerda e receita do mesmo PA", () => {
    assert.equal(
      isEstoqueProdutoAcabadoIndustrializacao(
        {
          produto_codigo: "1023175",
          produto_nome: "SISBRAX ACE 75",
          cliente_nome: "VIBRA ENERGIA",
        },
        receitas
      ),
      true
    );
  });

  it("mantém matéria-prima e produto de armazenagem no estoque convencional", () => {
    assert.equal(
      isEstoqueProdutoAcabadoIndustrializacao(
        {
          produto_codigo: "1023021",
          produto_nome: "ACIDO ACETICO GLACIAL",
          cliente_nome: "VIBRA ENERGIA",
        },
        receitas
      ),
      false
    );
    assert.equal(
      isEstoqueProdutoAcabadoIndustrializacao(
        {
          produto_codigo: "33001",
          produto_nome: "ETANOL",
          cliente_nome: "CLIENTE TB",
        },
        receitas
      ),
      false
    );
  });
});
