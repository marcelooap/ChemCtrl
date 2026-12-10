/**
 * Serviço unificado de Validação operando exclusivamente sobre as tabelas definitivas:
 *   - `01_estoque_produtos`
 *   - `01_vasilhames`
 *   - `ind_transbordo_ind` (Expedição da Industrialização)
 *
 * Elimina a dependência operacional de `ind_validacoes` e `t_transbordo_validacoes`.
 */
import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import {
  VALIDACAO_STATUS,
  VALIDACAO_TABELA,
  VALIDACAO_MODULO,
  ORIGEM_OPERACAO,
  DESTINO_OPERACAO,
  normalizeValidacaoStatus,
  isValidacaoPendente,
  isValidacaoAprovada,
  resolveDestinoEValidacao,
  inferDestinoOperacao,
  presentEstoqueAsValidacao,
  presentVasilhameAsValidacao,
  presentExpedicaoAsValidacao,
} from './validacaoUnificadaRules';

export {
  VALIDACAO_STATUS,
  VALIDACAO_TABELA,
  VALIDACAO_MODULO,
  ORIGEM_OPERACAO,
  DESTINO_OPERACAO,
  normalizeValidacaoStatus,
  isValidacaoPendente,
  isValidacaoAprovada,
  resolveDestinoEValidacao,
  inferDestinoOperacao,
  presentEstoqueAsValidacao,
  presentVasilhameAsValidacao,
  presentExpedicaoAsValidacao,
};

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[validacaoUnificada:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function sortByCreatedDesc(a, b) {
  const ta = new Date(a?.created_at || a?.created_date || a?.data || 0).getTime();
  const tb = new Date(b?.created_at || b?.created_date || b?.data || 0).getTime();
  return tb - ta;
}

/**
 * Lista registros de validação (PENDENTE e, opcionalmente, os VALIDADO via fluxo de validação)
 * diretamente nas tabelas centrais, respeitando a separação lógica por módulo.
 *
 * @param {object} params
 * @param {'INDUSTRIALIZACAO'|'TRANSBORDO'} params.modulo
 * @param {boolean} [params.onlyPending=false]
 * @param {number} [params.limit=300]
 */
export async function listValidacoesUnificadas({
  modulo = VALIDACAO_MODULO.TRANSBORDO,
  onlyPending = false,
  limit = 300,
} = {}) {
  assertConfigured('list');
  const isInd = String(modulo).toUpperCase() === VALIDACAO_MODULO.INDUSTRIALIZACAO;
  const origemEstoque = isInd ? 'MATERIA_PRIMA' : 'ARMAZENAGEM';
  const origemVasilhame = isInd ? 'INDUSTRIALIZACAO' : 'TRANSBORDO';

  const applyValidacaoScope = (q) =>
    onlyPending
      ? q.eq('validacao', VALIDACAO_STATUS.PENDENTE)
      : q.or('validacao.eq.PENDENTE,validado_em.not.is.null');

  const queries = [
    applyValidacaoScope(
      chemflowSupabase
        .from(VALIDACAO_TABELA.ESTOQUE)
        .select('*')
        .eq('origem', origemEstoque)
    )
      .order('created_at', { ascending: false })
      .limit(limit),

    applyValidacaoScope(
      chemflowSupabase
        .from(VALIDACAO_TABELA.VASILHAME)
        .select('*')
        .eq('origem', origemVasilhame)
    )
      .order('created_at', { ascending: false })
      .limit(limit),
  ];

  if (isInd) {
    queries.push(
      applyValidacaoScope(
        chemflowSupabase
          .from(VALIDACAO_TABELA.EXPEDICAO)
          .select('*')
          .eq('destination_type', 'Expedição')
      )
        .order('created_date', { ascending: false })
        .limit(limit)
    );
  }

  const results = await Promise.all(queries);
  const [estoqueRes, vasilhameRes, expedicaoRes] = results;

  if (estoqueRes.error) {
    throw new Error(`[validacaoUnificada:estoque] ${estoqueRes.error.message}`);
  }
  if (vasilhameRes.error) {
    throw new Error(`[validacaoUnificada:vasilhame] ${vasilhameRes.error.message}`);
  }
  if (expedicaoRes?.error) {
    throw new Error(`[validacaoUnificada:expedicao] ${expedicaoRes.error.message}`);
  }

  const items = [
    ...(estoqueRes.data || []).map(presentEstoqueAsValidacao),
    ...(vasilhameRes.data || []).map(presentVasilhameAsValidacao),
    ...(expedicaoRes?.data || []).map(presentExpedicaoAsValidacao),
  ].filter(Boolean);

  items.sort(sortByCreatedDesc);
  return items;
}

/**
 * Busca um registro específico de validação diretamente na tabela definitiva.
 */
export async function getValidacaoUnificadaById({ id, tabela = null, modulo = null } = {}) {
  assertConfigured('getById');
  if (!id) return null;

  const tryTable = async (t) => {
    const { data, error } = await chemflowSupabase
      .from(t)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) return null;
    if (t === VALIDACAO_TABELA.ESTOQUE) return presentEstoqueAsValidacao(data);
    if (t === VALIDACAO_TABELA.VASILHAME) return presentVasilhameAsValidacao(data);
    if (t === VALIDACAO_TABELA.EXPEDICAO) return presentExpedicaoAsValidacao(data);
    return null;
  };

  if (tabela) {
    return tryTable(tabela);
  }

  const isNumericId = /^\d+$/.test(String(id).trim());
  const order = isNumericId
    ? [VALIDACAO_TABELA.ESTOQUE]
    : String(modulo || '').toUpperCase() === VALIDACAO_MODULO.INDUSTRIALIZACAO
      ? [VALIDACAO_TABELA.VASILHAME, VALIDACAO_TABELA.EXPEDICAO, VALIDACAO_TABELA.ESTOQUE]
      : [VALIDACAO_TABELA.VASILHAME, VALIDACAO_TABELA.ESTOQUE];

  for (const t of order) {
    const found = await tryTable(t);
    if (found) return found;
  }
  return null;
}

