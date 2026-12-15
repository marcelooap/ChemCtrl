-- =============================================================================
-- REMOÇÃO DA FUNCIONALIDADE PROGRAMAÇÃO (Industrialização)
-- Tabela: public.ind_programacao_demanda
--
-- Escopo exclusivo da tela Programação. Não altera outras tabelas.
-- =============================================================================

BEGIN;

-- 1) Remover da publication realtime (Postgres não aceita IF EXISTS aqui)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime DROP TABLE public.ind_programacao_demanda;
EXCEPTION
  WHEN undefined_object THEN NULL;  -- publication ou tabela ausente
  WHEN undefined_table THEN NULL;
  WHEN OTHERS THEN
    -- ex.: tabela não está na publication
    IF SQLSTATE IN ('42704', '42P01', '55000') THEN
      NULL;
    ELSE
      RAISE;
    END IF;
END $$;

-- 2) Remover vínculos de permissão exclusivos (programming.*)
-- usuario_permissoes usa permissao_id (FK → permissoes.id)
-- perfil_permissoes usa permission_key
DELETE FROM public.usuario_permissoes
WHERE permissao_id IN (
  'programming.view',
  'programming.create',
  'programming.edit',
  'programming.delete'
)
OR permissao_id IN (
  SELECT p.id FROM public.permissoes p
  WHERE p.codigo IN (
    'programming.view',
    'programming.create',
    'programming.edit',
    'programming.delete'
  )
);

DELETE FROM public.perfil_permissoes
WHERE permission_key IN (
  'programming.view',
  'programming.create',
  'programming.edit',
  'programming.delete'
);

DELETE FROM public.permissoes
WHERE id IN (
  'programming.view',
  'programming.create',
  'programming.edit',
  'programming.delete'
)
OR codigo IN (
  'programming.view',
  'programming.create',
  'programming.edit',
  'programming.delete'
);

-- 3) Resincronizar permissões em sessões ativas (se a função existir)
DO $$
DECLARE
  s record;
BEGIN
  FOR s IN SELECT DISTINCT user_id FROM public.sessions WHERE expires_at > now() LOOP
    BEGIN
      PERFORM public._sync_user_sessions_permissions(s.user_id);
    EXCEPTION
      WHEN undefined_function THEN NULL;
    END;
  END LOOP;
END $$;

-- 4) Dropar a tabela (CASCADE remove índices, policies e trigger exclusivos)
DROP TABLE IF EXISTS public.ind_programacao_demanda CASCADE;

COMMIT;

SELECT pg_notify('pgrst', 'reload schema');
