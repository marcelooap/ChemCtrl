/**
 * Validações "novas" no Transbordo e na Industrialização.
 *
 * Consulta diretamente as tabelas centrais (`01_estoque_produtos`,
 * `01_vasilhames` e `ind_transbordo_ind`) onde `validacao = 'PENDENTE'`.
 * Controle de leitura por usuário + módulo em `t_validacao_leituras`.
 */
import { chemflowSupabase, isChemFlowConfigured } from "@/services/supabase/chemflow";
import { subscribeChemflowTable, POLL_INTERVAL_MS } from "@transbordo/lib/saidaNovas";
import {
  VALIDACAO_STATUS,
  VALIDACAO_TABELA,
} from "@shared/services/validacaoUnificadaRules";

export const VALIDACAO_PATH_TRANSBORDO = "/chemflow/validacao";
export const VALIDACAO_PATH_INDUSTRIALIZACAO = "/validacao";

export const MODULO_TRANSBORDO = "transbordo";
export const MODULO_INDUSTRIALIZACAO = "industrializacao";

export function normalizeValidacaoModulo(modulo) {
  return modulo === MODULO_INDUSTRIALIZACAO
    ? MODULO_INDUSTRIALIZACAO
    : MODULO_TRANSBORDO;
}

export function isValidacaoNovaCandidata(row) {
  if (!row?.id) return false;
  if (row.validacao !== undefined) {
    return String(row.validacao).toUpperCase() === VALIDACAO_STATUS.PENDENTE;
  }
  return row.status === "pendente";
}

function emptyClient() {
  return !isChemFlowConfigured || !chemflowSupabase;
}

export function sourceTablesForModulo(modulo) {
  return normalizeValidacaoModulo(modulo) === MODULO_INDUSTRIALIZACAO
    ? [
        VALIDACAO_TABELA.ESTOQUE,
        VALIDACAO_TABELA.VASILHAME,
        VALIDACAO_TABELA.EXPEDICAO,
      ]
    : [VALIDACAO_TABELA.ESTOQUE, VALIDACAO_TABELA.VASILHAME];
}

export async function listValidacoesPendentes(modulo) {
  if (emptyClient()) return [];
  const isInd = normalizeValidacaoModulo(modulo) === MODULO_INDUSTRIALIZACAO;
  const origemEstoque = isInd ? "MATERIA_PRIMA" : "ARMAZENAGEM";
  const origemVasilhame = isInd ? "INDUSTRIALIZACAO" : "TRANSBORDO";

  const queries = [
    chemflowSupabase
      .from(VALIDACAO_TABELA.ESTOQUE)
      .select("id, validacao")
      .eq("origem", origemEstoque)
      .eq("validacao", VALIDACAO_STATUS.PENDENTE),
    chemflowSupabase
      .from(VALIDACAO_TABELA.VASILHAME)
      .select("id, validacao")
      .eq("origem", origemVasilhame)
      .eq("validacao", VALIDACAO_STATUS.PENDENTE),
  ];

  if (isInd) {
    queries.push(
      chemflowSupabase
        .from(VALIDACAO_TABELA.EXPEDICAO)
        .select("id, validacao")
        .eq("destination_type", "Expedição")
        .eq("validacao", VALIDACAO_STATUS.PENDENTE)
    );
  }

  const results = await Promise.all(queries);
  const rows = [];
  for (const res of results) {
    if (res.error) throw res.error;
    for (const row of res.data || []) {
      if (isValidacaoNovaCandidata(row)) rows.push(row);
    }
  }
  return rows;
}

export async function listValidacaoIdsLidas(usuarioId, modulo) {
  if (emptyClient() || !usuarioId) return [];
  const m = normalizeValidacaoModulo(modulo);
  const { data, error } = await chemflowSupabase
    .from("t_validacao_leituras")
    .select("validacao_id")
    .eq("usuario_id", String(usuarioId))
    .eq("modulo", m);
  if (error) throw error;
  return (data || []).map((row) => row.validacao_id).filter(Boolean);
}

export async function markValidacaoLida(validacaoId, usuarioId, modulo) {
  if (emptyClient() || !validacaoId || !usuarioId) return null;
  const m = normalizeValidacaoModulo(modulo);
  const { error } = await chemflowSupabase
    .from("t_validacao_leituras")
    .upsert(
      {
        validacao_id: String(validacaoId),
        usuario_id: String(usuarioId),
        modulo: m,
      },
      { onConflict: "validacao_id,usuario_id,modulo", ignoreDuplicates: true }
    );
  if (error) throw error;
}

export async function loadUnreadValidacaoIds(usuarioId, modulo) {
  if (!usuarioId) return [];
  const m = normalizeValidacaoModulo(modulo);
  const [pendentes, lidas] = await Promise.all([
    listValidacoesPendentes(m),
    listValidacaoIdsLidas(usuarioId, m),
  ]);
  const lidasSet = new Set(lidas.map(String));
  return pendentes
    .map((v) => v.id)
    .filter((id) => id && !lidasSet.has(String(id)));
}

export { subscribeChemflowTable, POLL_INTERVAL_MS };