/**
 * Aprovação atômica via RPC `aprovar_registro_validacao` com fallback condicional
 * seguro (`WHERE id = ... AND validacao = 'PENDENTE'`) caso a RPC ainda não esteja
 * aplicada em ambiente de desenvolvimento.
 *
 * Garante:
 *   - Impossibilidade de aprovação duplicada ou concorrente
 *   - Impossibilidade de validar registro inexistente
 *   - Impossibilidade de rebaixar VALIDADO para PENDENTE
 *   - Registro de auditoria (`validado_por_id`, `validado_por_nome`, `validado_em`)
 */
export async function aprovarRegistroValidacaoAtomico({
  tabela,
  id,
  modulo,
  validadoPor = null,
}) {
  assertConfigured('aprovar');
  if (!tabela || !id) {
    throw new Error('Tabela e ID são obrigatórios para validar o registro.');
  }

  const validadoPorId = validadoPor?.id ? String(validadoPor.id) : null;
  const validadoPorNome = validadoPor?.nome || validadoPor?.name || null;

  const { data: rpcData, error: rpcError } = await chemflowSupabase.rpc(
    'aprovar_registro_validacao',
    {
      p_tabela: tabela,
      p_id: String(id),
      p_modulo: String(modulo || VALIDACAO_MODULO.TRANSBORDO).toUpperCase(),
      p_validado_por_id: validadoPorId,
      p_validado_por_nome: validadoPorNome,
    }
  );

  if (!rpcError && rpcData) {
    return rpcData;
  }

  const rpcMsg = String(rpcError?.message || '');
  const rpcNotInstalled =
    rpcError?.code === '42883' ||
    rpcError?.code === 'PGRST202' ||
    /aprovar_registro_validacao/i.test(rpcMsg) && /not find|does not exist/i.test(rpcMsg);

  if (!rpcNotInstalled && rpcError) {
    if (/ALREADY_VALIDATED/i.test(rpcMsg)) {
      throw new Error('Este registro já foi validado anteriormente.');
    }
    if (/FORBIDDEN/i.test(rpcMsg)) {
      throw new Error('Usuário sem permissão para aprovar esta validação.');
    }
    if (/NOT_FOUND/i.test(rpcMsg)) {
      throw new Error('Registro de validação não encontrado.');
    }
    throw new Error(rpcMsg);
  }

  // Fallback atômico condicional via REST caso a RPC ainda não tenha sido aplicada
  const nowIso = new Date().toISOString();
  const patch = {
    validacao: VALIDACAO_STATUS.VALIDADO,
    validado_por_id: validadoPorId,
    validado_por_nome: validadoPorNome,
    validado_em: nowIso,
    ...(tabela === VALIDACAO_TABELA.EXPEDICAO
      ? { updated_date: nowIso }
      : { updated_at: nowIso }),
  };

  const { data: updated, error: updErr } = await chemflowSupabase
    .from(tabela)
    .update(patch)
    .eq('id', id)
    .eq('validacao', VALIDACAO_STATUS.PENDENTE)
    .select('id, validacao, validado_por_id, validado_por_nome, validado_em')
    .maybeSingle();

  if (updErr) {
    throw new Error(`[validacaoUnificada:aprovar] ${updErr.message}`);
  }

  if (!updated) {
    const { data: existing } = await chemflowSupabase
      .from(tabela)
      .select('id, validacao')
      .eq('id', id)
      .maybeSingle();
    if (!existing) {
      throw new Error('Registro de validação não encontrado.');
    }
    if (normalizeValidacaoStatus(existing.validacao) === VALIDACAO_STATUS.VALIDADO) {
      throw new Error('Este registro já foi validado anteriormente.');
    }
    throw new Error('Não foi possível validar o registro (conflito de atualização).');
  }

  return {
    ok: true,
    tabela,
    id: String(updated.id),
    validacao: VALIDACAO_STATUS.VALIDADO,
    validado_por_id: updated.validado_por_id,
    validado_por_nome: updated.validado_por_nome,
    validado_em: updated.validado_em,
  };
}

/**
 * Exclui um registro pendente diretamente da tabela definitiva.
 * Protegido com `.eq('validacao', 'PENDENTE')` — nunca exclui registro já validado.
 */
export async function excluirValidacaoUnificada({ tabela, id }) {
  assertConfigured('excluir');
  if (!tabela || !id) throw new Error('Tabela e ID são obrigatórios para exclusão.');

  const { data, error } = await chemflowSupabase
    .from(tabela)
    .delete()
    .eq('id', id)
    .eq('validacao', VALIDACAO_STATUS.PENDENTE)
    .select('id');

  if (error) {
    throw new Error(`[validacaoUnificada:excluir] ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Apenas registros pendentes podem ser excluídos.');
  }
  return true;
}
