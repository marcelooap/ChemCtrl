import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[ChemFlow:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

/**
 * IDs de saídas cujo carregamento já foi finalizado (status = concluido).
 * Status na listagem Comercial: Expedido.
 */
export async function listSaidaIdsExpedidas() {
  assertConfigured('t_agendamentos_carregamento.listSaidaIdsExpedidas');
  const { data, error } = await chemflowSupabase
    .from('t_agendamentos_carregamento')
    .select('saida_id')
    .eq('status', 'concluido')
    .not('saida_id', 'is', null);

  if (error) {
    throw new Error(
      `[ChemFlow:t_agendamentos_carregamento.listSaidaIdsExpedidas] ${error.message || 'Erro desconhecido'}`
    );
  }

  const ids = new Set();
  for (const row of data || []) {
    if (row?.saida_id) ids.add(String(row.saida_id));
  }
  return ids;
}

/**
 * IDs de saídas com agendamento ativo (status = agendado), em qualquer data.
 * Status na listagem Comercial: Agendado (não Pendente).
 */
export async function listSaidaIdsAgendadas() {
  assertConfigured('t_agendamentos_carregamento.listSaidaIdsAgendadas');
  const { data, error } = await chemflowSupabase
    .from('t_agendamentos_carregamento')
    .select('saida_id')
    .eq('status', 'agendado')
    .not('saida_id', 'is', null);

  if (error) {
    throw new Error(
      `[ChemFlow:t_agendamentos_carregamento.listSaidaIdsAgendadas] ${error.message || 'Erro desconhecido'}`
    );
  }

  const ids = new Set();
  for (const row of data || []) {
    if (row?.saida_id) ids.add(String(row.saida_id));
  }
  return ids;
}

/**
 * Busca em 1 única query os IDs de saídas expedidas (concluido) e agendadas (agendado).
 * Evita duas idas paralelas à tabela `t_agendamentos_carregamento`.
 */
export async function listSaidaStatusAgendamento() {
  assertConfigured('t_agendamentos_carregamento.listSaidaStatusAgendamento');
  const { data, error } = await chemflowSupabase
    .from('t_agendamentos_carregamento')
    .select('saida_id,status')
    .in('status', ['concluido', 'agendado'])
    .not('saida_id', 'is', null);

  if (error) {
    throw new Error(
      `[ChemFlow:t_agendamentos_carregamento.listSaidaStatusAgendamento] ${error.message || 'Erro desconhecido'}`
    );
  }

  const expedidasIds = new Set();
  const agendadasIds = new Set();
  for (const row of data || []) {
    if (!row?.saida_id) continue;
    const id = String(row.saida_id);
    if (row.status === 'concluido') expedidasIds.add(id);
    else if (row.status === 'agendado') agendadasIds.add(id);
  }
  return { expedidasIds, agendadasIds };
}

export function isSaidaExpedida(saidaId, expedidasIds) {
  if (!saidaId || !expedidasIds) return false;
  return expedidasIds.has(String(saidaId));
}

/** True quando a saída ainda não tem data programada (agendamento Pendente). */
export function isSaidaAgendamentoPendente(saida) {
  if (!saida) return false;
  return !String(saida.data_programada || '').trim();
}
