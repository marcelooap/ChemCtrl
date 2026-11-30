/**
 * Unificação produto+lote no modal/romaneio de agendamento.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/saidaOrigem.aggregate.test.mjs
 */
import assert from "node:assert/strict";
import {
  aggregateUnitarioSaidaItens,
  TIPO_EMBALADO,
  TIPO_CONVENCIONAL,
} from "./saidaOrigem.js";

function run(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`fail - ${name}`);
    throw err;
  }
}

run("unifica embalados iguais (produto + lote) somando qtds", () => {
  const itens = [
    {
      tipo: TIPO_EMBALADO,
      produto_nome: "ÁGUA DESMINERALIZADA BB 20 L",
      lote: "20261105",
      unidade: "L",
      quantidade_solicitada: 240,
      quantidade_embalagens: 12,
      peso_liquido_embalagem: 20,
    },
    {
      tipo: TIPO_EMBALADO,
      produto_nome: "ÁGUA DESMINERALIZADA BB 20 L",
      lote: "20261105",
      unidade: "L",
      quantidade_solicitada: 40,
      quantidade_embalagens: 2,
      peso_liquido_embalagem: 20,
    },
    {
      tipo: TIPO_EMBALADO,
      produto_nome: "AMEROYAL BB 25 L",
      lote: "2267",
      unidade: "L",
      quantidade_solicitada: 100,
      quantidade_embalagens: 4,
      peso_liquido_embalagem: 25,
    },
    {
      tipo: TIPO_EMBALADO,
      produto_nome: "AMEROYAL BB 25 L",
      lote: "2267",
      unidade: "L",
      quantidade_solicitada: 150,
      quantidade_embalagens: 6,
      peso_liquido_embalagem: 25,
    },
  ];

  const out = aggregateUnitarioSaidaItens(itens);
  assert.equal(out.length, 2);

  const agua = out.find((i) => i.produto_nome.startsWith("ÁGUA"));
  assert.equal(agua.quantidade_solicitada, 280);
  assert.equal(agua.quantidade_embalagens, 14);
  assert.deepEqual(agua._sourceIndexes, [0, 1]);

  const ameroyal = out.find((i) => i.produto_nome.startsWith("AMEROYAL"));
  assert.equal(ameroyal.quantidade_solicitada, 250);
  assert.equal(ameroyal.quantidade_embalagens, 10);
});

run("não unifica lotes diferentes do mesmo produto", () => {
  const out = aggregateUnitarioSaidaItens([
    {
      tipo: TIPO_EMBALADO,
      produto_nome: "PRODUTO X",
      lote: "A1",
      unidade: "kg",
      quantidade_solicitada: 10,
      quantidade_embalagens: 1,
    },
    {
      tipo: TIPO_EMBALADO,
      produto_nome: "PRODUTO X",
      lote: "B2",
      unidade: "kg",
      quantidade_solicitada: 20,
      quantidade_embalagens: 2,
    },
  ]);
  assert.equal(out.length, 2);
});

run("unifica vasilhames mesmo produto/lote e limpa embalagem divergente", () => {
  const out = aggregateUnitarioSaidaItens([
    {
      tipo: TIPO_CONVENCIONAL,
      produto_nome: "SOLBRAX QP",
      lote: "50002938673",
      vasilhame_id: "v1",
      vasilhame_placa: "118142020",
      volume_solicitado: 1000,
      quantidade_embalagens: 1,
    },
    {
      tipo: TIPO_CONVENCIONAL,
      produto_nome: "SOLBRAX QP",
      lote: "50002938673",
      vasilhame_id: "v2",
      vasilhame_placa: "119232009",
      volume_solicitado: 440,
      quantidade_embalagens: 1,
    },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].volume_solicitado, 1440);
  assert.equal(out[0].quantidade_embalagens, 2);
  assert.equal(out[0].vasilhame_placa, "");
  assert.equal(out[0].vasilhame_id, undefined);
});

console.log("all tests passed");
