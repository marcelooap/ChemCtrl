-- =============================================================================
-- Performance & Estabilidade: Login, Realtime e Índices Críticos
-- =============================================================================
-- Objetivo:
--   1) Otimizar `login_user` (remover leitura de information_schema por login
--      e definir statement_timeout = '10s' para evitar timeout em picos).
--   2) Limpar sessões expiradas antigas e garantir índices de autenticação.
--   3) Remover tabelas de cadastro/sistema da publicação `supabase_realtime`
--      para derrubar o consumo de WAL (8M+ chamadas no pg_stat_statements).
--   4) Criar índices compostos `(created_at DESC, id DESC)` nas tabelas mais
--      pesadas do `pg_stat_statements` (t_saidas, t_vasilhames, t_transbordos,
--      estoque_produtos, productions) para eliminar Seq Scan + Sort na paginação.
--
-- Seguro para rodar múltiplas vezes (idempotente).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Otimização da RPC login_user
--    Base: migration_user_permissions.sql (_resolve_user_authz + ind_lista_usuarios + rate limit)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION login_user(p_username text, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
SET statement_timeout = '10s'
AS $$
DECLARE
  v_row jsonb;
  v_session_id text;
  v_permissions jsonb := '[]'::jsonb;
  v_modules text[] := ARRAY[]::text[];
  v_authz jsonb;
  v_perfil jsonb;
  v_perfil_id text;
  v_senha_hash text;
  v_status text;
  v_admin_id text;
BEGIN
  PERFORM check_login_rate_limit(p_username);

  SELECT to_jsonb(u) INTO v_row
  FROM ind_lista_usuarios u
  WHERE u.usuario = p_username
  LIMIT 1;

  IF v_row IS NULL THEN
    PERFORM register_failed_login_attempt(p_username);
    RETURN jsonb_build_object('success', false, 'error', 'Usuário ou senha inválidos.');
  END IF;

  v_status := COALESCE(v_row->>'status', 'Ativo');
  IF v_status = 'Inativo' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Usuário inativo. Contate o administrador do sistema.');
  END IF;

  v_senha_hash := v_row->>'senha_hash';
  IF v_senha_hash IS NULL OR v_senha_hash = '' OR v_senha_hash != extensions.crypt(p_password, v_senha_hash) THEN
    PERFORM register_failed_login_attempt(p_username);
    RETURN jsonb_build_object('success', false, 'error', 'Usuário ou senha inválidos.');
  END IF;

  v_perfil_id := NULLIF(v_row->>'perfil_id', '');

  IF v_perfil_id IS NULL THEN
    SELECT id INTO v_admin_id
    FROM perfis
    WHERE slug = 'administrador' OR nome = 'Administrador' OR id = 'perfil_administrador'
    LIMIT 1;

    IF v_admin_id IS NOT NULL THEN
      UPDATE ind_lista_usuarios SET perfil_id = v_admin_id WHERE id = v_row->>'id';
      v_perfil_id := v_admin_id;
    END IF;
  END IF;

  IF v_perfil_id IS NOT NULL THEN
    SELECT to_jsonb(p) INTO v_perfil
    FROM perfis p
    WHERE p.id = v_perfil_id
    LIMIT 1;
  END IF;

  v_authz := _resolve_user_authz(v_row->>'id');
  v_permissions := COALESCE(v_authz->'permissions', '[]'::jsonb);
  SELECT COALESCE(array_agg(value), ARRAY[]::text[])
  INTO v_modules
  FROM jsonb_array_elements_text(COALESCE(v_authz->'modules', '[]'::jsonb)) AS value;

  v_session_id := gen_random_uuid()::text;

  -- Insert direto sem consultar information_schema.columns a cada login
  BEGIN
    INSERT INTO sessions (
      session_id, user_id, nome_completo, usuario, nivel_acesso, tipo, cliente, cargo,
      expires_at, perfil_id, permissions, last_activity
    )
    VALUES (
      v_session_id,
      v_row->>'id',
      v_row->>'nome_completo',
      v_row->>'usuario',
      v_row->>'nivel_acesso',
      COALESCE(v_row->>'tipo', 'interno'),
      v_row->>'cliente',
      v_row->>'cargo',
      now() + interval '24 hours',
      v_perfil_id,
      COALESCE(v_permissions, '[]'::jsonb),
      now()
    );
  EXCEPTION WHEN undefined_column THEN
    INSERT INTO sessions (
      session_id, user_id, nome_completo, usuario, nivel_acesso, tipo, cliente, cargo, expires_at
    )
    VALUES (
      v_session_id,
      v_row->>'id',
      v_row->>'nome_completo',
      v_row->>'usuario',
      v_row->>'nivel_acesso',
      COALESCE(v_row->>'tipo', 'interno'),
      v_row->>'cliente',
      v_row->>'cargo',
      now() + interval '24 hours'
    );
  END;

  PERFORM reset_login_attempts(p_username);

  RETURN jsonb_build_object(
    'success', true,
    'session_id', v_session_id,
    'user', jsonb_build_object(
      'id', v_row->>'id',
      'nome_completo', v_row->>'nome_completo',
      'usuario', v_row->>'usuario',
      'nivel_acesso', v_row->>'nivel_acesso',
      'status', v_status,
      'tipo', COALESCE(v_row->>'tipo', 'interno'),
      'cliente', v_row->>'cliente',
      'cargo', v_row->>'cargo',
      'preferred_language', COALESCE(NULLIF(v_row->>'preferred_language', ''), 'pt-BR'),
      'perfil_id', v_perfil_id,
      'perfil', CASE
        WHEN v_perfil IS NULL THEN NULL
        ELSE jsonb_build_object(
          'id', v_perfil->>'id',
          'nome', v_perfil->>'nome',
          'slug', v_perfil->>'slug',
          'default_route', v_perfil->>'default_route'
        )
      END,
      'permissions', COALESCE(v_permissions, '[]'::jsonb),
      'modules', to_jsonb(COALESCE(v_modules, ARRAY[]::text[]))
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION login_user(text, text) TO anon;

-- -----------------------------------------------------------------------------
-- 2) Limpeza de sessões expiradas + índices de autenticação
-- -----------------------------------------------------------------------------
DELETE FROM sessions
WHERE expires_at < now() - interval '7 days';

DO $$
BEGIN
  IF to_regclass('public.ind_lista_usuarios') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_ind_lista_usuarios_usuario ON public.ind_lista_usuarios (usuario)';
  END IF;

  IF to_regclass('public.sessions') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_sessions_session_id ON public.sessions (session_id)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON public.sessions (expires_at)';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3) Redução de carga no Supabase Realtime
--    Remove tabelas de cadastro quase estáticas e tabelas internas da publicação
--    supabase_realtime (mantendo intactas as tabelas operacionais em tempo real).
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_tables_to_remove text[] := ARRAY[
    '01_cadastro_produtos',
    '01_cadastro_tanka',
    'cadastro_produtos',
    'cadastro_tanka',
    't_produtos',
    't_clientes',
    'sessions',
    'rate_limit_attempts',
    'audit_logs'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables_to_remove LOOP
      IF EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4) Índices compostos para as tabelas mais lentas do pg_stat_statements
--    Alinhados ao padrão de paginação: ORDER BY created_at DESC, id DESC
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.t_saidas') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_t_saidas_created_id_desc ON public.t_saidas (created_at DESC, id DESC)';
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 't_saidas' AND column_name = 'status') THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_t_saidas_status ON public.t_saidas (status)';
    END IF;
  END IF;

  IF to_regclass('public.t_vasilhames') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_t_vasilhames_created_id_desc ON public.t_vasilhames (created_at DESC, id DESC)';
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 't_vasilhames' AND column_name = 'status') THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_t_vasilhames_status ON public.t_vasilhames (status)';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 't_vasilhames' AND column_name = 'transbordo_id') THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_t_vasilhames_transbordo_id ON public.t_vasilhames (transbordo_id)';
    END IF;
  END IF;

  IF to_regclass('public.t_transbordos') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_t_transbordos_created_id_desc ON public.t_transbordos (created_at DESC, id DESC)';
  END IF;

  IF to_regclass('public.estoque_produtos') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'estoque_produtos' AND column_name = 'created_at') THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_estoque_produtos_created_id_desc ON public.estoque_produtos (created_at DESC, id DESC)';
    END IF;
  END IF;

  IF to_regclass('public.productions') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'productions' AND column_name = 'created_date') THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_productions_created_date_id_desc ON public.productions (created_date DESC, id DESC)';
    END IF;
  END IF;
END $$;

-- Atualiza estatísticas do planejador imediatamente
ANALYZE;

-- Auditoria: exibe quais tabelas permaneceram na publicação supabase_realtime
SELECT schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
