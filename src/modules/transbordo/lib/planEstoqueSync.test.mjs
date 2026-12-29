import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { planEstoqueSync } from "@transbordo/lib/cascadeEntradaUpdate";

const A = { id: "est-A", lote: "A", nota_fiscal: "1", created_at: "2026-01-01T10:00:00Z" };
const B = { id: "est-B", lote: "B", nota_fiscal: "1", created_at: "2026-01-01T10:00:01Z" };
const C = { id: "est-C", lote: "C", nota_fiscal: "1", created_at: "2026-01-01T10:00:02Z" };

test("remover o primeiro lote não troca o registro dos demais", () => {
  const plan = planEstoqueSync([A, B, C], [
    { _estoqueId: "est-B", lote: "B" },
    { _estoqueId: "est-C", lote: "C" },
  ]);
  assert.deepEqual(plan.updates.map((u) => [u.id, u.lote]), [["est-B", "B"], ["est-C", "C"]]);
  assert.deepEqual(plan.deletes.map((d) => d.id), ["est-A"]);
  assert.equal(plan.updates.some((u) => "_estoqueId" in u), false);
});

test("mesmo número de lote em dois registros: vale o id", () => {
  const A2 = { ...B, id: "est-A2", lote: "A" };
  const plan = planEstoqueSync([A, A2], [{ _estoqueId: "est-A2", lote: "A", saldo_inicial: 5 }]);
  assert.deepEqual(plan.updates.map((u) => u.id), ["est-A2"]);
  assert.deepEqual(plan.deletes.map((d) => d.id), ["est-A"]);
});

test("lote novo sem id é criado e o renomeado mantém o registro", () => {
  const plan = planEstoqueSync([A], [{ lote: "N" }, { _estoqueId: "est-A", lote: "A-corrigido" }]);
  assert.deepEqual(plan.creates.map((c) => c.lote), ["N"]);
  assert.deepEqual(plan.updates.map((u) => [u.id, u.lote]), [["est-A", "A-corrigido"]]);
  assert.equal(plan.deletes.length, 0);
});

test("id inexistente interrompe em vez de gravar em outro lote", () => {
  assert.throws(() => planEstoqueSync([A], [{ _estoqueId: "est-X", lote: "X" }]), /outro usuário/);
});

test("sem id: identidade do lote e, com contagem igual, a ordem", () => {
  const porLote = planEstoqueSync([A, B, C], [
    { lote: "B", nota_fiscal: "1" },
    { lote: "C", nota_fiscal: "1" },
  ]);
  assert.deepEqual(porLote.updates.map((u) => u.id), ["est-B", "est-C"]);
  assert.deepEqual(porLote.deletes.map((d) => d.id), ["est-A"]);
  const renomeado = planEstoqueSync([A], [{ lote: "Z", nota_fiscal: "1" }]);
  assert.deepEqual(renomeado.updates.map((u) => u.id), ["est-A"]);
  assert.throws(() => planEstoqueSync([A, B], [{ lote: "Z", nota_fiscal: "1" }]), /identificar qual lote/);
});
