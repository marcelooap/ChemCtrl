/** Transferência da Industrialização com falha no meio. Banco simulado em memória. */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { base44 } = await import("@industrializacao/api/base44Client");
const { chemflowSupabase } = await import("@/services/supabase/chemflow");
const { createIndTransferFromForm } = await import("./indTransferEffects.js");
const { conferirTransferAtual, fatiasParaDevolver } = await import("./transferFatias.js");
const { reconcileStuckEnvaseProductions, loadEnvaseEvidence } = await import(
  "./envaseCompletion.js"
);
const { restoreStockFromMaterials } = await import("./stockRpc.js");
const { mesmasMateriasPrimas } = await import("./lerAtual.js");
const { criarCompensacao } = await import("@shared/lib/compensacao.js");

chemflowSupabase.rpc = async (fn) => ({ data: `${fn}-1`, error: null });

function banco({ falharAoCriar = false } = {}) {
  const containers = new Map([
    [
      "a",
      {
        id: "a", container_number: "TQ-A", product: "P", type: "Isotanque", volume: 1000,
        status: "No Pátio", departure_date: null, tare: 0, net_weight: 1000, gross_weight: 1000,
        is_fractional: false, lot: "L1",
        composicao: [
          { id: "o1", container_id: "a", production_id: "op1", op_number: "OP1", lot: "L1", volume: 1000, initial_volume: 1000 },
        ],
      },
    ],
  ]);
  const transfers = new Map();
  let seq = 0;
  const E = base44.entities;
  const copia = (v) => (v ? structuredClone(v) : null);
  Object.assign(E.Container, {
    get: async (id) => copia(containers.get(id)),
    list: async () => [...containers.values()].map(copia),
    update: async (id, patch) => copia(Object.assign(containers.get(id), copia(patch))),
    create: async (row) => {
      if (falharAoCriar) throw new Error("queda de rede");
      const novo = { composicao: [], ...copia(row), id: row.id || `n${(seq += 1)}` };
      containers.set(novo.id, novo);
      return copia(novo);
    },
    delete: async (id) => containers.delete(id),
  });
  const dono = (oid) => [...containers.values()].find((c) => c.composicao.some((o) => o.id === oid));
  Object.assign(E.ContainerOrigin, {
    filter: async ({ container_id }) => copia(containers.get(container_id)?.composicao || []),
    get: async (id) => copia(dono(id)?.composicao.find((o) => o.id === id)),
    create: async (row) => {
      const novo = { ...copia(row), id: `o-${(seq += 1)}` };
      containers.get(row.container_id).composicao.push(novo);
      return copia(novo);
    },
    update: async (id, patch) => copia(Object.assign(dono(id).composicao.find((o) => o.id === id), patch)),
    delete: async (id) => {
      const c = dono(id);
      c.composicao = c.composicao.filter((o) => o.id !== id);
    },
  });
  Object.assign(E.Transfer, {
    create: async (row) => {
      transfers.set("t1", { ...copia(row), id: "t1" });
      return copia(transfers.get("t1"));
    },
    update: async (id, patch) => Object.assign(transfers.get(id), copia(patch)),
    get: async (id) => copia(transfers.get(id)),
    delete: async (id) => transfers.delete(id),
  });
  return { containers, transfers };
}
const pedido = () => ({
  form: { date: "2026-01-01", product: "P", client: "C" },
  workingOrigins: [{ container_id: "a", container_number: "TQ-A", lot: "L1", volume_used: 400 }],
  dests: [{ type: "Transbordo", placa: "TQ-B", barril: "", volume: 400, packaging_type: "Isotanque" }],
  productDensity: 1,
});

test("transferência completa guarda de qual OP saiu o volume", async () => {
  const db = banco();
  await createIndTransferFromForm(pedido());
  assert.equal(db.containers.get("a").volume, 600);
  assert.equal(db.containers.size, 2);
  const [origem] = db.transfers.get("t1").origins;
  assert.deepEqual(origem.fatias, [{ production_id: "op1", op_number: "OP1", lot: "L1", volume: 400 }]);
  assert.equal(fatiasParaDevolver(origem, 400)[0].production_id, "op1");
});

test("falha ao criar o destino devolve volume, composição e registro", async () => {
  const db = banco({ falharAoCriar: true });
  const antes = structuredClone(db.containers.get("a"));
  await assert.rejects(createIndTransferFromForm(pedido()), /queda de rede/);
  assert.deepEqual(db.containers.get("a"), antes);
  assert.equal(db.transfers.size, 0);
});

test("transferência já excluída não pode ser desfeita de novo", async () => {
  const db = banco();
  await createIndTransferFromForm(pedido());
  const vista = structuredClone(db.transfers.get("t1"));
  await conferirTransferAtual(base44.entities.Transfer, vista);
  db.transfers.delete("t1");
  await assert.rejects(conferirTransferAtual(base44.entities.Transfer, vista), /outro usuário/);
});

test("envase: leitura com falha não vira 'nada envasado' e parcial não finaliza", async () => {
  const entities = (volume) => ({
    Production: {
      filter: async () => [{ id: "op1", status: "Envase", volume: 1000 }],
      update: async (_id, patch) => ({ id: "op1", ...patch }),
    },
    Container: { filter: async () => [{ id: "c", production_id: "op1", volume }] },
    ContainerOrigin: { filter: async () => [{ id: "o", container_id: "c", production_id: "op1", volume }] },
  });
  assert.equal(await reconcileStuckEnvaseProductions(entities(400)), 0);
  assert.equal(await reconcileStuckEnvaseProductions(entities(1000)), 1);
  const quebrada = { Container: { filter: async () => { throw new Error("rede"); } } };
  await assert.rejects(loadEnvaseEvidence(quebrada, { id: "op1" }), /rede/);
});

test("MP: compara por lote e quantidade, não pela ordem", () => {
  const a = [{ stock_id: "1", mp_code: "x", qty_fiscal: 5 }, { stock_id: "2", mp_code: "y", qty_fiscal: 1 }];
  assert.equal(mesmasMateriasPrimas(JSON.stringify(a), [...a].reverse()), true);
  assert.equal(mesmasMateriasPrimas(a, [{ ...a[0], qty_fiscal: 6 }, a[1]]), false);
});

test("compensação desfaz na ordem inversa e informa o que não conseguiu", async () => {
  const ordem = [];
  const c = criarCompensacao();
  c.registrar("um", async () => ordem.push(1));
  c.registrar("dois", async () => { throw new Error("x"); });
  c.registrar("três", async () => ordem.push(3));
  assert.deepEqual(await c.desfazer(), ["dois"]);
  assert.deepEqual(ordem, [3, 1]);
  assert.deepEqual(await restoreStockFromMaterials([]), []);
});
