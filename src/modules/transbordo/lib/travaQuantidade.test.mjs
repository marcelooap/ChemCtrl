/** Não transborda mais que o recebido nem sai mais que o existente. */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { criarSupabaseFalso } from "@shared/test/supabaseFalso.mjs";

const { chemflowSupabase } = await import("@/services/supabase/chemflow");
const { entities } = await import("@transbordo/services/entities");
const { persistTransbordo } = await import("./persistTransbordo.js");
const { applySaidaFiscalToggle, resyncTransbordoStockAfterSaidaEdit } = await import("./saidaFiscal.js");
const { conferirOrigensDoTransbordo } = await import("./travaQuantidade.js");

const uuid = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const GRANEL = uuid(1), EMB = uuid(2), TANQUE = uuid(3), SAIDA = uuid(4), OUTRA = uuid(5), OP = uuid(6);
const PRODUTO = uuid(7), CLIENTE = uuid(8);

const linhaEstoque = (id, legacy, extra) => ({
  id, legacy_estoque_id: legacy, legacy_entrada_id: uuid(100 + id), id_entrada: `E${id}`, origem: "ARMAZENAGEM",
  produto_id: PRODUTO, produto_nome: "P", produto_codigo: "P1", cliente_id: CLIENTE, cliente_nome: "C",
  densidade: "1", updated_at: "v1", ...extra,
});
const op = (id, tipo, origem, volume, extra = {}) => ({
  id, codigo_transbordo: `T${id.slice(-2)}`, origem_modulo: "TRANSBORDO", data: "2026-01-01", densidade: "1",
  produto_id: PRODUTO, produto_nome: "P", produto_codigo: "P1", cliente_id: CLIENTE, cliente_nome: "C",
  volume_total: volume, operadores: [], updated_at: "v1",
  origens: [{ _uid: "o", tipo_origem: tipo, entrada_id: origem, lote: "L1", volume_retirado: volume, unidade_medida: "L", ...extra }],
  destinos: [{ origem_uid: "o", tipo_embalagem: "Vasilhame", placa: "NOVO", barril: "", volume, volume_total: volume, tara: 1 }],
});
const saida = (itens, extra = {}) => ({
  id: SAIDA, codigo: "S1", status: "aguardando", enviado_ao_fiscal: false, modulo_origem: "chemflow",
  updated_at: "v1", itens, ...extra,
});
const validada = { status: "enviado_fiscal", enviado_ao_fiscal: true };
const itemTanque = (volume) => ({
  item_uid: "a", tipo: "convencional", origem: "transbordo", vasilhame_id: TANQUE, vasilhame_placa: "TQ-1",
  produto_nome: "P", volume_solicitado: volume, quantidade_solicitada: volume,
});
const itemEmb = (qtd) => ({
  item_uid: "b", tipo: "embalado", origem: "transbordo", entrada_id: EMB, lote: "L2", produto_nome: "P",
  quantidade_solicitada: qtd,
});

let falso;
function montar({ transbordos = [], saidas = [], tanque = {} } = {}) {
  falso = criarSupabaseFalso({
    "01_estoque_produtos": [
      linhaEstoque(1, GRANEL, { lote: "L1", unidade_medida: "L", tipo_recebimento: "GRANEL", saldo_inicial: 1000, saldo_final: 1000 }),
      linhaEstoque(2, EMB, { lote: "L2", unidade_medida: "kg", tipo_recebimento: "EMBALADO", saldo_inicial: 500, saldo_final: 500 }),
    ],
    "01_vasilhames": [{
      id: TANQUE, origem: "TRANSBORDO", placa: "TQ-1", barril: "", tipo: "Vasilhame", status: "No Pátio",
      volume: 800, peso_liquido: 800, densidade: "1", produto_id: PRODUTO, produto_nome: "P", produto_codigo: "P1",
      cliente_id: CLIENTE, lote: "L1", composicao: [{ lote: "L1", quantidade_l: 800, quantidade_kg: 800 }], updated_at: "v1", ...tanque,
    }],
    "01_transbordos": transbordos,
    t_saidas: saidas,
  });
  chemflowSupabase.from = falso.from;
  chemflowSupabase.rpc = async () => ({ data: null, error: null });
}
async function recusaSemGravar(acao, padrao) {
  const antes = falso.foto();
  await assert.rejects(acao, padrao);
  assert.equal(falso.estado.gravacoes, 0);
  assert.deepEqual(falso.foto(), antes);
}
const novo = (tipo, origem, volume, extra) => {
  const { id: _id, codigo_transbordo: _c, updated_at: _u, ...data } = op(uuid(50), tipo, origem, volume, extra);
  return data;
};
const validar = async () => applySaidaFiscalToggle(await entities.saidas.get(SAIDA), true, {
  vasilhames: await entities.vasilhames.list(),
});

test("transbordo maior que o recebido é recusado; o total recebido passa", async () => {
  montar();
  await recusaSemGravar(persistTransbordo({ data: novo("entrada", GRANEL, 1200) }), /só há 1\.000 L a transbordar/);
  await persistTransbordo({ data: novo("entrada", GRANEL, 1000) });
  assert.equal(falso.foto()["01_transbordos"].length, 1);
});

