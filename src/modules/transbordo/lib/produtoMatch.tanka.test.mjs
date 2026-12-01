/**
 * Regressão: MP Ácido Acético Glacial deve ver tankas cadastradas como SISBRAX ACE 75.
 * Executar: npx vite-node src/modules/transbordo/lib/produtoMatch.tanka.test.mjs
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectContextosProdutoTanka,
  matchesProdutoOperacionalTanka,
  normCodigoProduto,
} from "./produtoMatch.js";

describe("normCodigoProduto", () => {
  it("normaliza códigos numéricos com zeros à esquerda", () => {
    assert.equal(normCodigoProduto("01023021"), "1023021");
    assert.equal(normCodigoProduto("1023021"), "1023021");
    assert.equal(normCodigoProduto("1.023.021"), "1023021");
  });
});

describe("collectContextosProdutoTanka", () => {
  it("inclui SISBRAX ACE 75 para Ácido Acético Glacial (mapa fixo)", () => {
    const contexts = collectContextosProdutoTanka({
      produtoCodigo: "1023021",
      produtoNome: "ÁCIDO ACÉTICO GLACIAL",
    });
    const nomes = contexts.map((c) => c.produtoNome.toUpperCase());
    const codigos = contexts.map((c) => normCodigoProduto(c.produtoCodigo));
    assert.ok(nomes.some((n) => n.includes("SISBRAX ACE 75")));
    assert.ok(codigos.includes("1023175"));
  });

  it("inclui PA da receita quando a ordem é a MP", () => {
    const contexts = collectContextosProdutoTanka(
      {
        produtoId: "mp-uuid",
        produtoCodigo: "9999999",
        produtoNome: "MP TESTE",
      },
      [
        {
          materia_prima_id: "mp-uuid",
          produto_acabado_id: "pa-uuid",
          product_name: "PA DA RECEITA",
          code: "8888888",
          raw_materials: [
            {
              materia_prima_id: "mp-uuid",
              mp_code: "9999999",
              mp_name: "MP TESTE",
            },
          ],
        },
      ]
    );
    assert.ok(contexts.some((c) => c.produtoId === "pa-uuid"));
    assert.ok(contexts.some((c) => c.produtoNome === "PA DA RECEITA"));
  });
});

describe("matchesProdutoOperacionalTanka", () => {
  it("casa tanka cadastrada como SISBRAX ACE 75 com ordem de Ácido Acético", () => {
    const tanka = {
      id: "t1",
      produto_id: "pa-ace75",
      produto_nome: "SISBRAX ACE 75",
    };
    assert.equal(
      matchesProdutoOperacionalTanka(tanka, {
        produtoCodigo: "1023021",
        produtoNome: "ÁCIDO ACÉTICO GLACIAL",
      }),
      true
    );
  });

  it("não casa tanka de outro produto", () => {
    const tanka = {
      id: "t2",
      produto_id: "other",
      produto_nome: "SISBRAX MEG 80",
    };
    assert.equal(
      matchesProdutoOperacionalTanka(tanka, {
        produtoCodigo: "1023021",
        produtoNome: "ÁCIDO ACÉTICO GLACIAL",
      }),
      false
    );
  });
});
