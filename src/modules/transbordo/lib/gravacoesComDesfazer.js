import { chemflowSupabase } from "@/services/supabase/chemflow";
import { TRANSBORDOS_TABLE } from "@shared/services/transbordosMappers";
import { VASILHAMES_TABLE } from "@shared/services/vasilhamesMappers";
import { applyEstoqueFilter } from "@transbordo/services/estoqueProdutos";

/** Tabela física e coluna que corresponde ao `id` usado na tela. */
const TABELAS = {
  vasilhames: { tabela: VASILHAMES_TABLE, chave: "id" },
  transbordos: { tabela: TRANSBORDOS_TABLE, chave: "id" },
  saidas: { tabela: "t_saidas", chave: "id" },
  filtracoes: { tabela: "t_filtracoes", chave: "id" },
  materialReservas: { tabela: "t_material_reservas", chave: "id" },
  estoque: {
    tabela: "01_estoque_produtos",
    chave: "legacy_estoque_id",
    // A listagem comum omite pendentes de validação, que a exclusão também apaga.
    recorte: applyEstoqueFilter,
  },
};

function conferir({ data, error }, contexto) {
  if (error) throw new Error(`[${contexto}] ${error.message || error}`);
  return data || [];
}

/** Linhas exatamente como estão no banco, sem os ajustes de apresentação. */
async function lerLinhas({ tabela, chave }, ids) {
  if (!ids.length) return [];
  return conferir(
    await chemflowSupabase.from(tabela).select("*").in(chave, ids),
    `${tabela}.copia`
  );
}

const igualdades = (builder, query) =>
  Object.entries(query || {}).reduce((q, [coluna, valor]) => q.eq(coluna, valor), builder);

async function lerRecorte({ tabela, recorte = igualdades }, query) {
  return conferir(
    await recorte(chemflowSupabase.from(tabela).select("*"), query),
    `${tabela}.copia`
  );
}

async function devolverLinha({ tabela }, linha) {
  const dados = { ...linha };
  // Colunas calculadas pelo banco não aceitam valor: saem conforme ele as aponta.
  for (let tentativa = 0; tentativa < 10; tentativa += 1) {
    const { error } = await chemflowSupabase
      .from(tabela)
      .upsert(dados, { onConflict: "id" })
      .select("id");
    if (!error) return;
    const coluna = /column "([^"]+)"/.exec(error.message || "")?.[1];
    const calculada = /non-DEFAULT value|can only be updated to DEFAULT/i.test(error.message || "");
    if (!calculada || !coluna || !(coluna in dados)) conferir({ error }, `${tabela}.restaurar`);
    delete dados[coluna];
  }
  throw new Error(`[${tabela}.restaurar] não foi possível restaurar o registro.`);
}

/**
 * Mesmas entidades, mas cada gravação guarda antes a linha original e registra
 * na compensação como voltar a ela. Alterações e exclusões são registradas antes
 * de enviar: se a resposta se perder, a restauração cobre os dois casos.
 */
export function entidadesComDesfazer(entities, compensacao) {
  const embrulhar = (nome, alvo) => {
    const origem = entities[nome];
    const guardar = (linhas, acao) => {
      for (const linha of linhas) {
        const rotulo = linha.placa || linha.codigo_transbordo || linha.numero_op || linha.id;
        compensacao.registrar(`${acao} de ${nome} ${rotulo}`, () => devolverLinha(alvo, linha));
      }
    };
    const registrarNovas = (linhas) => {
      for (const linha of linhas || []) {
        if (!linha?.id) continue;
        compensacao.registrar(`criação de ${nome} ${linha.placa || linha.id}`, () =>
          origem.delete(linha.id)
        );
      }
    };
    return {
      ...origem,
      async create(payload) {
        const linha = await origem.create(payload);
        registrarNovas([linha]);
        return linha;
      },
      async bulkCreate(payloads) {
        const linhas = await origem.bulkCreate(payloads);
        registrarNovas(linhas);
        return linhas;
      },
      async update(id, patch) {
        guardar(await lerLinhas(alvo, [id]), "alteração");
        return origem.update(id, patch);
      },
      async bulkUpdate(records) {
        guardar(await lerLinhas(alvo, (records || []).map((r) => r.id)), "alteração");
        return origem.bulkUpdate(records);
      },
      async delete(id) {
        guardar(await lerLinhas(alvo, [id]), "exclusão");
        return origem.delete(id);
      },
      async deleteMany(query) {
        guardar(await lerRecorte(alvo, query), "exclusão");
        return origem.deleteMany(query);
      },
    };
  };

  const db = { ...entities };
  for (const [nome, alvo] of Object.entries(TABELAS)) db[nome] = embrulhar(nome, alvo);
  return db;
}
