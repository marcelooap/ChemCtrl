-- =============================================================================
-- 090_seguranca_usuarios_e_rls.sql
-- Correção AUD-CRIT-01:
-- 1. Garante senha_hash (bcrypt) preenchida em 100% de public.ind_lista_usuarios.
-- 2. Limpa a coluna senha (texto puro) e atualiza trigger para nunca mais persistir
--    senha em texto puro após gerar senha_hash.
-- 3. Revoga SELECT de senha e senha_hash para o role anon (compatível com o
--    frontend após deploy da lista explícita DEFAULT_SAFE_SELECT em supabaseClient.js).
-- 4. Cria função auxiliar public.has_valid_app_session() (valida header x-session-id
--    contra public.sessions) e aplica RLS restritivo nas tabelas operacionais
--    mantendo RPCs públicas (get_public_*) funcionando normalmente.
--
-- IMPORTANTE: Faça o deploy do frontend (branch main atualizada) ANTES de
-- executar este script no SQL Editor do Supabase.
-- Idempotente. Execução transacional.
-- =============================================================================

BEGIN;

-- Garante pgcrypto para crypt/gen_salt
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Backfill de senha_hash e limpeza de senha em texto puro
-- ---------------------------------------------------------------------------
UPDATE public.ind_lista_usuarios
SET senha_hash = crypt(senha, gen_salt('bf', 10))
WHERE coalesce(trim(senha_hash), '') = ''
  AND coalesce(trim(senha), '') <> '';

-- Limpa senha em texto puro onde senha_hash já existe
UPDATE public.ind_lista_usuarios
SET senha = NULL
WHERE coalesce(trim(senha_hash), '') <> ''
  AND senha IS NOT NULL;

-- Garante que o trigger de hash de senha nunca persista texto puro na coluna senha
CREATE OR REPLACE FUNCTION public.fn_ind_lista_usuarios_hash_password()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.senha IS NOT NULL AND length(trim(NEW.senha)) > 0 THEN
    -- Se já vier no formato bcrypt ($2a$/$2b$), reaproveita; caso contrário gera bcrypt.
    IF NEW.senha ~ '^\$2[aby]\$[0-9]{2}\$' THEN
      NEW.senha_hash := NEW.senha;
    ELSE
      NEW.senha_hash := crypt(trim(NEW.senha), gen_salt('bf', 10));
    END IF;
    -- Nunca armazena senha em texto puro após gerar hash
    NEW.senha := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ind_lista_usuarios_hash_password ON public.ind_lista_usuarios;
CREATE TRIGGER trg_ind_lista_usuarios_hash_password
  BEFORE INSERT OR UPDATE OF senha ON public.ind_lista_usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_ind_lista_usuarios_hash_password();

-- ---------------------------------------------------------------------------
-- 2. Função auxiliar de validação de sessão via header x-session-id
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_valid_app_session()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH hdr AS (
    SELECT NULLIF(
      btrim(
        COALESCE(
          NULLIF(current_setting('request.header.x-session-id', true), ''),
          (
            CASE
              WHEN NULLIF(current_setting('request.headers', true), '') IS NOT NULL
              THEN NULLIF(current_setting('request.headers', true), '')::jsonb ->> 'x-session-id'
              ELSE NULL
            END
          )
        )
      ),
      ''
    ) AS session_id
  )
  SELECT EXISTS (
    SELECT 1
    FROM public.sessions s
    CROSS JOIN hdr
    WHERE hdr.session_id IS NOT NULL
      AND s.session_id = hdr.session_id
      AND (s.expires_at IS NULL OR s.expires_at > now())
  );
$$;

GRANT EXECUTE ON FUNCTION public.has_valid_app_session() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Proteção de colunas sensíveis e RLS em public.ind_lista_usuarios
-- ---------------------------------------------------------------------------
REVOKE SELECT ON public.ind_lista_usuarios FROM anon;
GRANT SELECT (
  id, created_date, updated_date, created_by_id,
  nome_completo, usuario, nivel_acesso, status,
  cargo, tipo, cliente, criado_por, preferred_language, perfil_id
) ON public.ind_lista_usuarios TO anon;

ALTER TABLE public.ind_lista_usuarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_ind_lista_usuarios" ON public.ind_lista_usuarios;
DROP POLICY IF EXISTS "rls_ind_lista_usuarios_session" ON public.ind_lista_usuarios;

CREATE POLICY "rls_ind_lista_usuarios_session"
  ON public.ind_lista_usuarios
  FOR ALL
  TO anon, authenticated
  USING (public.has_valid_app_session())
  WITH CHECK (public.has_valid_app_session());

-- ---------------------------------------------------------------------------
-- 4. Endurecimento de RLS nas tabelas operacionais (exige sessão válida)
--    Rotas públicas (/consulta-*) usam RPCs SECURITY DEFINER (get_public_*),
--    permanecendo 100% funcionais mesmo sem sessão.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_pol record;
  v_tables text[] := ARRAY[
    '01_estoque_produtos',
    '01_vasilhames',
    '01_transbordos',
    '01_expedicao',
    '01_lista_producoes',
    '01_cadastro_pedidos_ind',
    '01_cadastro_produtos',
    '01_clientes',
    '01_cadastro_tanka',
    '01_receitas',
    '01_resultados_cq',
    '01_estoque_ajuste',
    't_saidas',
    't_agendamentos_carregamento',
    't_material_reservas',
    't_estoque_bloqueios',
    't_filtracoes',
    't_saida_leituras',
    't_validacao_leituras',
    'ind_retornos_perdas',
    'ind_programacao_demanda'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);

    -- Remove políticas antigas allow_all / anon_all excessivamente permissivas
    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = v_tbl
        AND (qual = 'true' OR with_check = 'true')
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_tbl);
    END LOOP;

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rls_session_' || v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING (public.has_valid_app_session()) WITH CHECK (public.has_valid_app_session())',
      'rls_session_' || v_tbl,
      v_tbl
    );
  END LOOP;
END $$;

COMMIT;

-- =============================================================================
-- VALIDAÇÃO PÓS-EXECUÇÃO (somente leitura):
-- 1. SELECT count(*) FILTER (WHERE senha IS NOT NULL) AS senhas_texto_puro,
--           count(*) FILTER (WHERE senha_hash IS NOT NULL) AS senhas_com_hash
--    FROM public.ind_lista_usuarios;
--    (Esperado: senhas_texto_puro = 0, senhas_com_hash = 24)
-- 2. Testar GET /rest/v1/ind_lista_usuarios sem header x-session-id -> [] (0 linhas)
-- 3. Testar login pela tela /login e abertura das telas de Usuários, Estoque e Saídas.
-- =============================================================================
