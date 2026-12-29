/** Filtros de gravação em massa, limite de RPC e lançamento misto da Industrialização. */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { criarSupabaseFalso } from "@shared/test/supabaseFalso.mjs";

const { chemflowSupabase } = await import("@/services/supabase/chemflow");
const { assertBulkFilter } = await import("./bulkFilter.js");
const { classifyRpc } = await import("@industrializacao/lib/rateLimitConfig");
const { base44 } = await import("@industrializacao/api/base44Client");

test("gravação em massa sem filtro é recusada", () => {
  for (const vazio of [{}, null, { transbordo_id: undefined }]) {
    assert.throws(() => assertBulkFilter(vazio, "teste"));
  }
  assertBulkFilter({ transbordo_id: "x" }, "teste");
});

test("RPC desconhecida conta como gravação", () => {
  assert.equal(classifyRpc("ep_transferir_modalidade"), "write");
  assert.equal(classifyRpc("get_dashboard"), "read");
});

test("transbordo com expedição: falha em qualquer gravação não deixa sobra", async () => {
  const pedido = {
    date: "2026-01-01",
    product: "P",
    transfer_number: "T1",
    origins: [{ container_id: "a", volume_used: 10 }],
    destinations: [
      { type: "Transbordo", placa: "A", volume: 4 },
      { type: "Expedição", placa: "B", volume: 3 },
      { type: "Expedição", placa: "C", volume: 3 },
    ],
  };
  for (const n of [1, 2, 3]) {
    const falso = criarSupabaseFalso();
    chemflowSupabase.from = falso.from;
    falso.estado.falharNaGravacao = n;
    await assert.rejects(base44.entities.Transfer.create(pedido), /queda de rede/);
    assert.deepEqual(falso.foto(), {}, `gravação ${n}`);
  }
  const falso = criarSupabaseFalso();
  chemflowSupabase.from = falso.from;
  const criado = await base44.entities.Transfer.create(pedido);
  assert.equal(criado.expedicoesVinculadas.length, 2);
  assert.equal(falso.foto()["01_expedicao"].length, 2);
});
