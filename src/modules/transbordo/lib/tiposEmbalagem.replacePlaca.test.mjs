/**
 * Executar: npx vite-node@3.2.4 src/modules/transbordo/lib/tiposEmbalagem.replacePlaca.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { replacePlacaQuantidade } from "./tiposEmbalagem.js";

test("replacePlacaQuantidade troca o prefixo NN x preservando o restante", () => {
  assert.equal(
    replacePlacaQuantidade("25 x IBC - 1.000 L", 21),
    "21 x IBC - 1.000 L"
  );
  assert.equal(
    replacePlacaQuantidade("25 x IBC - 1.000 L", 4),
    "04 x IBC - 1.000 L"
  );
  assert.equal(
    replacePlacaQuantidade("9 x One Way (IBC)", 3),
    "03 x One Way (IBC)"
  );
});
