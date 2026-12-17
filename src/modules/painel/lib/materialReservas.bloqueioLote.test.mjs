/**
 * Executar: npx vite-node@3.2.4 src/modules/painel/lib/materialReservas.bloqueioLote.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const storage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document ??= { title: "" };
globalThis.window ??= {
  location: { href: "http://localhost/", pathname: "/", search: "", hash: "" },
  localStorage: storage,
  history: { replaceState() {} },
  document: globalThis.document,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.localStorage ??= storage;

const { aggregateEstoqueByLote } = await import("./materialReservas.js");
const { indexBloqueiosAtivos } = await import("../../../shared/lib/bloqueiosSaldo.js");

function linha(id, codigo, saldo, extra = {}) {
  return {
    id,
    estoque_produtos_id: codigo,
    cliente_id: "cli-1",
    cliente_nome: "VIBRA ENERGIA",
    produto_codigo: "1028104",
    produto_nome: "DICLORO",
    lote: "CP119704026",
    unidade_medida: "kg",
    tipo_recebimento: "embalado",
    embalado: true,
    saldo_final: saldo,
    saldo_atual: saldo,
    ...extra,
  };
}

test("lote com bloqueio granular desconta só a quantidade bloqueada e guarda o motivo", () => {
  const rows = aggregateEstoqueByLote(
    [
      linha("est-694", 694, 182, { bloqueado: true }),
      linha("est-847", 847, 84),
      linha("est-837", 837, 42),
    ],
    [
      {
        chave: "cli-1||1028104||CP119704026||kg",
        status: "ativa",
        quantidade: 112,
        cliente_id: "cli-1",
        cliente_nome: "VIBRA ENERGIA",
        produto_codigo: "1028104",
        lote: "CP119704026",
        unidade_medida: "kg",
      },
    ],
    [],
    indexBloqueiosAtivos([
      {
        id: "b1",
        legacy_estoque_id: "est-694",
        estoque_produtos_id: 694,
        tipo_local: "embalado",
        quantidade: 140,
        motivo: "Aguardando etiquetas.",
      },
    ])
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].saldoAtual, 308);
  assert.equal(rows[0].saldoReservado, 112);
  assert.equal(rows[0].saldoBloqueadoLote, 140);
  assert.equal(rows[0].saldoFinal, 56);
  assert.deepEqual(rows[0].bloqueioMotivos, ["Aguardando etiquetas."]);
});

test("lote sem bloqueio não informa saldo bloqueado", () => {
  const rows = aggregateEstoqueByLote(
    [linha("est-847", 847, 84)],
    [],
    [],
    indexBloqueiosAtivos([])
  );
  assert.equal(rows[0].saldoBloqueadoLote, 0);
  assert.deepEqual(rows[0].bloqueioMotivos, []);
  assert.equal(rows[0].saldoFinal, 84);
});
