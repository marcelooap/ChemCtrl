/** Prévia de correções: simular não grava; gravar conta o que o banco confirmou. */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { criarMonitorGravacoes, juntarPendentes } = await import("./monitorGravacoes.js");
const { unifyDuplicateVasilhames } = await import("@transbordo/lib/vasilhameComposicao");
const { healStaleFractionalMpVolumes } = await import(
  "@industrializacao/lib/syncProductionMpVolumes"
);

const linhas = () => [
  { id: "a", placa: "TQ-1", barril: "", tipo: "Vasilhame", status: "No Pátio", volume: 3000, codigo: "T1", lote: "L1", fracionado: true, created_at: "2026-01-01" },
  { id: "b", placa: "TQ-1", barril: "", tipo: "Vasilhame", status: "No Pátio", volume: 5000, codigo: "T2", lote: "L2", fracionado: false, created_at: "2026-01-02" },
];
function banco() {
  const chamadas = [];
  const dados = new Map(linhas().map((r) => [r.id, r]));
  const gravar = (nome) => async (...args) => { chamadas.push([nome, ...args]); return { id: args[0], ...args[1] }; };
  return {
    chamadas,
    entities: {
      vasilhames: {
        list: async () => [...dados.values()],
        get: async (id) => dados.get(id) || null,
        filter: async (q) => [...dados.values()].filter((r) => Object.entries(q).every(([k, v]) => r[k] === v)),
        update: gravar("update"), delete: gravar("delete"), create: gravar("create"), bulkUpdate: gravar("bulkUpdate"),
        limparTudo: gravar("limparTudo"),
      },
    },
  };
}

test("simulação não grava e as leituras enxergam a mudança", async () => {
  const db = banco();
  const m = criarMonitorGravacoes(db.entities);
  const v = m.entities.vasilhames;
  assert.equal((await v.update("a", { volume: 3100 })).lote, "L1");
  await v.update("b", { volume: 5000 });
  await v.delete("b");
  const nova = await v.create({ placa: "TQ-2" });
  assert.deepEqual((await v.list()).map((r) => [r.id, r.volume]), [["a", 3100], [nova.id, undefined]]);
  assert.equal(await v.get("b"), null);
  await assert.rejects(v.limparTudo(), /não permitida/);
  assert.deepEqual(db.chamadas, []);
  assert.deepEqual(m.pendentes().map((p) => p.acao), ["alterar", "excluir", "criar"]);
  assert.deepEqual(m.pendentes()[0].campos, [{ campo: "volume", antes: 3000, depois: 3100 }]);
});

test("alterar para o mesmo valor não vira pendência", async () => {
  const m = criarMonitorGravacoes(banco().entities, { seed: { vasilhames: linhas() } });
  await m.entities.vasilhames.bulkUpdate([{ id: "a", volume: 3000 }]);
  assert.deepEqual(m.pendentes(), []);
});

test("unificação de tanque: a prévia lista e o banco fica intacto", async () => {
  const db = banco();
  const m = criarMonitorGravacoes(db.entities, { seed: { vasilhames: linhas() } });
  await unifyDuplicateVasilhames(linhas(), m.entities);
  assert.deepEqual(db.chamadas, []);
  assert.ok(juntarPendentes(m, m).some((p) => p.acao === "excluir"));
});

test("modo real grava e conta falhas", async () => {
  const db = banco();
  db.entities.vasilhames.delete = async () => { throw new Error("bloqueado"); };
  const m = criarMonitorGravacoes(db.entities, { simular: false });
  await m.entities.vasilhames.bulkUpdate([]);
  await m.entities.vasilhames.update("a", { volume: 1 });
  await assert.rejects(m.entities.vasilhames.delete("b"));
  assert.equal(m.resultado.feitas, 1);
  assert.deepEqual(m.resultado.falhas, ["vasilhames: bloqueado"]);
});

test("prévia em andamento não substitui a gravação real", async () => {
  const producoes = [{ id: "x", fractional_supply: false }];
  const a = healStaleFractionalMpVolumes({ entities: {}, productions: producoes });
  const b = healStaleFractionalMpVolumes({ entities: {}, productions: producoes });
  assert.notEqual(a, b);
  assert.deepEqual(await Promise.all([a, b]), [0, 0]);
});
