/**
 * Regressão: SCAVTREAT DF 18111 vira 18112 só no vasilhame de transbordo.
 * Executar: node --test src/modules/transbordo/lib/produtoNomeVasilhame.test.mjs
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  healNomesProdutoVasilhameTransbordo,
  isProdutoScavtreatTransbordo,
  nomeProdutoRegistroTransbordo,
  resolveNomeProdutoVasilhame,
  vasilhameVeioDeTransbordoConvencional,
  withNomeProdutoVasilhame,
} from "./produtoNomeVasilhame.js";

const origem = {
  produto_codigo: "33241829766",
  produto_nome: "SCAVTREAT DF 18111",
};

describe("regra SCAVTREAT DF 18111 → 18112", () => {
  it("reconhece o produto pelo código e pelo nome de origem", () => {
    assert.equal(isProdutoScavtreatTransbordo(origem), true);
    assert.equal(
      isProdutoScavtreatTransbordo({
        produto_codigo: "33241829766",
        produto_nome: "33241829766 - SCAVTREAT DF 18111",
      }),
      true
    );
  });

  it("não aplica a regra a outro produto", () => {
    assert.equal(
      isProdutoScavtreatTransbordo({
        produto_codigo: "999",
        produto_nome: "SCAVTREAT DF 18111",
      }),
      false
    );
    assert.equal(
      resolveNomeProdutoVasilhame({
        produto_codigo: "111",
        produto_nome: "OUTRO PRODUTO",
      }),
      "OUTRO PRODUTO"
    );
  });

  it("renomeia o nome de origem e preserva o nome já comercial", () => {
    assert.equal(resolveNomeProdutoVasilhame(origem), "SCAVTREAT DF 18112");
    assert.equal(
      resolveNomeProdutoVasilhame({
        produto_codigo: "33241829766",
        produto_nome: "SCAVTREAT DF 18112",
      }),
      "SCAVTREAT DF 18112"
    );
  });

  it("só renomeia tanque que veio de transbordo convencional", () => {
    const patio = {
      ...origem,
      origem: "transbordo",
      origem_modulo: "TRANSBORDO",
      status: "No Pátio",
    };
    assert.equal(vasilhameVeioDeTransbordoConvencional(patio), true);
    assert.equal(
      withNomeProdutoVasilhame(patio).produto_nome,
      "SCAVTREAT DF 18112"
    );

    const entrada = {
      ...origem,
      origem: "manual",
      origem_modulo: "TRANSBORDO",
      codigo: "E100",
      numero_op: "E100",
    };
    assert.equal(vasilhameVeioDeTransbordoConvencional(entrada), false);
    assert.equal(withNomeProdutoVasilhame(entrada).produto_nome, origem.produto_nome);

    const industrial = {
      ...origem,
      origem: "transbordo",
      origem_modulo: "INDUSTRIALIZACAO",
    };
    assert.equal(withNomeProdutoVasilhame(industrial), industrial);
  });

  it("não altera o nome do transbordo de industrialização", () => {
    assert.equal(
      nomeProdutoRegistroTransbordo({
        ...origem,
        origem_modulo: "INDUSTRIALIZACAO",
      }),
      "SCAVTREAT DF 18111"
    );
    assert.equal(
      nomeProdutoRegistroTransbordo({
        ...origem,
        origem_modulo: "TRANSBORDO",
      }),
      "SCAVTREAT DF 18112"
    );
  });

  it("grava só o nome dos tanques ainda com 18111", async () => {
    const updates = [];
    const entitiesApi = {
      vasilhames: {
        update: async (id, patch) => {
          updates.push({ id, patch });
          return { id, ...patch };
        },
      },
    };
    const rows = [
      {
        id: "a",
        ...origem,
        origem: "transbordo",
        origem_modulo: "TRANSBORDO",
      },
      {
        id: "b",
        produto_codigo: "111",
        produto_nome: "OUTRO",
        origem: "transbordo",
        origem_modulo: "TRANSBORDO",
      },
    ];
    const result = await healNomesProdutoVasilhameTransbordo(rows, entitiesApi);
    assert.equal(result.changed, true);
    assert.deepEqual(updates, [
      { id: "a", patch: { produto_nome: "SCAVTREAT DF 18112" } },
    ]);
    assert.equal(result.vasilhames[0].produto_nome, "SCAVTREAT DF 18112");
    assert.equal(result.vasilhames[1].produto_nome, "OUTRO");
  });
});
