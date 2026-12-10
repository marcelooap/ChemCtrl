-- =============================================================================
-- 085_validacao_unificada.sql
-- Unificação do sistema de validação diretamente nas tabelas definitivas:
--   1. public."01_estoque_produtos"
--   2. public."01_vasilhames"
--   3. public.ind_transbordo_ind (fluxo Expedição da Industrialização)
--
-- Estratégia NÃO-DESTRUTIVA (NÃO executa DROP TABLE em ind_validacoes nem em
-- t_transbordo_validacoes). Idempotente.
--
-- NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Guardas de segurança
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public."01_estoque_produtos"') IS NULL THEN
    RAISE EXCEPTION '085: tabela public."01_estoque_produtos" não encontrada.';
  END IF;

  IF to_regclass('public."01_vasilhames"') IS NULL THEN
    RAISE EXCEPTION '085: tabela public."01_vasilhames" não encontrada.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Colunas de validação e rastreabilidade em public."01_estoque_produtos"
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_estoque_produtos"
  ADD COLUMN IF NOT EXISTS validacao text NOT NULL DEFAULT 'VALIDADO';

ALTER TABLE public."01_estoque_produtos"
  ADD COLUMN IF NOT EXISTS validado_por_id text,
  ADD COLUMN IF NOT EXISTS validado_por_nome text,
  ADD COLUMN IF NOT EXISTS validado_em timestamptz,
  ADD COLUMN IF NOT EXISTS criado_por_nome text,
  ADD COLUMN IF NOT EXISTS numero_op text,
  ADD COLUMN IF NOT EXISTS production_id text,
  ADD COLUMN IF NOT EXISTS transbordo_id uuid,
  ADD COLUMN IF NOT EXISTS validacao_meta jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public."01_estoque_produtos"'::regclass
      AND conname = 'chk_01_estoque_produtos_validacao'
  ) THEN
    ALTER TABLE public."01_estoque_produtos"
      ADD CONSTRAINT chk_01_estoque_produtos_validacao
      CHECK (validacao IN ('PENDENTE', 'VALIDADO'));
  END IF;

  IF to_regclass('public.t_transbordos') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_constraint
       WHERE conrelid = 'public."01_estoque_produtos"'::regclass
         AND conname = 'fk_01_estoque_produtos_transbordo_id'
     ) THEN
    ALTER TABLE public."01_estoque_produtos"
      ADD CONSTRAINT fk_01_estoque_produtos_transbordo_id
      FOREIGN KEY (transbordo_id)
      REFERENCES public.t_transbordos(id)
      ON DELETE SET NULL
      NOT VALID;
  END IF;
END $$;

COMMENT ON COLUMN public."01_estoque_produtos".validacao IS
  'Estado de validação do registro: PENDENTE (aguardando aprovação; não compõe estoque disponível) ou VALIDADO (liberado).';
COMMENT ON COLUMN public."01_estoque_produtos".validado_por_id IS
  'ID do usuário (ChemCtrl) que aprovou a validação.';
COMMENT ON COLUMN public."01_estoque_produtos".validado_por_nome IS
  'Nome do usuário que aprovou a validação.';
COMMENT ON COLUMN public."01_estoque_produtos".validado_em IS
  'Data e hora (timestamptz) da aprovação da validação.';
COMMENT ON COLUMN public."01_estoque_produtos".validacao_meta IS
  'Metadados operacionais da ordem pendente (ex.: origens a baixar na aprovação).';

-- Índices parciais enxutos (preservam Disk I/O)
CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_validacao_pendente
  ON public."01_estoque_produtos" (origem, created_at DESC)
  WHERE validacao = 'PENDENTE';

CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_transbordo_id
  ON public."01_estoque_produtos" (transbordo_id)
  WHERE transbordo_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_production_id
  ON public."01_estoque_produtos" (production_id)
  WHERE production_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_numero_op
  ON public."01_estoque_produtos" (numero_op)
  WHERE numero_op IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Colunas de validação e auditoria em public."01_vasilhames"
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_vasilhames"
  ADD COLUMN IF NOT EXISTS validacao text NOT NULL DEFAULT 'VALIDADO';

ALTER TABLE public."01_vasilhames"
  ADD COLUMN IF NOT EXISTS validado_por_id text,
  ADD COLUMN IF NOT EXISTS validado_por_nome text,
  ADD COLUMN IF NOT EXISTS validado_em timestamptz,
  ADD COLUMN IF NOT EXISTS criado_por_nome text,
  ADD COLUMN IF NOT EXISTS validacao_meta jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public."01_vasilhames"'::regclass
      AND conname = 'chk_01_vasilhames_validacao'
  ) THEN
    ALTER TABLE public."01_vasilhames"
      ADD CONSTRAINT chk_01_vasilhames_validacao
      CHECK (validacao IN ('PENDENTE', 'VALIDADO'));
  END IF;
