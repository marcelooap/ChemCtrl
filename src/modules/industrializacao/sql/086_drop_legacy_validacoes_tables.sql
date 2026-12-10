-- =============================================================================
-- 086_drop_legacy_validacoes_tables.sql
-- Exclusão física das tabelas legadas de validação:
--   - public.ind_validacoes
--   - public.t_transbordo_validacoes
--
-- ATENÇÃO:
--   - NÃO EXECUTAR sem autorização explícita após confirmar que:
--     1) A migration 085_validacao_unificada.sql está aplicada e validada.
--     2) Não existem pendências abertas nas tabelas legadas.
--     3) Backup/histórico foi preservado.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_ind_pendentes integer := 0;
  v_tb_pendentes  integer := 0;
BEGIN
  IF to_regclass('public.ind_validacoes') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_ind_pendentes
      FROM public.ind_validacoes
     WHERE status <> 'validado';

    IF v_ind_pendentes > 0 THEN
      RAISE EXCEPTION '086: existem % validações pendentes em ind_validacoes. Conclua ou migre antes de excluir.', v_ind_pendentes;
    END IF;
  END IF;

  IF to_regclass('public.t_transbordo_validacoes') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_tb_pendentes
      FROM public.t_transbordo_validacoes
     WHERE status <> 'validado';

    IF v_tb_pendentes > 0 THEN
      RAISE EXCEPTION '086: existem % validações pendentes em t_transbordo_validacoes. Conclua ou migre antes de excluir.', v_tb_pendentes;
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS public.ind_validacoes;
DROP SEQUENCE IF EXISTS public.ind_validacoes_numero_seq;

DROP TABLE IF EXISTS public.t_transbordo_validacoes;
DROP SEQUENCE IF EXISTS public.t_transbordo_validacoes_numero_seq;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
