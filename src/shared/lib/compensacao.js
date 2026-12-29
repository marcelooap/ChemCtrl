/**
 * Compensação para gravações em várias etapas feitas pelo navegador.
 *
 * O PostgREST não oferece transação entre chamadas. Cada etapa concluída
 * registra como se desfazer; se uma etapa seguinte falha, as anteriores são
 * desfeitas da última para a primeira.
 *
 * Limite conhecido: se a conexão cair ou a página for fechada no meio, a
 * compensação não roda. A garantia completa depende de RPC transacional.
 */
export function criarCompensacao() {
  let passos = [];

  return {
    /** Registra como desfazer uma etapa que acabou de ser gravada. */
    registrar(descricao, desfazer) {
      passos.push({ descricao, desfazer });
    },
    /** Tudo gravado: a partir daqui uma falha não desfaz mais nada. */
    confirmar() {
      passos = [];
    },
    /** Desfaz as etapas registradas e devolve as que não puderam ser desfeitas. */
    async desfazer() {
      const pendentes = [];
      const lista = passos.reverse();
      passos = [];
      for (const passo of lista) {
        try {
          await passo.desfazer();
        } catch (err) {
          console.error('[compensacao] Falha ao desfazer:', passo.descricao, err);
          pendentes.push(passo.descricao);
        }
      }
      return pendentes;
    },
    get total() {
      return passos.length;
    },
  };
}

/**
 * Executa `tarefa(compensacao)`; se ela falhar, desfaz as etapas gravadas e
 * relança o erro. Quando algo não pôde ser desfeito, a mensagem diz o quê.
 */
export async function comCompensacao(tarefa) {
  const compensacao = criarCompensacao();
  try {
    return await tarefa(compensacao);
  } catch (err) {
    // Sem saber se a última etapa gravou, desfazer pode ser pior que manter.
    if (err?.resultadoIncerto) throw err;
    const pendentes = await compensacao.desfazer();
    if (pendentes.length === 0) throw err;
    const aviso = new Error(
      `${err?.message || 'Falha ao gravar.'} Atenção: parte da operação ficou gravada e não pôde ser desfeita (${pendentes.join('; ')}). Não repita a operação; confira os registros antes.`
    );
    aviso.cause = err;
    aviso.compensacaoPendente = pendentes;
    throw aviso;
  }
}
