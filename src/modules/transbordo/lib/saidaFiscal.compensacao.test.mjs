/** Falhas no meio da validação e edição concorrente. Banco simulado em memória. */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";


const { entities } = await import("@transbordo/services/entities");
const { base44 } = await import("@industrializacao/api/base44Client");
const { applySaidaFiscalToggle, resyncIndustrializacaoAfterSaidaEdit } = await import(
  "./saidaFiscal.js"
);

const item = (id, extra = {}) => ({
  item_uid: `i-${id}`,
  tipo: "ind_vasilhame",
  origem: "industrializacao",
  container_id: id,
  produto_nome: "P",
  volume_solicitado: 1000,
  quantidade_solicitada: 1000,
  validado: false,
  ...extra,
});

function cenario() {
  const db = {
    saida: {
      id: "s1",
      codigo: "S1",
      status: "aguardando",
      enviado_ao_fiscal: false,
      data_programada: "2026-12-22",
      modulo_origem: "industrializacao",
      updated_at: "t1",
      itens: [item("c1"), item("c2")],
    },
    containers: new Map(
      ["c1", "c2"].map((id) => [
        id,
        { id, container_number: id, volume: 1000, status: "No Pátio", departure_date: null },
      ])
    ),
  };
  entities.vasilhames.list = async () => [];
  entities.saidas.get = async () => structuredClone(db.saida);
  entities.saidas.update = async (_id, patch) => Object.assign(db.saida, structuredClone(patch));
  base44.entities.Container.getByIds = async (ids) =>
    ids.map((id) => structuredClone(db.containers.get(id))).filter(Boolean);
  base44.entities.Container.update = async (id, patch) =>
    Object.assign(db.containers.get(id), patch);
  return db;
}
const situacao = (db) => [...db.containers.values()].map((c) => c.status);

test("validação completa expede os vasilhames e grava a saída", async () => {
  const db = cenario();
  await applySaidaFiscalToggle(structuredClone(db.saida), true, {});
  assert.deepEqual(situacao(db), ["Expedido", "Expedido"]);
  assert.equal(db.saida.enviado_ao_fiscal, true);
});

test("falha no segundo vasilhame devolve o primeiro ao pátio", async () => {
  const db = cenario();
  const original = base44.entities.Container.update;
  base44.entities.Container.update = async (id, patch) => {
    if (id === "c2" && patch.status === "Expedido") throw new Error("queda de rede");
    return original(id, patch);
  };
  await assert.rejects(
    applySaidaFiscalToggle(structuredClone(db.saida), true, {}),
    /queda de rede/
  );
  assert.deepEqual(situacao(db), ["No Pátio", "No Pátio"]);
  assert.equal(db.saida.enviado_ao_fiscal, false);
});

test("falha ao gravar a saída desfaz a expedição", async () => {
  const db = cenario();
  entities.saidas.update = async () => {
    throw new Error("timeout");
  };
  await assert.rejects(applySaidaFiscalToggle(structuredClone(db.saida), true, {}), /timeout/);
  assert.deepEqual(situacao(db), ["No Pátio", "No Pátio"]);
});

test("resposta perdida com gravação feita não é desfeita", async () => {
  const db = cenario();
  entities.saidas.update = async (_id, patch) => {
    Object.assign(db.saida, structuredClone(patch));
    throw new Error("resposta perdida");
  };
  const res = await applySaidaFiscalToggle(structuredClone(db.saida), true, {});
  assert.equal(res.enviado_ao_fiscal, true);
  assert.deepEqual(situacao(db), ["Expedido", "Expedido"]);
});

test("saída já validada por outro usuário é recusada sem gravar", async () => {
  const db = cenario();
  const vista = structuredClone(db.saida);
  await applySaidaFiscalToggle(structuredClone(db.saida), true, {});
  let gravou = false;
  base44.entities.Container.update = async () => {
    gravou = true;
  };
  await assert.rejects(applySaidaFiscalToggle(vista, true, {}), /outro usuário/);
  assert.equal(gravou, false);
});

test("volume editado por outro usuário é recusado", async () => {
  const db = cenario();
  const vista = structuredClone(db.saida);
  db.saida.itens[0].volume_solicitado = 400;
  db.saida.updated_at = "t2";
  await assert.rejects(applySaidaFiscalToggle(vista, true, {}), /outro usuário/);
  assert.deepEqual(situacao(db), ["No Pátio", "No Pátio"]);
});

test("editar saída validada sem mexer no vasilhame não o devolve ao pátio", async () => {
  const db = cenario();
  await applySaidaFiscalToggle(structuredClone(db.saida), true, {});
  const validada = structuredClone(db.saida);
  await resyncIndustrializacaoAfterSaidaEdit(validada, validada.itens, {});
  assert.deepEqual(situacao(db), ["Expedido", "Expedido"]);
  await resyncIndustrializacaoAfterSaidaEdit(validada, [validada.itens[0]], {});
  assert.deepEqual(situacao(db), ["Expedido", "No Pátio"]);
  assert.equal(db.containers.get("c2").volume, 1000);
});