test("conta o transbordo que outro usuário gravou depois que a tela abriu", async () => {
  montar({ transbordos: [op(OP, "entrada", GRANEL, 700)] });
  await recusaSemGravar(
    persistTransbordo({ data: novo("entrada", GRANEL, 400), transbordos: [] }),
    /só há 300 L/
  );
});

test("duas origens do mesmo lote são somadas", async () => {
  montar();
  const data = novo("entrada", GRANEL, 600);
  data.origens.push({ ...data.origens[0], _uid: "o2" });
  data.destinos.push({ ...data.destinos[0], origem_uid: "o2", placa: "NOVO2" });
  await recusaSemGravar(persistTransbordo({ data }), /retira 1\.200 L/);
});

test("lote embalado desconta o que já saiu", async () => {
  montar({ saidas: [saida([{ ...itemEmb(300), validado: true }], validada)] });
  const kg = { embalado: true, unidade_medida: "kg" };
  await recusaSemGravar(persistTransbordo({ data: novo("embalado", EMB, 250, kg) }), /só há 200 kg/);
  await conferirOrigensDoTransbordo({ operacao: novo("embalado", EMB, 200, kg) });
});

test("origem tanque: limite é o conteúdo atual, e tanque expedido não serve", async () => {
  montar();
  await recusaSemGravar(conferirOrigensDoTransbordo({ operacao: novo("vasilhame", TANQUE, 900) }), /só há 800 L/);
  await conferirOrigensDoTransbordo({ operacao: novo("vasilhame", TANQUE, 800) });
  montar({ tanque: { status: "Expedido", data_saida: "2026-01-02" } });
  await recusaSemGravar(conferirOrigensDoTransbordo({ operacao: novo("vasilhame", TANQUE, 100) }), /só há 0 L/);
});

test("edição: aumento acima do recebido é recusado; reduzir registro antigo é aceito", async () => {
  montar({ transbordos: [op(OP, "entrada", GRANEL, 900)] });
  const [atual] = await entities.transbordos.list();
  const anterior = { ...atual, origens: atual.origens.map((o) => ({ ...o, volume_retirado: 1500 })) };
  const com = (v) => ({ ...atual, origens: atual.origens.map((o) => ({ ...o, volume_retirado: v })) });
  await conferirOrigensDoTransbordo({ operacao: com(1000), anterior: atual, transbordos: [atual] });
  await assert.rejects(
    conferirOrigensDoTransbordo({ operacao: com(1100), anterior: atual, transbordos: [atual] }),
    /só há 1\.000 L/
  );
  await conferirOrigensDoTransbordo({ operacao: com(1400), anterior, transbordos: [anterior] });
});

test("envase da tanka não conta de novo como retirada do lote", async () => {
  const daTanka = op(OP, "tanka", uuid(60), 900, { estoque_id: GRANEL });
  montar();
  await conferirOrigensDoTransbordo({ operacao: novo("entrada", GRANEL, 1000), transbordos: [daTanka] });
});

test("saída maior que o conteúdo do tanque é recusada; o conteúdo todo sai", async () => {
  montar({ saidas: [saida([itemTanque(1000)])] });
  await recusaSemGravar(validar(), /leva 1\.000, mas só há 800/);
  montar({ saidas: [saida([itemTanque(800)])] });
  await validar();
  assert.equal(falso.foto()["01_vasilhames"][0].status, "Expedido");
  assert.equal(falso.foto().t_saidas[0].enviado_ao_fiscal, true);
});

test("tanque com kg gravado no campo de litros não é barrado", async () => {
  // 1.000 L de densidade 0,8 gravados como 800.
  montar({ saidas: [saida([itemTanque(1000)])], tanque: { densidade: "0.8" } });
  await validar();
  assert.equal(falso.foto().t_saidas[0].enviado_ao_fiscal, true);
});

test("mesmo tanque não sai em duas saídas; baixa manual do próprio tanque é aceita", async () => {
  const expedido = { status: "Expedido", data_saida: "2026-01-02" };
  const outra = { ...saida([{ ...itemTanque(800), validado: true }], validada), id: OUTRA, codigo: "S2" };
  montar({ saidas: [saida([itemTanque(800)]), outra], tanque: expedido });
  await recusaSemGravar(validar(), /já saiu em outra operação/);
  montar({ saidas: [saida([itemTanque(800)])], tanque: expedido });
  await validar();
  assert.equal(falso.foto().t_saidas[0].enviado_ao_fiscal, true);
});

test("saída embalada desconta o que foi transbordado", async () => {
  const transbordado = op(OP, "embalado", EMB, 300, { embalado: true, unidade_medida: "kg" });
  montar({ saidas: [saida([itemEmb(250)])], transbordos: [transbordado] });
  await recusaSemGravar(validar(), /leva 250 kg, mas só há 200 kg/);
  montar({ saidas: [saida([itemEmb(200)])], transbordos: [transbordado] });
  await validar();
  assert.equal(falso.foto().t_saidas[0].enviado_ao_fiscal, true);
});

test("editar saída validada não aumenta além do que restou no tanque", async () => {
  const anterior = saida([{ ...itemTanque(300), validado: true }], validada);
  montar({ saidas: [anterior], tanque: { volume: 500 } });
  await recusaSemGravar(
    resyncTransbordoStockAfterSaidaEdit(anterior, [{ ...itemTanque(900), validado: true }], {}),
    /só há 800/
  );
});
