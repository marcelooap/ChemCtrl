-- =============================================================================
-- 078_estoque_produtos_reestruturacao_rollback.sql
-- Rollback seguro da migração 078_estoque_produtos_reestruturacao.sql.
-- Restaura estoque_produtos_legacy_078 como public.estoque_produtos sem perda.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.estoque_produtos_legacy_078') IS NULL THEN
    RAISE EXCEPTION '078 rollback: estoque_produtos_legacy_078 não encontrada';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.t_estoque_bloqueios') IS NOT NULL THEN
    ALTER TABLE public.t_estoque_bloqueios
      DROP CONSTRAINT IF EXISTS t_estoque_bloqueios_estoque_produtos_id_fkey;
    ALTER TABLE public.t_estoque_bloqueios
      ADD CONSTRAINT t_estoque_bloqueios_estoque_produtos_id_fkey
      FOREIGN KEY (estoque_produtos_id)
      REFERENCES public.estoque_produtos_legacy_078(id)
      ON DELETE RESTRICT;
  END IF;
END $$;

ALTER TABLE public.estoque_produtos RENAME TO estoque_produtos_reestruturada_rollback;
ALTER TABLE public.estoque_produtos_legacy_078 RENAME TO estoque_produtos;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
