/** Recálculo de saldo: versão da linha, falha de leitura e lotes que dividem tanque. */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { chemflowSupabase } = await import("@/services/supabase/chemflow");
// Tabela de ajustes manuais vazia.
const consulta = { select: () => consulta, order: () => consulta, range: async () => ({ data: [], error: null }) };
chemflowSupabase.from = () => consulta;
const { entities } = await import("@transbordo/services/entities");
const { ESTOQUE_CONFLITO } = await import("@transbordo/services/estoqueProdutos");
const { syncEstoqueSaldos, computeEstoqueSaldoDetalhe, listSaidasSemVasilhame } = await import(
  "./estoqueSaldo.js"
);

const lote = (extra) => ({
  id: "e1",
  codigo_estoque: 1,
  saldo_inicial: 1000,
  quantidade: 1000,
  saldo_final: 1000,
  unidade_medida: "kg",
  embalado: true,
  tipo_recebimento: "embalado",
  produto_nome: "P",
  produto_codigo: "P1",
  cliente_id: "c",
  lote: "L1",
  updated_at: "v1",
  ...extra,
});
const saidaEmb = (qtd) => ({
  id: "s1",
  codigo: "S1",
  enviado_ao_fiscal: true,
  status: "enviado_fiscal",
  itens: [{ tipo: "embalado", entrada_id: "e1", quantidade_solicitada: qtd, validado: true }],
});
const vazio = async () => [];

test("conflito de versão relê e recalcula", async () => {
  let linha = lote();
  let saidas = [saidaEmb(100)];
  const gravados = [];
  entities.transbordos.list = vazio;
  entities.vasilhames.list = vazio;
  entities.saidas.list = async () => saidas;
  entities.estoque.list = async () => [structuredClone(linha)];
  entities.estoque.bulkUpdate = async (patches, { expectedUpdatedAtById }) => {
    if (linha.updated_at === "v1") {
      // Outro usuário grava entre a leitura e a escrita.
      saidas = [saidaEmb(400)];
      linha = { ...linha, updated_at: "v2" };
    }
    if (expectedUpdatedAtById.get("e1") !== linha.updated_at) {
      throw Object.assign(new Error("conflito"), { code: ESTOQUE_CONFLITO, ids: ["e1"] });
    }
    gravados.push(...patches);
  };
  const [res] = await syncEstoqueSaldos(["e1"]);
  assert.equal(res.saldo_final, 600);
  assert.deepEqual(gravados.map((p) => p.saldo_final), [600]);
});

test("lotes do mesmo tanque: calcular só o segundo não toma o volume do primeiro", async () => {
  const granel = (id, codigo) =>
    lote({
      id,
      codigo_estoque: codigo,
      saldo_inicial: 600,
      quantidade: 600,
      saldo_final: 600,
      unidade_medida: "L",
      densidade: 1,
      embalado: false,
      tipo_recebimento: "granel",
      lote: "LX",
      lotes: [{}],
    });
  const a = granel("a", 1);
  const b = granel("b", 2);
  const tanque = {
    id: "v", transbordo_id: "t", numero_op: "T1", placa: "BBB", tipo: "Isotanque",
    volume: 1000, densidade: 1, status: "No Pátio", data_saida: null, lote: "LX",
    cliente_id: "c", produto_codigo: "P1", produto_nome: "P",
    composicao: [{ lote: "LX", quantidade_l: 1000, quantidade_kg: 1000 }],
  };
  const op = {
    id: "t", codigo_transbordo: "T1", volume_total: 1200,
    origens: [
      { entrada_id: "a", quantidade: 600, lote: "LX" },
      { entrada_id: "b", quantidade: 600, lote: "LX" },
    ],
    destinos: [{ placa: "BBB", volume: 1000, massa: 1000 }],
  };
  const opcoes = {
    allEstoque: [b, a], allTransbordos: [op], allSaidas: [],
    allVasilhames: [tanque], ajustesManuais: [],
  };
  const gravar = async (ids) => {
    const patches = new Map();
    entities.estoque.bulkUpdate = async (rows) => rows.forEach((r) => patches.set(r.id, r));
    await syncEstoqueSaldos(ids, opcoes);
    return patches;
  };
  const todos = await gravar(null);
  const soB = await gravar(["b"]);
  assert.deepEqual(soB.get("b"), todos.get("b"));
  assert.equal(soB.has("a"), false);
});

test("saída maior que a entrada: saldo zero e excedente informado", () => {
  const { saldo, excedente } = computeEstoqueSaldoDetalhe(lote(), [], [saidaEmb(1300)], []);
  assert.deepEqual([saldo, excedente], [0, 300]);
  const normal = computeEstoqueSaldoDetalhe(lote(), [], [saidaEmb(400)], []);
  assert.deepEqual([normal.saldo, normal.excedente], [600, 0]);
});

test("saída validada com vasilhame excluído é listada", () => {
  const saida = {
    ...saidaEmb(1),
    itens: [{ tipo: "convencional", vasilhame_id: "v1", validado: true, vasilhame_placa: "AAA" }],
  };
  assert.equal(listSaidasSemVasilhame([saida], [{ id: "v1" }]).length, 0);
  assert.deepEqual(listSaidasSemVasilhame([saida], []).map((s) => s.placa), ["AAA"]);
});
