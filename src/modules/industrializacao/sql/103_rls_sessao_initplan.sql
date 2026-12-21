-- =============================================================================
-- 103_rls_sessao_initplan.sql
-- Performance de RLS: avalia as funções de sessão UMA vez por consulta.
--
-- Problema: as políticas usavam `USING (public.has_valid_app_session())`.
-- Funções SECURITY DEFINER nunca são "inlined" pelo planner, então a função
-- rodava para CADA linha lida (parse do JSON de headers + busca em sessions).
-- Listagens com milhares de linhas executavam milhares de validações,
-- deixando todas as telas lentas e saturando o banco.
--
-- Correção (padrão recomendado pelo Supabase): `(SELECT fn())` vira um
-- InitPlan, calculado uma única vez por statement. A regra de acesso é
-- idêntica — só muda a quantidade de execuções.
--
-- Abrangência: todas as políticas dos schemas public e storage que chamam
-- funções de sessão sem argumentos. Também remove o wrapper
-- `CASE WHEN to_regprocedure(...)` (custava uma consulta ao catálogo por linha).
--
-- Idempotente. Execute no SQL Editor do Supabase.
-- =============================================================================

DO $$
DECLARE
  v_pol record;
  v_qual text;
  v_check text;
  v_sql text;
  v_case_re constant text := $re$CASE\s+WHEN\s+\(?\s*to_regprocedure\('public\.has_valid_app_session\(\)'::text\)\s+IS\s+NOT\s+NULL\s*\)?\s+THEN\s+(public\.)?has_valid_app_session\(\)\s+ELSE\s+true\s+END$re$;
  v_fn_re constant text := $re$(?<!SELECT )(?<![.'\w])(public\.)?(has_valid_app_session|has_valid_storage_session|get_current_session|current_user_nivel|current_user_cliente)\(\)$re$;
  v_changed int := 0;
BEGIN
  FOR v_pol IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND (qual ~ v_fn_re OR with_check ~ v_fn_re)
  LOOP
    v_qual := v_pol.qual;
    v_check := v_pol.with_check;

    IF v_qual IS NOT NULL THEN
      v_qual := regexp_replace(v_qual, v_case_re, '(SELECT public.has_valid_app_session())', 'g');
      v_qual := regexp_replace(v_qual, v_fn_re, '(SELECT public.\2())', 'g');
    END IF;
    IF v_check IS NOT NULL THEN
      v_check := regexp_replace(v_check, v_case_re, '(SELECT public.has_valid_app_session())', 'g');
      v_check := regexp_replace(v_check, v_fn_re, '(SELECT public.\2())', 'g');
    END IF;

    IF v_qual IS NOT DISTINCT FROM v_pol.qual AND v_check IS NOT DISTINCT FROM v_pol.with_check THEN
      CONTINUE;
    END IF;

    v_sql := format('ALTER POLICY %I ON %I.%I', v_pol.policyname, v_pol.schemaname, v_pol.tablename);
    IF v_qual IS NOT NULL THEN
      v_sql := v_sql || format(' USING (%s)', v_qual);
    END IF;
    IF v_check IS NOT NULL THEN
      v_sql := v_sql || format(' WITH CHECK (%s)', v_check);
    END IF;

    BEGIN
      EXECUTE v_sql;
      v_changed := v_changed + 1;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sem permissão para alterar %.% (%): %',
        v_pol.schemaname, v_pol.tablename, v_pol.policyname, SQLERRM;
    END;
  END LOOP;

  RAISE NOTICE '103_rls_sessao_initplan: % política(s) otimizada(s).', v_changed;
END $$;

-- =============================================================================
-- VALIDAÇÃO PÓS-EXECUÇÃO (somente leitura):
-- 1. Nenhuma política deve sobrar chamando a função por linha (esperado: 0 linhas):
--    SELECT schemaname, tablename, policyname, qual, with_check
--    FROM pg_policies
--    WHERE schemaname IN ('public', 'storage')
--      AND (qual ~ '(?<!SELECT )(?<![.''\w])has_valid_app_session\(\)'
--        OR with_check ~ '(?<!SELECT )(?<![.''\w])has_valid_app_session\(\)');
-- 2. Abrir Vasilhames / Estoque / Saídas e conferir que os dados aparecem
--    normalmente (sessão válida) e que GET /rest/v1/01_vasilhames sem o header
--    x-session-id continua retornando [] (0 linhas).
-- =============================================================================
