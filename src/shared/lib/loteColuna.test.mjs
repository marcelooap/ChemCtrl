import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatLoteColuna } from "./loteColuna.js";

describe("formatLoteColuna", () => {
  it("mostra o código quando há um lote", () => {
    const col = formatLoteColuna({ lote: "BRAC90-1" });
    assert.equal(col.label, "BRAC90-1");
    assert.equal(col.title, "BRAC90-1");
  });

  it("mostra a quantidade quando o granel tem mais de um lote", () => {
    const col = formatLoteColuna({
      lote: "BRAC90-1",
      granel_payload: {
        lotes: [{ lote: "BRAC90-1" }, { lote: "BRAC90-2" }],
      },
    });
    assert.equal(col.label, "02 lotes");
    assert.equal(col.title, "BRAC90-1, BRAC90-2");
  });

  it("separa o rótulo legado juntado com barra", () => {
    const col = formatLoteColuna({ lote: "A1 / B2 / C3" });
    assert.equal(col.label, "03 lotes");
    assert.deepEqual(col.names, ["A1", "B2", "C3"]);
  });

  it("não conta lote retirado com volume zero", () => {
    const col = formatLoteColuna({
      transbordo_payload: {
        origens: [
          {
            lote: "SOMENTE",
            lotes_retirados: [
              { lote: "USADO", volume_retirado: 10 },
              { lote: "ZERADO", volume_retirado: 0 },
            ],
          },
        ],
      },
    });
    assert.equal(col.label, "USADO");
  });

  it("mostra traço quando não há lote", () => {
    assert.equal(formatLoteColuna({}).label, "-");
    assert.equal(formatLoteColuna(null).label, "-");
  });
});
