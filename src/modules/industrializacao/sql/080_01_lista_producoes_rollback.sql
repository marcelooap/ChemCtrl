-- =============================================================================
-- 080_01_lista_producoes_rollback.sql
-- Rollback NÃO-DESTRUTIVO da migração 080_01_lista_producoes_reestruturacao.sql.
-- Restaura public.ind_lista_producoes_legacy_080 -> public.ind_lista_producoes
-- e preserva public."01_lista_producoes" como public."01_lista_producoes_rollback_080"
-- (sem DROP TABLE).
--
-- ATENÇÃO: Usar apenas caso seja necessário reverter imediatamente após a
-- aplicação, antes de gravações em produção na tabela nova (ou após sincronizar
-- eventuais registros novos).
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.ind_lista_producoes_legacy_080') IS NULL THEN
    RAISE EXCEPTION '080-rollback: tabela public.ind_lista_producoes_legacy_080 não encontrada.';
  END IF;
  IF to_regclass('public."01_lista_producoes"') IS NULL THEN
    RAISE EXCEPTION '080-rollback: tabela public."01_lista_producoes" não encontrada.';
  END IF;
END $$;

-- 1. Preservar tabela nova e restaurar tabela original
ALTER TABLE public."01_lista_producoes" RENAME TO "01_lista_producoes_rollback_080";
ALTER TABLE public.ind_lista_producoes_legacy_080 RENAME TO ind_lista_producoes;

-- 2. Restaurar triggers operacionais em ind_lista_producoes
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'ind_assign_op_number'
  ) THEN
    DROP TRIGGER IF EXISTS trg_ind_assign_op_number ON public.ind_lista_producoes;
    CREATE TRIGGER trg_ind_assign_op_number
      BEFORE INSERT ON public.ind_lista_producoes
      FOR EACH ROW
      EXECUTE FUNCTION public.ind_assign_op_number();
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'require_operational_checklist_on_production'
  ) THEN
    DROP TRIGGER IF EXISTS trg_require_operational_checklist ON public.ind_lista_producoes;
    CREATE TRIGGER trg_require_operational_checklist
      BEFORE UPDATE ON public.ind_lista_producoes
      FOR EACH ROW
      EXECUTE FUNCTION public.require_operational_checklist_on_production();
  END IF;
END $$;

-- 3. Reverter funções/RPCs do schema public para ind_lista_producoes
DO $$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND pg_get_functiondef(p.oid) ~* '01_lista_producoes'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;

    v_new := regexp_replace(v_new, 'public\."01_lista_producoes"', 'public.ind_lista_producoes', 'gi');
    v_new := regexp_replace(v_new, '"01_lista_producoes"', 'ind_lista_producoes', 'gi');
    v_new := replace(v_new, '''01_lista_producoes''', '''ind_lista_producoes''');

    IF v_new IS DISTINCT FROM v_def THEN
      EXECUTE v_new;
      RAISE NOTICE '080-rollback: função revertida -> %', r.proname;
    END IF;
  END LOOP;
END $$;

-- 4. Restaurar publicação Realtime e recarregar PostgREST
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime DROP TABLE public."01_lista_producoes_rollback_080";
    EXCEPTION WHEN undefined_object OR object_not_in_prerequisite_state THEN NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ind_lista_producoes;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
