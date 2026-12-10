-- =============================================================================
-- 084_drop_legacy_vasilhames_tables.sql
-- Exclusão controlada das 3 tabelas legadas de vasilhames:
--   - public.ind_composicao_vasilhame
--   - public.ind_lista_vasilhames
--   - public.t_vasilhames
--
-- Passos (transacional, sem CASCADE):
--   1. Confirma que public."01_vasilhames" existe e está populada.
--   2. Redireciona automaticamente quaisquer FKs que ainda apontem para
--      t_vasilhames (ex.: t_filtracoes, 01_estoque_ajuste, 01_estoque_produtos)
--      para public."01_vasilhames"(id).
--   3. Remove as 3 tabelas legadas da publicação supabase_realtime (se presentes).
--   4. Executa DROP TABLE IF EXISTS ... RESTRICT nas 3 tabelas legadas.
--   5. Recarrega o schema do PostgREST.
-- =============================================================================

BEGIN;

-- 1. Guarda de segurança
DO $$
DECLARE
  v_count bigint;
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NULL THEN
    RAISE EXCEPTION '084: public."01_vasilhames" não existe — exclusão abortada.';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public."01_vasilhames";
  IF v_count = 0 THEN
    RAISE EXCEPTION '084: public."01_vasilhames" está vazia — exclusão abortada.';
  END IF;
END $$;

-- 2. Redirecionar FKs que ainda apontam para t_vasilhames -> public."01_vasilhames"
DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.t_vasilhames') IS NOT NULL THEN
    FOR r IN
      SELECT
        con.conname,
        con.conrelid::regclass AS tbl,
        pg_get_constraintdef(con.oid) AS def
      FROM pg_constraint con
      WHERE con.contype = 'f'
        AND con.confrelid = 'public.t_vasilhames'::regclass
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
      EXECUTE format(
        'ALTER TABLE %s ADD CONSTRAINT %I %s NOT VALID',
        r.tbl,
        r.conname,
        regexp_replace(
          regexp_replace(
            r.def,
            '\s+NOT\s+VALID\s*$',
            '',
            'i'
          ),
          'REFERENCES\s+(public\.)?"?t_vasilhames"?\s*\(',
          'REFERENCES public."01_vasilhames"(',
          'i'
        )
      );
    END LOOP;
  END IF;
END $$;

-- 3. Remover da publicação supabase_realtime (se ainda estiverem publicadas)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ind_composicao_vasilhame',
    'ind_lista_vasilhames',
    't_vasilhames'
  ]
  LOOP
    IF EXISTS (
      SELECT 1
        FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- 4. Exclusão segura (RESTRICT) das 3 tabelas legadas
DROP TABLE IF EXISTS public.ind_composicao_vasilhame RESTRICT;
DROP TABLE IF EXISTS public.ind_lista_vasilhames RESTRICT;
DROP TABLE IF EXISTS public.t_vasilhames RESTRICT;

-- 5. Recarregar schema do PostgREST
NOTIFY pgrst, 'reload schema';

COMMIT;
