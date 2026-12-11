/**
 * Save de vasilhame só deve enviar colunas alteradas.
 * Executar: npx vite-node src/modules/transbordo/lib/vasilhameData.test.mjs
 */
import assert from "node:assert/strict";
import { pickChangedVasilhameFields } from "./vasilhameData.js";

const base = {
  lacres: "014796 014723 014709",
  observacao: "NORMAL",
  densidade: "1,070",
  volume: 5000,
  tara: 2047,
  peso_liquido: 5350,
  peso_bruto: 7397,
  lote: "OS-2070-26",
  placa: "29965-7",
  fracionado: false,
  menor_teste: null,
};

const lacres = pickChangedVasilhameFields(base, {
  ...base,
  lacres: "014796 014723 014710",
  densidade: "1.07",
  volume: 5000,
  peso_liquido: 5350,
  peso_bruto: 7397,
});
assert.deepEqual(lacres, { lacres: "014796 014723 014710" });

const unchanged = pickChangedVasilhameFields(base, {
  ...base,
  densidade: "1.070",
  observacao: "NORMAL",
  menor_teste: "",
});
assert.deepEqual(unchanged, {});

const volume = pickChangedVasilhameFields(base, {
  ...base,
  volume: 4800,
  peso_liquido: 5136,
});
assert.deepEqual(volume, { volume: 4800, peso_liquido: 5136 });

console.log("vasilhameData.test: ok");
