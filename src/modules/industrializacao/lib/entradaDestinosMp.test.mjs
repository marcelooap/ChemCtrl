/**
 * Executar: node --test src/modules/industrializacao/lib/entradaDestinosMp.test.mjs
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  destinosFromTankEntries,
  normalizeLoteKey,
  pickValidacaoRowForEntrada,
} from "./entradaDestinosMp.js";

const entradaA = {
  id: "ent-740",
  id_entrada: "E740",
  produto_codigo: "1023021",
  cliente_nome: "VIBRA ENERGIA",
  lote: "0591/26E",
  quantidade: 34340,
  lotes: [{ ind_mp_id: "mp-740", quantidade: 34340 }],
};

const entradaB = {
  id: "ent-737",
  id_entrada: "E737",
  produto_codigo: "1023021",
  cliente_nome: "VIBRA ENERGIA",
  lote: "0591/26E",
  quantidade: 33460,
  lotes: [{ ind_mp_id: "mp-737", quantidade: 33460 }],
};

const validacaoA = {
  id: "val-a",
  entrada_id: "ent-740",
  estoque_mp_ids: ["mp-740"],
  produto_codigo: "1023021",
  cliente_nome: "VIBRA ENERGIA",
  quantidade: 34340,
};

const validacaoB = {
  id: "val-b",
  entrada_id: "ent-737",
  estoque_mp_ids: ["mp-737"],
  produto_codigo: "1023021",
  cliente_nome: "VIBRA ENERGIA",
  quantidade: 33460,
};

describe("destinosFromTankEntries", () => {
  it("converte tank_entries do estoque de MP em destinos de Tankagem", () => {
    const destinos = destinosFromTankEntries([
      { tank_name: "TANKA 40", volume: 1454, mass: 1520 },
      { tank_name: "TANKA 39", volume: 19422, mass: 20300 },
    ]);
    assert.equal(destinos.length, 2);
    assert.equal(destinos[0].tanka_codigo, "TANKA 40");
    assert.equal(destinos[0].volume, 1454);
    assert.equal(destinos[0].tipo_embalagem, "Tankagem");
    assert.equal(destinos[1].tanka_codigo, "TANKA 39");
  });

  it("agrega volumes da mesma tanka", () => {
    const destinos = destinosFromTankEntries([
      { tank_name: "TANKA 40", volume: 1000, mass: 1000 },
      { tank_name: "TANKA 40", volume: 454, mass: 520 },
    ]);
    assert.equal(destinos.length, 1);
    assert.equal(destinos[0].volume, 1454);
    assert.equal(destinos[0].peso_liquido, 1520);
  });
});

describe("pickValidacaoRowForEntrada", () => {
  it("não mistura E740 e E737 com o mesmo lote/cliente", () => {
    const rows = [validacaoA, validacaoB];
    assert.equal(
      pickValidacaoRowForEntrada(entradaA, rows, ["mp-740"])?.id,
      "val-a"
    );
    assert.equal(
      pickValidacaoRowForEntrada(entradaB, rows, ["mp-737"])?.id,
      "val-b"
    );
  });

  it("usa quantidade quando falta vínculo por id/mp", () => {
    const rows = [
      { ...validacaoA, entrada_id: null, estoque_mp_ids: [] },
      { ...validacaoB, entrada_id: null, estoque_mp_ids: [] },
    ];
    assert.equal(
      pickValidacaoRowForEntrada({ ...entradaA, lotes: [] }, rows)?.id,
      "val-a"
    );
    assert.equal(
      pickValidacaoRowForEntrada({ ...entradaB, lotes: [] }, rows)?.id,
      "val-b"
    );
  });

  it("retorna null quando produto+cliente é ambíguo", () => {
    const rows = [
      {
        id: "val-x",
        produto_codigo: "1023021",
        cliente_nome: "VIBRA ENERGIA",
        quantidade: 0,
      },
      {
        id: "val-y",
        produto_codigo: "1023021",
        cliente_nome: "VIBRA ENERGIA",
        quantidade: 0,
      },
    ];
    assert.equal(
      pickValidacaoRowForEntrada(
        {
          produto_codigo: "1023021",
          cliente_nome: "VIBRA ENERGIA",
          quantidade: 0,
        },
        rows
      ),
      null
    );
  });

  it("casa lote com espaços (0591 / 26E ≡ 0591/26E) via NF ou quantidade", () => {
    assert.equal(normalizeLoteKey("0591 / 26E"), "0591/26E");
    const entrada = {
      id: "ent-752",
      id_entrada: "E752",
      produto_codigo: "1023021",
      cliente_nome: "VIBRA ENERGIA",
      lote: "0591/26E",
      nota_fiscal: "159373",
      quantidade: 33230,
    };
    const rows = [
      {
        id: "val-other",
        entrada_id: null,
        lote: "0591/26E",
        produto_codigo: "1023021",
        cliente_nome: "VIBRA ENERGIA",
        quantidade: 33390,
        entrada_payload: { nota_fiscal: "159319", granel_ticket: "02992" },
      },
      {
        id: "val-752",
        entrada_id: null,
        lote: "0591 / 26E",
        produto_codigo: "1023021",
        cliente_nome: "VIBRA ENERGIA",
        quantidade: 33230,
        entrada_payload: {
          nota_fiscal: "159373",
          granel_ticket: "03010",
          granel_peso_liquido: 33100,
        },
      },
    ];
    assert.equal(pickValidacaoRowForEntrada(entrada, rows)?.id, "val-752");
  });
});
