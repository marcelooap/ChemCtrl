import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alinharLoteGranel, sincronizarLoteGranelEditado } from "./loteGranelValidacao.js";
import { formatLoteColuna } from "./loteColuna.js";
import { presentVasilhameAsValidacao } from "../services/validacaoUnificadaRules.js";

const granel = (cabecalho, item = cabecalho) => ({ lote: cabecalho, lotes: [{ lote: item }] });
const transbordo = (lote) => ({
  origens: [
    {
      tipo_origem: "entrada",
      entrada_id: "__PENDING_GRANEL__::0",
      entrada_codigo: `GRANEL (NF 1) — Lote ${lote}`,
      lote,
    },
  ],
  destinos: [{ lote, composicao: [{ lote, origem_index: 0, quantidade_l: 10 }] }],
});
const view = ({ lote, g, t, validacao = "PENDENTE" }) =>
  presentVasilhameAsValidacao({
    id: "v1",
    origem: "TRANSBORDO",
    validacao,
    lote,
    validacao_meta: { tipo: "granel_transbordo", granel_payload: g, transbordo_payload: t },
  });

describe("alinharLoteGranel", () => {
  it("mostra só o lote editado quando a origem ficou com o antigo", () => {
    const v = view({ lote: "BRAC906697", g: granel("BRAC906697"), t: transbordo("BRAC 906697") });
    assert.equal(formatLoteColuna(v).label, "BRAC906697");
    assert.deepEqual(v.transbordo_payload, transbordo("BRAC906697"));
    assert.equal(v.validacao_meta.transbordo_payload.origens[0].lote, "BRAC 906697");
  });

  it("usa o lote da entrada quando só o cabeçalho ficou defasado", () => {
    const v = view({ lote: "PENDENTE", g: granel("PENDENTE", "0500"), t: transbordo("PENDENTE") });
    assert.equal(v.lote, "0500");
    assert.deepEqual(v.granel_payload, granel("0500"));
  });

  it("respeita correção feita depois na coluna do registro", () => {
    const v = view({ lote: "OF-1", g: granel("x"), t: transbordo("x"), validacao: "VALIDADO" });
    assert.equal(formatLoteColuna(v).label, "OF-1");
  });

  it("não recria payloads já alinhados", () => {
    const g = granel("A");
    const t = transbordo("A");
    const r = alinharLoteGranel({ tipo: "granel_transbordo", lote: "A", granel: g, transbordo: t });
    assert.equal(r.granel, g);
    assert.equal(r.transbordo, t);
  });

  it("preserva operações com vários lotes ou origem de estoque", () => {
    const multi = { lote: "A", lotes: [{ lote: "A" }, { lote: "B" }] };
    const v = view({ lote: "A", g: multi, t: transbordo("A") });
    assert.equal(formatLoteColuna(v).label, "02 lotes");

    const t = { origens: [{ tipo_origem: "tanka", entrada_id: "tk1", lote: "B" }] };
    const r = alinharLoteGranel({ tipo: "granel_transbordo", lote: "A", granel: granel("A"), transbordo: t });
    assert.equal(r.transbordo, t);
    assert.equal(alinharLoteGranel({ tipo: "transbordo", lote: "A", granel: null, transbordo: t }).lote, "A");
  });
});

describe("sincronizarLoteGranelEditado", () => {
  const atual = view({ lote: "ANTIGO", g: granel("ANTIGO"), t: transbordo("ANTIGO") });
  const esperado = { lote: "NOVO", granel: granel("NOVO"), transbordo: transbordo("NOVO") };

  it("propaga a edição do Resumo", () => {
    const r = sincronizarLoteGranelEditado(atual, {
      lote: "NOVO ",
      granel: granel("NOVO "),
      transbordo: transbordo("ANTIGO"),
    });
    assert.deepEqual(r, esperado);
  });

  it("propaga a edição feita no envase", () => {
    const r = sincronizarLoteGranelEditado(atual, {
      granel: granel("NOVO", "ANTIGO"),
      transbordo: transbordo("NOVO"),
    });
    assert.deepEqual(r, esperado);
  });

  it("mantém o lote atual quando ele não foi editado", () => {
    const r = sincronizarLoteGranelEditado(atual, {
      lote: null,
      granel: granel("ANTIGO"),
      transbordo: transbordo("ANTIGO"),
    });
    assert.equal(r.lote, "ANTIGO");
  });

  it("não altera lote próprio de um destino", () => {
    const t = { ...transbordo("ANTIGO"), destinos: [{ lote: "OUTRO" }] };
    const r = sincronizarLoteGranelEditado(atual, { lote: "NOVO", granel: granel("NOVO"), transbordo: t });
    assert.equal(r.transbordo.destinos[0].lote, "OUTRO");
  });
});
