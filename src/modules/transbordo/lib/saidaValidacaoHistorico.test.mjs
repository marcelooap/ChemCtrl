/**
 * Desvalidar saída remove vínculo no histórico de embalagens.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/saidaValidacaoHistorico.test.mjs
 */
import assert from "node:assert/strict";
import {
  itemFoiBaixado,
  itemTemFlagValidadoOrfao,
  isSaidaValidadaNoModulo,
  ORIGEM_TRANSBORDO,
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

const itemValidado = {
  tipo: "convencional",
  origem: ORIGEM_TRANSBORDO,
  vasilhame_id: "v1",
  validado: true,
  validado_historico: true,
  volume_solicitado: 1000,
};

const saidaPendenteComFlagOrfa = {
  id: "s395",
  codigo: "S395",
  enviado_ao_fiscal: false,
  status: "aguardando",
  validacao_modulos: { [ORIGEM_TRANSBORDO]: { validado: false } },
  itens: [itemValidado],
};

const saidaValidada = {
  ...saidaPendenteComFlagOrfa,
  enviado_ao_fiscal: true,
  status: "enviado_fiscal",
  validacao_modulos: { [ORIGEM_TRANSBORDO]: { validado: true } },
};

run("itemFoiBaixado ignora flag órfã quando módulo está pendente (S395)", () => {
  assert.equal(itemFoiBaixado(itemValidado, saidaPendenteComFlagOrfa), false);
  assert.equal(itemTemFlagValidadoOrfao(itemValidado), true);
  assert.equal(
    isSaidaValidadaNoModulo(saidaPendenteComFlagOrfa, ORIGEM_TRANSBORDO),
    false
  );
});

run("itemFoiBaixado permanece true quando saída está validada", () => {
  assert.equal(itemFoiBaixado(itemValidado, saidaValidada), true);
});

run("item desvalidado não conta como baixado mesmo com módulo validado", () => {
  const item = { ...itemValidado, validado: false };
  assert.equal(itemFoiBaixado(item, saidaValidada), false);
  assert.equal(itemTemFlagValidadoOrfao(item), false);
});

run("legado sem flag validado herda validação do módulo", () => {
  const legado = { ...itemValidado };
  delete legado.validado;
  assert.equal(itemFoiBaixado(legado, saidaValidada), true);
  assert.equal(itemFoiBaixado(legado, saidaPendenteComFlagOrfa), false);
});

console.log("all tests passed");
