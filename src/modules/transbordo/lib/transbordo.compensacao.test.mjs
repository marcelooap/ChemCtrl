/**
 * Editar ou excluir transbordo: falha em QUALQUER gravação devolve o banco ao
 * estado inicial. Serviços reais sobre um Supabase em memória.
 */
import "@shared/test/navegadorFalso.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { criarSupabaseFalso } from "@shared/test/supabaseFalso.mjs";

const { chemflowSupabase } = await import("@/services/supabase/chemflow");
const { entities } = await import("@transbordo/services/entities");
const { entidadesComDesfazer } = await import("./gravacoesComDesfazer.js");
const { comCompensacao } = await import("@shared/lib/compensacao.js");
const { persistTransbordo } = await import("./persistTransbordo.js");
const { excluirTransbordo } = await import("./excluirTransbordo.js");

const uuid = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OP = uuid(1), TANQUE = uuid(2), PRODUTO = uuid(3), CLIENTE = uuid(4), SAIDA = uuid(5), ESTOQUE = uuid(6);
const comp = (l) => [{ transbordo_codigo: "T1", lote: "L1", quantidade_l: l, quantidade_kg: l }];

const inicial = () => ({
  "01_transbordos": [
    {
      id: OP, codigo_transbordo: "T1", origem_modulo: "TRANSBORDO", data: "2026-01-01",
      produto_id: PRODUTO, produto_nome: "P", produto_codigo: "P1", cliente_id: CLIENTE, cliente_nome: "C",
      densidade: "1", volume_total: 1000, massa_total: 1000, operadores: [], updated_at: "v1", validacao: null,
      origens: [{ tipo_origem: "entrada", entrada_id: ESTOQUE, lote: "L1", volume_retirado: 1000, unidade_medida: "L" }],
      destinos: [{ tipo_embalagem: "Vasilhame", placa: "TQ-1", barril: "", volume: 1000, volume_total: 1000, tara: 0 }],
    },
  ],
  "01_vasilhames": [
    {
      id: TANQUE, origem: "TRANSBORDO", transbordo_id: OP, numero_op: "T1", placa: "TQ-1", barril: "",
      tipo: "Vasilhame", status: "No Pátio", volume: 1000, peso_liquido: 1000, produto_id: PRODUTO, produto_nome: "P",
      produto_codigo: "P1", cliente_id: CLIENTE, densidade: "1", lote: "L1", composicao: comp(1000), updated_at: "v1",
    },
  ],
  t_saidas: [{ id: SAIDA, codigo: "S1", status: "Pendente", itens: [{ tipo: "convencional", vasilhame_id: TANQUE }] }],
  "01_estoque_produtos": [
    {
      id: 89, legacy_estoque_id: ESTOQUE, legacy_entrada_id: uuid(9), id_entrada: "E1", origem: "ARMAZENAGEM",
      produto_id: PRODUTO, produto_nome: "P", produto_codigo: "P1", cliente_id: CLIENTE, lote: "L1", densidade: "1",
      unidade_medida: "L", tipo_recebimento: "GRANEL", saldo_inicial: 1500, saldo_final: 1500, updated_at: "v1",
    },
    {
      id: 90, legacy_estoque_id: uuid(8), origem: "ARMAZENAGEM", transbordo_id: OP,
      produto_nome: "P", saldo_inicial: 5, saldo_final: 5, validacao: "PENDENTE", updated_at: "v1",
    },
  ],
  t_filtracoes: [
    { id: uuid(7), vasilhame_id: TANQUE, transbordo_id: OP, placa: "TQ-1", barril: "", sae: "9/9", resultado_sae: "9", volume: 1000 },
  ],
});

let falso;
const montar = () => {
  falso = criarSupabaseFalso(inicial());
  chemflowSupabase.from = falso.from;
  chemflowSupabase.rpc = async () => ({ data: null, error: null });
};
const editar = async () => {
  const [op] = await entities.transbordos.list();
  return persistTransbordo({
    data: {
      ...op,
      origens: op.origens.map((o) => ({ ...o, volume_retirado: 1200 })),
      destinos: op.destinos.map((d) => ({ ...d, volume: 1200, volume_total: 1200 })),
    },
    editingTransbordo: op,
    transbordos: [op],
    produtos: [{ id: PRODUTO, codigo: "P1", filtrado: true }],
  });
};
const excluir = async () => {
  const [op] = await entities.transbordos.list();
  return excluirTransbordo({ transbordo: op, transbordos: [op] });
};

for (const [nome, acao, minimo] of [["edição", editar, 5], ["exclusão", excluir, 3]]) {
  test(`${nome}: falha em cada gravação volta ao estado inicial`, async () => {
    // Quantas gravações pertencem à operação (as posteriores são derivadas).
    montar();
    const antes = falso.foto();
    await acao();
    assert.notDeepEqual(falso.foto(), antes);
    const total = falso.estado.gravacoes;

    let desfeitas = 0;
    for (let n = 1; n <= total; n += 1) {
      montar();
      falso.estado.falharNaGravacao = n;
      let erro = null;
      const res = await acao().catch((e) => { erro = e; });
      if (erro) {
        assert.match(erro.message, /queda de rede/);
        assert.deepEqual(falso.foto(), antes, `gravação ${n} de ${total}`);
        desfeitas += 1;
      } else {
        assert.ok(res.avisos.length > 0, `gravação ${n} falhou sem aviso`);
      }
    }
    assert.ok(desfeitas >= minimo, `só ${desfeitas} falhas desfeitas`);
  });
}

test("edição preserva a análise e reaponta a saída para o tanque novo", async () => {
  montar();
  await editar();
  const foto = falso.foto();
  assert.equal(foto["01_vasilhames"].length, 1);
  assert.equal(foto["01_vasilhames"][0].volume, 1200);
  assert.equal(foto.t_saidas[0].itens[0].vasilhame_id, foto["01_vasilhames"][0].id);
  assert.equal(foto.t_filtracoes.length, 1);
});

test("exclusão repetida ou transbordo alterado por outro é recusado sem gravar", async () => {
  montar();
  const [op] = await entities.transbordos.list();
  await assert.rejects(
    excluirTransbordo({ transbordo: { ...op, updated_at: "v0" }, transbordos: [op] }),
    /outro usuário/
  );
  assert.equal(falso.estado.gravacoes, 0);
  await excluirTransbordo({ transbordo: op, transbordos: [op] });
  await assert.rejects(excluirTransbordo({ transbordo: op, transbordos: [op] }), /outro usuário/);
});

test("rede fora de vez: o erro diz o que não foi desfeito", async () => {
  montar();
  falso.estado.falharNaGravacao = 2;
  falso.estado.falharTudoApos = true;
  await assert.rejects(editar(), /não pôde ser desfeita/);
});

test("coluna calculada pelo banco é retirada ao restaurar", async () => {
  montar();
  const real = falso.from;
  let recusas = 0;
  chemflowSupabase.from = (t) => {
    const q = real(t);
    const upsert = q.upsert;
    q.upsert = (d) => {
      if (!("volume" in d)) return upsert(d);
      recusas += 1;
      const erro = { data: null, error: { message: 'cannot insert a non-DEFAULT value into column "volume"' } };
      return { select: async () => erro };
    };
    return q;
  };
  await assert.rejects(
    comCompensacao(async (c) => {
      await entidadesComDesfazer(entities, c).vasilhames.delete(TANQUE);
      throw new Error("parou");
    }),
    /^Error: parou$/
  );
  assert.equal(recusas, 1);
  assert.equal(falso.foto()["01_vasilhames"][0].placa, "TQ-1");
});
