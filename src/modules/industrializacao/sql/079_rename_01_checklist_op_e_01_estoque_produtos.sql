-- =============================================================================
-- 079_rename_01_checklist_op_e_01_estoque_produtos.sql
-- Renomeia:
--   public.checklist_op      -> public."01_checklist_op"
--   public.estoque_produtos  -> public."01_estoque_produtos"
-- Atualiza automaticamente todas as funções/RPCs do schema public que
-- referenciam essas duas tabelas para usar identificadores entre aspas duplas.
-- Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- 1. Renomear tabelas
DO $$
BEGIN
  IF to_regclass('public.checklist_op') IS NOT NULL
     AND to_regclass('public."01_checklist_op"') IS NULL THEN
    ALTER TABLE public.checklist_op RENAME TO "01_checklist_op";
  END IF;

  IF to_regclass('public.estoque_produtos') IS NOT NULL
     AND to_regclass('public."01_estoque_produtos"') IS NULL THEN
    ALTER TABLE public.estoque_produtos RENAME TO "01_estoque_produtos";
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
        pg_get_functiondef(p.oid) ~* '\m(public\.)?estoque_produtos\M'
        OR pg_get_functiondef(p.oid) ~* '\m(public\.)?checklist_op\M'
      )
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;

    -- Substituir referências à tabela estoque_produtos (preservando *_id e *_legacy_*)
    v_new := regexp_replace(v_new, '\mpublic\.estoque_produtos\M', 'public."01_estoque_produtos"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)estoque_produtos\M', '\1"01_estoque_produtos"', 'gi');
    v_new := regexp_replace(v_new, '\mestoque_produtos%ROWTYPE\M', '"01_estoque_produtos"%ROWTYPE', 'gi');
    v_new := regexp_replace(v_new, '(\(\s*[a-zA-Z_][a-zA-Z0-9_]*\s+)estoque_produtos(\s*\))', '\1"01_estoque_produtos"\2', 'gi');

    -- Substituir referências à tabela checklist_op
    v_new := regexp_replace(v_new, '\mpublic\.checklist_op\M', 'public."01_checklist_op"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)checklist_op\M', '\1"01_checklist_op"', 'gi');
    v_new := regexp_replace(v_new, '\mchecklist_op%ROWTYPE\M', '"01_checklist_op"%ROWTYPE', 'gi');

    IF v_new IS DISTINCT FROM v_def THEN
      EXECUTE v_new;
      RAISE NOTICE '079: função atualizada -> %', r.proname;
    END IF;
  END LOOP;
END $$;

-- 3. Garantir publicação no Realtime
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_estoque_produtos";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_checklist_op";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
