-- =============================================================================
-- ChemCtrl — Rollback da Etapa 7 (`02_wal_rls_rpcs_otimizacao.sql`)
-- =============================================================================
-- Reverte apenas a RPC criada na Etapa 7.
-- Obs.: Re-adicionar tabelas à `supabase_realtime` ou voltar REPLICA IDENTITY
--       para FULL só deve ser feito se algum consumidor externo exigir.
-- =============================================================================

DROP FUNCTION IF EXISTS public.get_distinct_ind_clients();
