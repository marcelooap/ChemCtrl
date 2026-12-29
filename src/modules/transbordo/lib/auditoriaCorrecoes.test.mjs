import "../../../shared/test/navegadorFalso.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyEditedLotesToComposicao,
  composicaoFifoNaPlaca,
} from "./vasilhameComposicao.js";
import {
  toDbComposicaoItem,
  toDbIndContainerPayload,
  toDbTransbordoPayload,
} from "../../../shared/services/vasilhamesMappers.js";

test("applyEditedLotesToComposicao preserva lote_original, origem_estoque_id e registra lote_historico", () => {
  const inicial = [
    {
      lote: "OF-1424-26",
      estoque_id: "est-uuid-18",
      entrada_id: "est-uuid-18",
      quantidade_l: 6000,
      quantidade_kg: 6000,
    },
    {
      lote: "OF-1500-26",
      estoque_id: "est-uuid-99",
      entrada_id: "est-uuid-99",
      quantidade_l: 4000,
      quantidade_kg: 4000,
    },
  ];

  const edit1 = applyEditedLotesToComposicao(
    inicial,
    [
      { lote_original: "OF-1424-26", lote: "OS-1826-26", volume: 6000 },
      { lote_original: "OF-1500-26", lote: "OF-1500-26", volume: 4000 },
    ],
    1
  );

  assert.equal(edit1[0].lote, "OS-1826-26");
  assert.equal(edit1[0].lote_original, "OF-1424-26");
  assert.equal(edit1[0].origem_estoque_id, "est-uuid-18");
  assert.equal(edit1[0].lote_manual, true);
  assert.equal(edit1[0].lote_historico.length, 1);
  assert.equal(edit1[0].lote_historico[0].de, "OF-1424-26");
  assert.equal(edit1[0].lote_historico[0].para, "OS-1826-26");

  // Segunda renomeação mantém lote_original imutável e acumula histórico
  const edit2 = applyEditedLotesToComposicao(
    edit1,
    [
      { lote_original: "OS-1826-26", lote: "OS-1999-26", volume: 6000 },
      { lote_original: "OF-1500-26", lote: "OF-1500-26", volume: 4000 },
    ],
    1
  );

  assert.equal(edit2[0].lote, "OS-1999-26");
  assert.equal(edit2[0].lote_original, "OF-1424-26");
  assert.equal(edit2[0].origem_estoque_id, "est-uuid-18");
  assert.equal(edit2[0].lote_historico.length, 2);
});

test("composicaoFifoNaPlaca separa origem_tanka_id de origem_estoque_id", () => {
  const transbordo = {
    codigo_transbordo: "T999",
    data: "2026-12-11",
    densidade: 1,
    origens: [
      {
        tipo_origem: "tanka",
        entrada_id: "tanka-uuid-33",
        lote: "OF-1379-26",
        volume_retirado: 5000,
      },
    ],
    destinos: [
      {
        placa: "29553-3",
        volume_total: 5000,
        peso_liquido: 5000,
      },
    ],
  };

  const rows = composicaoFifoNaPlaca(transbordo, "29553-3");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].origem_tanka_id, "tanka-uuid-33");
  assert.equal(rows[0].origem_estoque_id, null);
  assert.equal(rows[0].estoque_id, null);
  assert.equal(rows[0].lote_original, "OF-1379-26");
});

test("vasilhamesMappers normaliza IBC, faz trim de lote e preserva campos de rastreabilidade", () => {
  const tb = toDbTransbordoPayload({ tipo: "IBC - 1.000 L", lote: "\tH171Q94003 " });
  assert.equal(tb.tipo, "IBC – 1.000 L");
  assert.equal(tb.lote, "H171Q94003");

  const ind = toDbIndContainerPayload({ type: "IBC - 1.000 L", lot: "  OP-75\t" });
  assert.equal(ind.tipo, "IBC – 1.000 L");
  assert.equal(ind.lote, "OP-75");

  const comp = toDbComposicaoItem({
    lote: "OS-1826-26",
    lote_original: "OF-1424-26",
    origem_estoque_id: "est-uuid-18",
    origem_tanka_id: "tanka-uuid-33",
    lote_historico: [{ de: "OF-1424-26", para: "OS-1826-26" }],
    volume_atual: 5000,
  });
  assert.equal(comp.lote_original, "OF-1424-26");
  assert.equal(comp.origem_estoque_id, "est-uuid-18");
  assert.equal(comp.origem_tanka_id, "tanka-uuid-33");
  assert.equal(comp.lote_historico.length, 1);
});