END $$;

COMMENT ON COLUMN public."01_vasilhames".validacao IS
  'Estado de validação do vasilhame: PENDENTE (aguardando aprovação; indisponível para operações) ou VALIDADO (liberado). Independente da coluna status.';
COMMENT ON COLUMN public."01_vasilhames".validado_por_id IS
  'ID do usuário (ChemCtrl) que aprovou a validação.';
COMMENT ON COLUMN public."01_vasilhames".validado_por_nome IS
  'Nome do usuário que aprovou a validação.';
COMMENT ON COLUMN public."01_vasilhames".validado_em IS
  'Data e hora (timestamptz) da aprovação da validação.';
COMMENT ON COLUMN public."01_vasilhames".validacao_meta IS
  'Metadados operacionais da ordem pendente (ex.: origens a baixar na aprovação).';

CREATE INDEX IF NOT EXISTS idx_01_vasilhames_validacao_pendente
  ON public."01_vasilhames" (origem, created_at DESC)
  WHERE validacao = 'PENDENTE';

-- ---------------------------------------------------------------------------
-- 3. Colunas de validação em public.ind_transbordo_ind (Expedição Ind)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.ind_transbordo_ind') IS NOT NULL THEN
    ALTER TABLE public.ind_transbordo_ind
      ADD COLUMN IF NOT EXISTS validacao text NOT NULL DEFAULT 'VALIDADO';

    ALTER TABLE public.ind_transbordo_ind
      ADD COLUMN IF NOT EXISTS validado_por_id text,
      ADD COLUMN IF NOT EXISTS validado_por_nome text,
      ADD COLUMN IF NOT EXISTS validado_em timestamptz,
      ADD COLUMN IF NOT EXISTS criado_por_nome text;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conrelid = 'public.ind_transbordo_ind'::regclass
        AND conname = 'chk_ind_transbordo_ind_validacao'
    ) THEN
      ALTER TABLE public.ind_transbordo_ind
        ADD CONSTRAINT chk_ind_transbordo_ind_validacao
        CHECK (validacao IN ('PENDENTE', 'VALIDADO'));
    END IF;

    CREATE INDEX IF NOT EXISTS idx_ind_transbordo_ind_validacao_pendente
      ON public.ind_transbordo_ind (created_date DESC)
      WHERE validacao = 'PENDENTE';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. RPC atômica de aprovação de validação (compatível com auth customizada)
