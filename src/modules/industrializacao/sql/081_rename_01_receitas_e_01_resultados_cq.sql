-- =============================================================================
-- 081_rename_01_receitas_e_01_resultados_cq.sql
-- Renomeia:
--   public.receitas       -> public."01_receitas"
--   public.resultados_cq  -> public."01_resultados_cq"
-- Atualiza automaticamente todas as funções/RPCs do schema public que
-- referenciam essas duas tabelas para usar identificadores entre aspas duplas.
-- Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- 1. Renomear tabelas
DO $$
BEGIN
  IF to_regclass('public.receitas') IS NOT NULL
     AND to_regclass('public."01_receitas"') IS NULL THEN
    ALTER TABLE public.receitas RENAME TO "01_receitas";
  END IF;

  IF to_regclass('public.resultados_cq') IS NOT NULL
     AND to_regclass('public."01_resultados_cq"') IS NULL THEN
    ALTER TABLE public.resultados_cq RENAME TO "01_resultados_cq";
  END IF;
END $$;

-- 2. Atualizar todas as funções/RPCs do schema public que referenciam as tabelas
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
      AND (
        pg_get_functiondef(p.oid) ~* '\m(public\.)?receitas\M'
        OR pg_get_functiondef(p.oid) ~* '\m(public\.)?resultados_cq\M'
      )
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;

    -- Substituir referências à tabela receitas
    v_new := regexp_replace(v_new, '\mpublic\.receitas\M', 'public."01_receitas"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)receitas\M', '\1"01_receitas"', 'gi');
    v_new := regexp_replace(v_new, '\mreceitas%ROWTYPE\M', '"01_receitas"%ROWTYPE', 'gi');

    -- Substituir referências à tabela resultados_cq
    v_new := regexp_replace(v_new, '\mpublic\.resultados_cq\M', 'public."01_resultados_cq"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)resultados_cq\M', '\1"01_resultados_cq"', 'gi');
    v_new := regexp_replace(v_new, '\mresultados_cq%ROWTYPE\M', '"01_resultados_cq"%ROWTYPE', 'gi');

    IF v_new IS DISTINCT FROM v_def THEN
      EXECUTE v_new;
      RAISE NOTICE '081: função atualizada -> %', r.proname;
    END IF;
  END LOOP;
END $$;

-- 3. Garantir publicação no Realtime
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF to_regclass('public."01_receitas"') IS NOT NULL THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public."01_receitas";
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END IF;

    IF to_regclass('public."01_resultados_cq"') IS NOT NULL THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public."01_resultados_cq";
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END IF;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
