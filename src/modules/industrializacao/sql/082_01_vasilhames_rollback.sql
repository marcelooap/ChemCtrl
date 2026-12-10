-- =============================================================================
-- 082_01_vasilhames_rollback.sql
-- Rollback controlado da migration 082_01_vasilhames_unificacao.sql.
-- Como as tabelas legadas (t_vasilhames, ind_lista_vasilhames e
-- ind_composicao_vasilhame) NÃO são removidas pela 082, este script:
--   1. Restaura FKs que apontavam para public."01_vasilhames" de volta para
--      public.t_vasilhames.
--   2. Restaura referências em funções/RPCs que foram reescritas pela 082.
--   3. Remove public."01_vasilhames" da publicação supabase_realtime e remove
--      a tabela public."01_vasilhames" + RPC vasilhame_mutate_composicao.
--
-- ATENÇÃO: Executar apenas se nenhum dado novo em produção tiver sido gravado
-- exclusivamente em public."01_vasilhames" (ou após backup/exportação).
-- =============================================================================

BEGIN;

-- 1. Restaurar FKs apontando para 01_vasilhames -> t_vasilhames
DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NULL OR to_regclass('public.t_vasilhames') IS NULL THEN
    RETURN;
  END IF;

  FOR r IN
    SELECT
      con.conname,
      con.conrelid::regclass AS tbl,
      pg_get_constraintdef(con.oid) AS def
    FROM pg_constraint con
    WHERE con.contype = 'f'
      AND con.confrelid = 'public."01_vasilhames"'::regclass
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s',
      r.tbl,
      r.conname,
      regexp_replace(r.def, 'REFERENCES\s+(public\.)?"01_vasilhames"', 'REFERENCES public.t_vasilhames', 'i')
    );
  END LOOP;
END $$;

-- 2. Remover da publicação Realtime
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = '01_vasilhames'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public."01_vasilhames";
  END IF;
END $$;

-- 3. Remover RPC e tabela 01_vasilhames
DROP FUNCTION IF EXISTS public.vasilhame_mutate_composicao(uuid, text, jsonb, text);
DROP TRIGGER IF EXISTS trg_01_vasilhames_set_updated_at ON public."01_vasilhames";
DROP FUNCTION IF EXISTS public.fn_01_vasilhames_set_updated_at();
DROP TABLE IF EXISTS public."01_vasilhames";

NOTIFY pgrst, 'reload schema';

COMMIT;