--    - Verifica permissão (ind_validacao / tb_validacao) na tabela usuarios +
--      perfil_permissoes quando o usuário está cadastrado.
--    - Executa UPDATE condicional WHERE validacao = 'PENDENTE' (atômico):
--      impede dupla aprovação, corrida entre usuários, registro inexistente
--      e rebaixamento de VALIDADO para PENDENTE.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aprovar_registro_validacao(
  p_tabela            text,
  p_id                text,
  p_modulo            text,
  p_validado_por_id   text DEFAULT NULL,
  p_validado_por_nome text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perm_recurso text;
  v_has_perm     boolean := false;
  v_user_perfil  text;
  v_user_ativo   boolean;
  v_now          timestamptz := now();
  v_exists       boolean := false;
  v_current      text;
  v_updated_id   text;
BEGIN
  IF p_tabela NOT IN ('01_estoque_produtos', '01_vasilhames', 'ind_transbordo_ind') THEN
    RAISE EXCEPTION 'INVALID_TABLE: tabela % não suportada para validação.', p_tabela;
  END IF;

  IF p_id IS NULL OR btrim(p_id) = '' THEN
    RAISE EXCEPTION 'INVALID_ID: identificador do registro obrigatório.';
  END IF;

  v_perm_recurso := CASE upper(coalesce(p_modulo, ''))
    WHEN 'INDUSTRIALIZACAO' THEN 'ind_validacao'
    WHEN 'TRANSBORDO'       THEN 'tb_validacao'
    ELSE NULL
  END;

  IF v_perm_recurso IS NULL THEN
    RAISE EXCEPTION 'INVALID_MODULE: módulo % inválido (use INDUSTRIALIZACAO ou TRANSBORDO).', p_modulo;
  END IF;

  -- Validação de permissão contra o RBAC customizado do ChemCtrl (usuarios + perfil_permissoes)
  IF p_validado_por_id IS NOT NULL AND btrim(p_validado_por_id) <> '' THEN
    IF to_regclass('public.usuarios') IS NOT NULL THEN
      SELECT u.perfil, coalesce(u.ativo, true)
        INTO v_user_perfil, v_user_ativo
        FROM public.usuarios u
       WHERE u.id::text = p_validado_por_id
       LIMIT 1;

      IF NOT FOUND OR NOT v_user_ativo THEN
        RAISE EXCEPTION 'FORBIDDEN: usuário não encontrado ou inativo.';
      END IF;

      IF lower(coalesce(v_user_perfil, '')) IN ('admin', 'administrador', 'superadmin') THEN
        v_has_perm := true;
      ELSIF to_regclass('public.perfil_permissoes') IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1
            FROM public.perfil_permissoes pp
           WHERE pp.perfil = v_user_perfil
             AND pp.recurso = v_perm_recurso
             AND (
               coalesce(pp.pode_editar, false)
               OR coalesce(pp.pode_criar, false)
               OR coalesce(pp.pode_visualizar, false)
             )
        ) INTO v_has_perm;
      END IF;

      IF NOT v_has_perm THEN
        RAISE EXCEPTION 'FORBIDDEN: usuário sem permissão (%) para aprovar validações.', v_perm_recurso;
      END IF;
    END IF;
  END IF;

  -- Atualização atômica: apenas registros com validacao = 'PENDENTE'
  IF p_tabela = '01_estoque_produtos' THEN
    UPDATE public."01_estoque_produtos"
       SET validacao         = 'VALIDADO',
           validado_por_id   = nullif(btrim(coalesce(p_validado_por_id, '')), ''),
           validado_por_nome = nullif(btrim(coalesce(p_validado_por_nome, '')), ''),
           validado_em       = v_now,
           updated_at        = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT true, validacao INTO v_exists, v_current
        FROM public."01_estoque_produtos"
       WHERE id::text = p_id
       LIMIT 1;
    END IF;

  ELSIF p_tabela = '01_vasilhames' THEN
    UPDATE public."01_vasilhames"
       SET validacao         = 'VALIDADO',
           validado_por_id   = nullif(btrim(coalesce(p_validado_por_id, '')), ''),
           validado_por_nome = nullif(btrim(coalesce(p_validado_por_nome, '')), ''),
           validado_em       = v_now,
           updated_at        = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT true, validacao INTO v_exists, v_current
        FROM public."01_vasilhames"
       WHERE id::text = p_id
       LIMIT 1;
    END IF;

  ELSIF p_tabela = 'ind_transbordo_ind' THEN
    UPDATE public.ind_transbordo_ind
       SET validacao         = 'VALIDADO',
           validado_por_id   = nullif(btrim(coalesce(p_validado_por_id, '')), ''),
           validado_por_nome = nullif(btrim(coalesce(p_validado_por_nome, '')), ''),
           validado_em       = v_now,
           updated_date      = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT true, validacao INTO v_exists, v_current
        FROM public.ind_transbordo_ind
       WHERE id::text = p_id
       LIMIT 1;
    END IF;
  END IF;

  IF v_updated_id IS NULL THEN
    IF NOT coalesce(v_exists, false) THEN
      RAISE EXCEPTION 'NOT_FOUND: registro % não encontrado em %.', p_id, p_tabela;
    END IF;
    IF v_current = 'VALIDADO' THEN
      RAISE EXCEPTION 'ALREADY_VALIDATED: este registro já foi validado anteriormente.';
    END IF;
    RAISE EXCEPTION 'CONFLICT: não foi possível validar o registro % (estado atual: %).', p_id, coalesce(v_current, 'desconhecido');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'tabela', p_tabela,
    'id', v_updated_id,
    'validacao', 'VALIDADO',
    'validado_por_id', nullif(btrim(coalesce(p_validado_por_id, '')), ''),
    'validado_por_nome', nullif(btrim(coalesce(p_validado_por_nome, '')), ''),
    'validado_em', v_now
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.aprovar_registro_validacao(text, text, text, text, text)
  TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Realtime + reload do schema PostgREST
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_estoque_produtos" REPLICA IDENTITY FULL;
ALTER TABLE public."01_vasilhames" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF to_regclass('public.ind_transbordo_ind') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.ind_transbordo_ind REPLICA IDENTITY FULL';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_estoque_produtos";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_vasilhames";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    IF to_regclass('public.ind_transbordo_ind') IS NOT NULL THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.ind_transbordo_ind;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END IF;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
