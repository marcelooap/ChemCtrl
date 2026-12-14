/**
 * Carga anual dos carregamentos concluídos para o Dashboard Logística.
 */

import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { computePainelLogisticaDashboard } from '@painel/lib/dashboardLogisticaMetrics';

const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

const SELECT_COLS = [
  'id',
  'data',
  'horario',
  'status',
  'hora_carregamento',
  'data_carregamento',
  'cliente_id',
  'cliente_nome',
  'justificativa_atraso_responsavel',
  'justificativa_atraso_motivo',
  'grupo_conclusao_id',
  'transportadora',
  'motorista',
  'placa',
  'operador_conclusao_nome',
  'usuario_nome',
  'saida_id',
  'saida_codigo',
  'updated_at',
].join(', ');

const SAIDA_ID_BATCH = 100;

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[PainelDashboardLogistica:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

async function fetchAllPages(buildQuery, context) {
  assertConfigured(context);
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await buildQuery().range(from, to);
    if (error) {
      throw new Error(
        `[PainelDashboardLogistica:${context}] ${error.message || 'Erro Supabase'}`
      );
    }
    const chunk = data || [];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }
  return rows;
}

/** Carregamentos concluídos com data agendada no ano (e vizinhança para virada). */
export async function fetchCarregamentosConcluidosByYear(year) {
  const y = Number(year);
  const fromDate = `${y}-01-01`;
  const toDate = `${y}-12-31`;

  // Executa as duas janelas de filtro em paralelo (elimina waterfall sequencial).
  const [byData, byCarregamento] = await Promise.all([
    fetchAllPages(
      () =>
        chemflowSupabase
          .from('t_agendamentos_carregamento')
          .select(SELECT_COLS)
          .eq('status', 'concluido')
          .gte('data', fromDate)
          .lte('data', toDate)
          .order('data', { ascending: true }),
      'agendamentos.by_data'
    ),
    fetchAllPages(
      () =>
        chemflowSupabase
          .from('t_agendamentos_carregamento')
          .select(SELECT_COLS)
          .eq('status', 'concluido')
          .gte('data_carregamento', fromDate)
          .lte('data_carregamento', toDate)
          .order('data_carregamento', { ascending: true }),
      'agendamentos.by_carregamento'
    ).catch((err) => {
      console.warn(
        '[PainelDashboardLogistica] data_carregamento filter fallback:',
        err?.message || err
      );
      return [];
    }),
  ]);

  const byId = new Map();
  for (const row of [...byData, ...byCarregamento]) {
    if (row?.id) byId.set(row.id, row);
  }
  return Array.from(byId.values());
}

export async function loadPainelLogisticaDashboard(year) {
  const rows = await fetchCarregamentosConcluidosByYear(year);
  return {
    source: 'client',
    year: Number(year),
    agendamentos: rows,
    meta: { rows: rows.length },
  };
}

export function buildPainelLogisticaDashboardView(
  payload,
  { year, month, t, clienteId = null, clienteNome = null } = {}
) {
  return computePainelLogisticaDashboard(payload?.agendamentos || [], {
    year: Number(year ?? payload?.year),
    month,
    t,
    clienteId,
    clienteNome,
  });
}

/**
 * Busca pedido_cliente em t_saidas para enriquecer as tabelas do relatório.
 * @param {string[]} saidaIds
 * @returns {Promise<Map<string, string>>}
 */
export async function fetchPedidosClienteBySaidaIds(saidaIds = []) {
  assertConfigured('saidas.pedido_cliente');
  const unique = [
    ...new Set(
      (saidaIds || [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    ),
  ];
  const map = new Map();
  if (unique.length === 0) return map;

  for (let i = 0; i < unique.length; i += SAIDA_ID_BATCH) {
    const batch = unique.slice(i, i + SAIDA_ID_BATCH);
    const { data, error } = await chemflowSupabase
      .from('t_saidas')
      .select('id,pedido_cliente')
      .in('id', batch);
    if (error) {
      throw new Error(
        `[PainelDashboardLogistica:saidas.pedido_cliente] ${error.message || 'Erro Supabase'}`
      );
    }
    for (const row of data || []) {
      if (!row?.id) continue;
      map.set(String(row.id), String(row.pedido_cliente || '').trim());
    }
  }
  return map;
}

/** Aplica pedido_cliente nas linhas detalhadas do relatório. */
export function enrichRelatorioRowsWithPedidos(rows = [], pedidosBySaidaId = new Map()) {
  return (rows || []).map((row) => {
    const key = row?.saidaId ? String(row.saidaId) : '';
    const pedido = key ? pedidosBySaidaId.get(key) : '';
    return {
      ...row,
      pedidoCliente: pedido || row.pedidoCliente || '—',
    };
  });
}
