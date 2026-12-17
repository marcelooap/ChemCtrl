/**
 * Regressão: MP Ácido Acético Glacial deve ver tankas cadastradas como SISBRAX ACE 75.
 * Executar: npx vite-node src/modules/transbordo/lib/produtoMatch.tanka.test.mjs
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectContextosProdutoTanka,
  isClienteReda,
  mapIndContainersAsFracionadoVasilhames,
  mergeVasilhamesComIndFracionados,
  matchesProdutoOperacionalTanka,
  nomesCodigosProdutoTankaEquivalentes,
  normCodigoProduto,
  resolveProdutoFracionadoDestino,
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

  it("casa tanka do HS 8785 quando a ordem Veolia é HS 8782 DW", () => {
    const tanka = {
      id: "tanka-8785",
      produto_id: "prod-8785",
      produto_nome: "PROSOLV HS 8785",
      cliente_nome: "VEOLIA",
    };
    assert.equal(
      matchesProdutoOperacionalTanka(tanka, {
        produtoId: "prod-8782",
        produtoCodigo: "5032146",
        produtoNome: "PROSOLV HS 8782 DW",
        clienteNome: "VEOLIA",
      }),
      true
    );
  });

  it("casa tanka do HS 8782 DW quando a ordem Veolia é HS 8785", () => {
    const tanka = {
      id: "tanka-8782",
      produto_id: "prod-8782",
      produto_nome: "PROSOLV HS 8782 DW",
      cliente_nome: "VEOLIA",
    };
    assert.equal(
      matchesProdutoOperacionalTanka(tanka, {
        produtoId: "prod-8785",
        produtoCodigo: "5032146",
        produtoNome: "PROSOLV HS 8785",
        clienteNome: "VEOLIA",
      }),
      true
    );
  });

  it("não expande o par HS 8782/8785 para outro cliente", () => {
    const tanka = {
      id: "tanka-8785",
      produto_id: "prod-8785",
      produto_nome: "PROSOLV HS 8785",
      cliente_nome: "VEOLIA",
    };
    assert.equal(
      matchesProdutoOperacionalTanka(tanka, {
        produtoId: "prod-8782",
        produtoCodigo: "5032146",
        produtoNome: "PROSOLV HS 8782 DW",
        clienteNome: "BAKER HUGHES",
      }),
      false
    );
  });
});

describe("nomesCodigosProdutoTankaEquivalentes", () => {
  it("lista os dois nomes Veolia do mesmo saldo de tanka", () => {
    const equivalentes = nomesCodigosProdutoTankaEquivalentes({
      produtoNome: "PROSOLV HS 8782 DW",
      produtoCodigo: "5032146",
      clienteNome: "VEOLIA",
    });
    assert.ok(equivalentes.nomes.includes("PROSOLV HS 8785"));
    assert.ok(equivalentes.nomes.includes("PROSOLV HS 8782 DW"));
    assert.ok(equivalentes.codigos.includes("5032146"));
  });
});

describe("resolveProdutoFracionadoDestino (Reda)", () => {
  it("reconhece cliente Reda Energy", () => {
    assert.equal(isClienteReda("REDA ENERGY"), true);
    assert.equal(isClienteReda("Reda"), true);
    assert.equal(isClienteReda("BAKER HUGHES"), false);
  });

  it("DOWSIL 9902 + Reda → RO SC F656", () => {
    const ctx = resolveProdutoFracionadoDestino({
      produtoCodigo: "017490",
      produtoNome: "DOWSIL 9902",
      clienteNome: "REDA ENERGY",
    });
    assert.equal(ctx.remappedFromMp, true);
    assert.ok(String(ctx.produtoNome).includes("F656"));
    assert.equal(normCodigoProduto(ctx.produtoCodigo), "18068");
  });

  it("DOWSIL 9945 + Reda → RO SC F611", () => {
    const ctx = resolveProdutoFracionadoDestino({
      produtoCodigo: "017489",
      produtoNome: "DOWSIL 9945",
      clienteNome: "REDA ENERGY",
    });
    assert.equal(ctx.remappedFromMp, true);
    assert.ok(String(ctx.produtoNome).includes("F611"));
    assert.equal(normCodigoProduto(ctx.produtoCodigo), "18066");
  });

  it("não remapeia DOWSIL para outro cliente", () => {
    const ctx = resolveProdutoFracionadoDestino({
      produtoCodigo: "017490",
      produtoNome: "DOWSIL 9902",
      clienteNome: "BAKER HUGHES",
    });
    assert.equal(ctx.remappedFromMp, undefined);
    assert.equal(ctx.produtoNome, "DOWSIL 9902");
  });

  it("mapeia containers Ind fracionados como vasilhames", () => {
    const rows = mapIndContainersAsFracionadoVasilhames([
      {
        id: "c1",
        status: "No Pátio",
        is_fractional: true,
        container_number: "T-F656",
        barril_number: "1",
        product: "RO SC F656 (Baixo Teor)",
        client: "REDA ENERGY",
        volume: 1200,
        tare: 850,
      },
      {
        id: "c2",
        status: "No Pátio",
        is_fractional: false,
        container_number: "T-CHEIO",
        product: "RO SC F656 (Baixo Teor)",
      },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].placa, "T-F656");
    assert.equal(rows[0]._fromIndustrializacao, true);
    assert.equal(rows[0].id, null);
  });

  it("detecta fracionado por OP com complemento pendente (sem is_fractional)", () => {
    const rows = mapIndContainersAsFracionadoVasilhames(
      [
        {
          id: "c-28303",
          status: "No Pátio",
          is_fractional: false,
          container_number: "28303-3",
          barril_number: "-",
          product: "RO SC F656 (Baixo Teor)",
          client: "REDA ENERGY",
          volume: 5000,
          op_number: "OP-100",
          production_id: "prod-1",
        },
      ],
      {
        productions: [
          {
            id: "prod-1",
            op_number: "OP-100",
            fractional_supply: true,
            complement_status: "Pendente",
            volume_pendente: 1010,
            volume_apontado: 3990,
            volume: 5000,
          },
        ],
      }
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].placa, "28303-3");
    assert.equal(rows[0].barril, "");
    assert.equal(rows[0].volume, 3990);
    assert.equal(rows[0].fracionado, true);
  });

  it("promove gêmeo do pátio sem fracionado quando Ind diz fracionado", () => {
    const merged = mergeVasilhamesComIndFracionados(
      [
        {
          id: "v1",
          placa: "28303-3",
          barril: "",
          fracionado: false,
          status: "No Pátio",
          volume: 5000,
          produto_nome: "RO SC F656 (Baixo Teor)",
        },
      ],
      [
        {
          id: null,
          _indContainerId: "c-28303",
          placa: "28303-3",
          barril: "",
          fracionado: true,
          volume: 3990,
          produto_nome: "RO SC F656 (Baixo Teor)",
        },
      ]
    );
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, "v1");
    assert.equal(merged[0].fracionado, true);
    assert.equal(merged[0].volume, 3990);
  });
});
