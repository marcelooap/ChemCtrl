-- =============================================================================
-- 089_bloqueio_saldo_granular.sql
-- Bloqueio granular de saldo por local: Embalado (quantidade), Tanque/Vasilhame
-- (mesmo com mistura de lotes) e Tanka (saldo do lote na tanka).
-- Reaproveita a tabela existente `public.t_estoque_bloqueios` (sem criar novas
-- tabelas), mantendo histórico completo de eventos (BLOQUEIO / DESBLOQUEIO) e
-- sincronizando `public."01_estoque_produtos".bloqueado`.
-- Admin-only. Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Colunas granulares e controle de vigência em `public.t_estoque_bloqueios`
-- ---------------------------------------------------------------------------
ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS tipo_local text;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS quantidade_bloqueada numeric(14, 3);

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS volume_l numeric(14, 3);

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS unidade text;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS vasilhame_id uuid;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS vasilhame_placa text;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS tanka_id uuid;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS tanka_codigo text;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT false;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS bloqueio_origem_id uuid REFERENCES public.t_estoque_bloqueios(id) ON DELETE SET NULL;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS desbloqueado_em timestamptz;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS desbloqueado_por_id text;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS desbloqueado_por_nome text;

ALTER TABLE public.t_estoque_bloqueios
  ADD COLUMN IF NOT EXISTS desbloqueio_justificativa text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_t_estoque_bloqueios_tipo_local'
      AND conrelid = 'public.t_estoque_bloqueios'::regclass
  ) THEN
    ALTER TABLE public.t_estoque_bloqueios
      ADD CONSTRAINT chk_t_estoque_bloqueios_tipo_local
      CHECK (tipo_local IS NULL OR tipo_local IN ('embalado', 'tanque', 'tanka', 'total'));
  END IF;
END $$;

-- Índices parciais para leitura O(1) apenas dos bloqueios ativos
CREATE INDEX IF NOT EXISTS idx_eb_ativos_ep
  ON public.t_estoque_bloqueios (estoque_produtos_id)
  WHERE tipo_evento = 'BLOQUEIO' AND ativo = true;

CREATE INDEX IF NOT EXISTS idx_eb_ativos_legacy
  ON public.t_estoque_bloqueios (legacy_estoque_id)
  WHERE tipo_evento = 'BLOQUEIO' AND ativo = true AND legacy_estoque_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_eb_ativos_vasilhame
  ON public.t_estoque_bloqueios (vasilhame_id)
  WHERE tipo_evento = 'BLOQUEIO' AND ativo = true AND vasilhame_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_eb_ativos_tanka
  ON public.t_estoque_bloqueios (tanka_id, tanka_codigo)
  WHERE tipo_evento = 'BLOQUEIO' AND ativo = true AND tipo_local = 'tanka';

-- ---------------------------------------------------------------------------
-- 2. RPC: bloquear saldo granular (embalado / tanque / tanka)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ep_bloquear_saldo_lote(
  p_estoque_produtos_id bigint,
  p_itens jsonb,
  p_motivo text,
  p_modulo_origem text DEFAULT 'transbordo'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session jsonb;
  v_user_id text;
  v_user_nome text;
  v_ep public."01_estoque_produtos"%ROWTYPE;
  v_modulo text;
  v_item jsonb;
  v_tipo text;
  v_qtd numeric;
  v_vol numeric;
  v_unidade text;
  v_vas_id uuid;
  v_vas_placa text;
  v_tanka_id uuid;
  v_tanka_codigo text;
  v_inserted_id uuid;
  v_inserted_ids uuid[] := ARRAY[]::uuid[];
  v_exists boolean;
  v_now timestamptz := now();
BEGIN
  PERFORM public._require_admin_bloqueio_lote();

  IF p_estoque_produtos_id IS NULL THEN
    RAISE EXCEPTION 'estoque_produtos_id obrigatório' USING ERRCODE = '22023';
  END IF;

  IF p_motivo IS NULL OR length(btrim(p_motivo)) = 0 THEN
    RAISE EXCEPTION 'Motivo do bloqueio obrigatório' USING ERRCODE = '22023';
  END IF;

  IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' OR jsonb_array_length(p_itens) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um saldo, tanque ou tanka para bloquear.' USING ERRCODE = '22023';
  END IF;

  v_modulo := lower(trim(coalesce(p_modulo_origem, 'transbordo')));
  IF v_modulo NOT IN ('industrializacao', 'transbordo') THEN
    RAISE EXCEPTION 'modulo_origem inválido' USING ERRCODE = '22023';
  END IF;

  v_session := public.get_current_session();
  v_user_id := coalesce(
    v_session ->> 'id',
    v_session ->> 'user_id',
    v_session ->> 'usuario_id',
    ''
  );
  v_user_nome := coalesce(
    nullif(trim(v_session ->> 'nome_completo'), ''),
    nullif(trim(v_session ->> 'nome'), ''),
    nullif(trim(v_session ->> 'name'), ''),
    nullif(trim(v_session ->> 'email'), ''),
    'Administrador'
  );

  PERFORM pg_advisory_xact_lock(76089, (p_estoque_produtos_id % 2147483647)::integer);

  SELECT *
    INTO v_ep
  FROM public."01_estoque_produtos"
  WHERE id = p_estoque_produtos_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de estoque não encontrado: %', p_estoque_produtos_id
      USING ERRCODE = 'P0002';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens)
  LOOP
    v_tipo := lower(trim(coalesce(v_item ->> 'tipo_local', '')));
    IF v_tipo NOT IN ('embalado', 'tanque', 'tanka', 'total') THEN
      RAISE EXCEPTION 'tipo_local inválido: %', v_tipo USING ERRCODE = '22023';
    END IF;

    v_qtd := round(coalesce(NULLIF(v_item ->> 'quantidade', '')::numeric, 0), 3);
    IF v_qtd <= 0 THEN
      RAISE EXCEPTION 'Quantidade a bloquear deve ser maior que zero.' USING ERRCODE = '22023';
    END IF;

    v_vol := CASE
      WHEN NULLIF(v_item ->> 'volume_l', '') IS NOT NULL
      THEN round((v_item ->> 'volume_l')::numeric, 3)
      ELSE NULL
    END;
    v_unidade := nullif(trim(coalesce(v_item ->> 'unidade', v_ep.unidade_medida, '')), '');

    v_vas_id := CASE
      WHEN NULLIF(trim(coalesce(v_item ->> 'vasilhame_id', '')), '') IS NOT NULL
      THEN (trim(v_item ->> 'vasilhame_id'))::uuid
      ELSE NULL
    END;
    v_vas_placa := nullif(trim(coalesce(v_item ->> 'vasilhame_placa', '')), '');

    v_tanka_id := CASE
      WHEN NULLIF(trim(coalesce(v_item ->> 'tanka_id', '')), '') IS NOT NULL
      THEN (trim(v_item ->> 'tanka_id'))::uuid
      ELSE NULL
    END;
    v_tanka_codigo := nullif(trim(coalesce(v_item ->> 'tanka_codigo', '')), '');

    IF v_tipo = 'tanque' THEN
      IF v_vas_id IS NULL THEN
        RAISE EXCEPTION 'Selecione o tanque a bloquear.' USING ERRCODE = '22023';
      END IF;
      SELECT EXISTS (
        SELECT 1
        FROM public.t_estoque_bloqueios
        WHERE tipo_evento = 'BLOQUEIO'
          AND ativo = true
          AND tipo_local = 'tanque'
          AND vasilhame_id = v_vas_id
      ) INTO v_exists;
      IF v_exists THEN
        RAISE EXCEPTION 'O tanque % já está bloqueado.', coalesce(v_vas_placa, v_vas_id::text)
          USING ERRCODE = 'P0001';
      END IF;
    END IF;

    IF v_tipo = 'tanka' THEN
      IF v_tanka_id IS NULL AND v_tanka_codigo IS NULL THEN
        RAISE EXCEPTION 'Selecione a tanka a bloquear.' USING ERRCODE = '22023';
      END IF;
      SELECT EXISTS (
        SELECT 1
        FROM public.t_estoque_bloqueios
        WHERE tipo_evento = 'BLOQUEIO'
          AND ativo = true
          AND tipo_local = 'tanka'
          AND estoque_produtos_id = v_ep.id
          AND (
            (v_tanka_id IS NOT NULL AND tanka_id = v_tanka_id)
            OR (v_tanka_codigo IS NOT NULL AND upper(trim(coalesce(tanka_codigo, ''))) = upper(trim(v_tanka_codigo)))
          )
      ) INTO v_exists;
      IF v_exists THEN
        RAISE EXCEPTION 'O saldo deste lote na tanka % já está bloqueado.', coalesce(v_tanka_codigo, v_tanka_id::text)
          USING ERRCODE = 'P0001';
      END IF;
    END IF;

    INSERT INTO public.t_estoque_bloqueios (
      estoque_produtos_id,
      legacy_estoque_id,
      legacy_mp_id_text,
      origem,
      modulo_origem,
      tipo_evento,
      motivo,
      produto_codigo,
      produto_nome,
      lote,
      saldo_final,
      usuario_id,
      usuario_nome,
      tipo_local,
      quantidade_bloqueada,
      volume_l,
      unidade,
      vasilhame_id,
      vasilhame_placa,
      tanka_id,
      tanka_codigo,
      ativo,
      created_at
    ) VALUES (
      v_ep.id,
      v_ep.legacy_estoque_id,
      v_ep.legacy_mp_id_text,
      v_ep.origem,
      v_modulo,
      'BLOQUEIO',
      btrim(p_motivo),
      v_ep.produto_codigo,
      v_ep.produto_nome,
      v_ep.lote,
      coalesce(v_ep.saldo_final, 0),
      v_user_id,
      v_user_nome,
      v_tipo,
      v_qtd,
      v_vol,
      v_unidade,
      v_vas_id,
      v_vas_placa,
      v_tanka_id,
      v_tanka_codigo,
      true,
      v_now
    )
    RETURNING id INTO v_inserted_id;

    v_inserted_ids := array_append(v_inserted_ids, v_inserted_id);
  END LOOP;

  UPDATE public."01_estoque_produtos"
  SET
    bloqueado = true,
    bloqueio_motivo = btrim(p_motivo),
    bloqueado_em = v_now,
    bloqueado_por_id = v_user_id,
    bloqueado_por_nome = v_user_nome,
    updated_at = v_now
  WHERE id = v_ep.id;

  RETURN jsonb_build_object(
    'ok', true,
    'estoque_produtos_id', v_ep.id,
    'legacy_estoque_id', v_ep.legacy_estoque_id,
    'legacy_mp_id_text', v_ep.legacy_mp_id_text,
    'origem', v_ep.origem,
    'bloqueado', true,
    'motivo', btrim(p_motivo),
    'usuario_id', v_user_id,
    'usuario_nome', v_user_nome,
    'bloqueado_em', v_now,
    'bloqueio_ids', to_jsonb(v_inserted_ids)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.ep_bloquear_saldo_lote(bigint, jsonb, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. RPC: desbloquear saldo granular (selecionados ou todos do lote)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ep_desbloquear_saldo_lote(
  p_estoque_produtos_id bigint,
  p_bloqueio_ids uuid[] DEFAULT NULL,
  p_justificativa text DEFAULT '',
  p_modulo_origem text DEFAULT 'transbordo'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session jsonb;
  v_user_id text;
  v_user_nome text;
  v_ep public."01_estoque_produtos"%ROWTYPE;
  v_modulo text;
  v_row public.t_estoque_bloqueios%ROWTYPE;
  v_remaining int := 0;
  v_latest public.t_estoque_bloqueios%ROWTYPE;
  v_now timestamptz := now();
  v_unblocked_count int := 0;
BEGIN
  PERFORM public._require_admin_bloqueio_lote();

  IF p_estoque_produtos_id IS NULL THEN
    RAISE EXCEPTION 'estoque_produtos_id obrigatório' USING ERRCODE = '22023';
  END IF;

  IF p_justificativa IS NULL OR length(btrim(p_justificativa)) = 0 THEN
    RAISE EXCEPTION 'Justificativa do desbloqueio obrigatória' USING ERRCODE = '22023';
  END IF;

  v_modulo := lower(trim(coalesce(p_modulo_origem, 'transbordo')));
  IF v_modulo NOT IN ('industrializacao', 'transbordo') THEN
    RAISE EXCEPTION 'modulo_origem inválido' USING ERRCODE = '22023';
  END IF;

  v_session := public.get_current_session();
  v_user_id := coalesce(
    v_session ->> 'id',
    v_session ->> 'user_id',
    v_session ->> 'usuario_id',
    ''
  );
  v_user_nome := coalesce(
    nullif(trim(v_session ->> 'nome_completo'), ''),
    nullif(trim(v_session ->> 'nome'), ''),
    nullif(trim(v_session ->> 'name'), ''),
    nullif(trim(v_session ->> 'email'), ''),
    'Administrador'
  );

  PERFORM pg_advisory_xact_lock(76089, (p_estoque_produtos_id % 2147483647)::integer);

  SELECT *
    INTO v_ep
  FROM public."01_estoque_produtos"
  WHERE id = p_estoque_produtos_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de estoque não encontrado: %', p_estoque_produtos_id
      USING ERRCODE = 'P0002';
  END IF;

  FOR v_row IN
    SELECT *
    FROM public.t_estoque_bloqueios
    WHERE estoque_produtos_id = v_ep.id
      AND tipo_evento = 'BLOQUEIO'
      AND ativo = true
      AND (
        p_bloqueio_ids IS NULL
        OR cardinality(p_bloqueio_ids) = 0
        OR id = ANY (p_bloqueio_ids)
      )
    FOR UPDATE
  LOOP
    UPDATE public.t_estoque_bloqueios
    SET
      ativo = false,
      desbloqueado_em = v_now,
      desbloqueado_por_id = v_user_id,
      desbloqueado_por_nome = v_user_nome,
      desbloqueio_justificativa = btrim(p_justificativa)
    WHERE id = v_row.id;

    INSERT INTO public.t_estoque_bloqueios (
      estoque_produtos_id,
      legacy_estoque_id,
      legacy_mp_id_text,
      origem,
      modulo_origem,
      tipo_evento,
      motivo,
      produto_codigo,
      produto_nome,
      lote,
      saldo_final,
      usuario_id,
      usuario_nome,
      tipo_local,
      quantidade_bloqueada,
      volume_l,
      unidade,
      vasilhame_id,
      vasilhame_placa,
      tanka_id,
      tanka_codigo,
      ativo,
      bloqueio_origem_id,
      created_at
    ) VALUES (
      v_ep.id,
      v_ep.legacy_estoque_id,
      v_ep.legacy_mp_id_text,
      v_ep.origem,
      v_modulo,
      'DESBLOQUEIO',
      btrim(p_justificativa),
      v_ep.produto_codigo,
      v_ep.produto_nome,
      v_ep.lote,
      coalesce(v_ep.saldo_final, 0),
      v_user_id,
      v_user_nome,
      v_row.tipo_local,
      v_row.quantidade_bloqueada,
      v_row.volume_l,
      v_row.unidade,
      v_row.vasilhame_id,
      v_row.vasilhame_placa,
      v_row.tanka_id,
      v_row.tanka_codigo,
      false,
      v_row.id,
      v_now
    );

    v_unblocked_count := v_unblocked_count + 1;
  END LOOP;

  -- Fallback: lote legado bloqueado sem linha ativa em t_estoque_bloqueios
  IF v_unblocked_count = 0 AND COALESCE(v_ep.bloqueado, false) = true THEN
    INSERT INTO public.t_estoque_bloqueios (
      estoque_produtos_id,
      legacy_estoque_id,
      legacy_mp_id_text,
      origem,
      modulo_origem,
      tipo_evento,
      motivo,
      produto_codigo,
      produto_nome,
      lote,
      saldo_final,
      usuario_id,
      usuario_nome,
      ativo,
      created_at
    ) VALUES (
      v_ep.id,
      v_ep.legacy_estoque_id,
      v_ep.legacy_mp_id_text,
      v_ep.origem,
      v_modulo,
      'DESBLOQUEIO',
      btrim(p_justificativa),
      v_ep.produto_codigo,
      v_ep.produto_nome,
      v_ep.lote,
      coalesce(v_ep.saldo_final, 0),
      v_user_id,
      v_user_nome,
      false,
      v_now
    );
  END IF;

  SELECT COUNT(*)::int
    INTO v_remaining
  FROM public.t_estoque_bloqueios
  WHERE estoque_produtos_id = v_ep.id
    AND tipo_evento = 'BLOQUEIO'
    AND ativo = true;

  IF v_remaining > 0 THEN
    SELECT *
      INTO v_latest
    FROM public.t_estoque_bloqueios
    WHERE estoque_produtos_id = v_ep.id
      AND tipo_evento = 'BLOQUEIO'
      AND ativo = true
    ORDER BY created_at DESC
    LIMIT 1;

    UPDATE public."01_estoque_produtos"
    SET
      bloqueado = true,
      bloqueio_motivo = v_latest.motivo,
      bloqueado_em = v_latest.created_at,
      bloqueado_por_id = v_latest.usuario_id,
      bloqueado_por_nome = v_latest.usuario_nome,
      updated_at = v_now
    WHERE id = v_ep.id;
  ELSE
    UPDATE public."01_estoque_produtos"
    SET
      bloqueado = false,
      bloqueio_motivo = NULL,
      bloqueado_em = NULL,
      bloqueado_por_id = NULL,
      bloqueado_por_nome = NULL,
      updated_at = v_now
    WHERE id = v_ep.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'estoque_produtos_id', v_ep.id,
    'legacy_estoque_id', v_ep.legacy_estoque_id,
    'legacy_mp_id_text', v_ep.legacy_mp_id_text,
    'origem', v_ep.origem,
    'bloqueado', (v_remaining > 0),
    'remaining_count', v_remaining,
    'unblocked_count', v_unblocked_count,
    'motivo', CASE WHEN v_remaining > 0 THEN v_latest.motivo ELSE NULL END,
    'bloqueado_em', CASE WHEN v_remaining > 0 THEN v_latest.created_at ELSE NULL END,
    'usuario_id', CASE WHEN v_remaining > 0 THEN v_latest.usuario_id ELSE v_user_id END,
    'usuario_nome', CASE WHEN v_remaining > 0 THEN v_latest.usuario_nome ELSE v_user_nome END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.ep_desbloquear_saldo_lote(bigint, uuid[], text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. RPC: listar todos os bloqueios ativos (da própria t_estoque_bloqueios)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ep_listar_bloqueios_ativos()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.bloqueado_em DESC), '[]'::jsonb)
    INTO v_result
  FROM (
    SELECT
      id,
      estoque_produtos_id,
      legacy_estoque_id,
      tipo_local,
      quantidade_bloqueada AS quantidade,
      volume_l,
      unidade,
      vasilhame_id,
      vasilhame_placa,
      tanka_id,
      tanka_codigo,
      lote,
      produto_codigo,
      produto_nome,
      motivo,
      usuario_id AS bloqueado_por_id,
      usuario_nome AS bloqueado_por_nome,
      created_at AS bloqueado_em
    FROM public.t_estoque_bloqueios
    WHERE tipo_evento = 'BLOQUEIO'
      AND ativo = true
    ORDER BY created_at DESC
  ) t;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ep_listar_bloqueios_ativos() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Atualiza ep_assert_lotes_disponiveis para diferenciar bloqueio total
--    de bloqueio granular (por local/tanque/tanka).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ep_assert_lotes_disponiveis(
  p_estoque_produtos_ids bigint[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids bigint[];
  v_blocked record;
  v_count int;
BEGIN
  IF p_estoque_produtos_ids IS NULL OR cardinality(p_estoque_produtos_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'checked', 0);
  END IF;

  SELECT ARRAY_AGG(DISTINCT x)
    INTO v_ids
  FROM unnest(p_estoque_produtos_ids) AS x
  WHERE x IS NOT NULL;

  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'checked', 0);
  END IF;

  -- Só bloqueia globalmente se o lote estiver marcado bloqueado SEM bloqueios
  -- granulares ativos (bloqueio total legado/MP) ou com tipo_local = 'total'.
  SELECT COUNT(*)::int INTO v_count
  FROM public."01_estoque_produtos" ep
  WHERE ep.id = ANY (v_ids)
    AND COALESCE(ep.bloqueado, false) = true
    AND (
      NOT EXISTS (
        SELECT 1
        FROM public.t_estoque_bloqueios b
        WHERE b.estoque_produtos_id = ep.id
          AND b.tipo_evento = 'BLOQUEIO'
          AND b.ativo = true
      )
      OR EXISTS (
        SELECT 1
        FROM public.t_estoque_bloqueios b
        WHERE b.estoque_produtos_id = ep.id
          AND b.tipo_evento = 'BLOQUEIO'
          AND b.ativo = true
          AND b.tipo_local = 'total'
      )
    );

  IF v_count > 0 THEN
    SELECT ep.id, ep.lote, ep.produto_codigo, ep.produto_nome, ep.bloqueio_motivo
      INTO v_blocked
    FROM public."01_estoque_produtos" ep
    WHERE ep.id = ANY (v_ids)
      AND COALESCE(ep.bloqueado, false) = true
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.t_estoque_bloqueios b
          WHERE b.estoque_produtos_id = ep.id
            AND b.tipo_evento = 'BLOQUEIO'
            AND b.ativo = true
        )
        OR EXISTS (
          SELECT 1
          FROM public.t_estoque_bloqueios b
          WHERE b.estoque_produtos_id = ep.id
            AND b.tipo_evento = 'BLOQUEIO'
            AND b.ativo = true
            AND b.tipo_local = 'total'
        )
      )
    LIMIT 1;

    RAISE EXCEPTION
      'Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo. Lote: % (%)',
      COALESCE(v_blocked.lote, '—'),
      COALESCE(v_blocked.produto_nome, v_blocked.produto_codigo, v_blocked.id::text)
      USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object('ok', true, 'checked', cardinality(v_ids));
END;
$$;

GRANT EXECUTE ON FUNCTION public.ep_assert_lotes_disponiveis(bigint[]) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. RPC: assert origens granulares não bloqueadas (vasilhame / tanka+lote)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ep_assert_origens_nao_bloqueadas(
  p_origens jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_tipo text;
  v_vas_id uuid;
  v_tanka_id uuid;
  v_tanka_codigo text;
  v_lote text;
  v_blocked record;
BEGIN
  IF p_origens IS NULL OR jsonb_typeof(p_origens) <> 'array' OR jsonb_array_length(p_origens) = 0 THEN
    RETURN jsonb_build_object('ok', true);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_origens)
  LOOP
    v_tipo := lower(trim(coalesce(v_item ->> 'tipo_origem', '')));

    IF v_tipo = 'vasilhame' THEN
      IF NULLIF(trim(coalesce(v_item ->> 'vasilhame_id', '')), '') IS NOT NULL THEN
        v_vas_id := (trim(v_item ->> 'vasilhame_id'))::uuid;
        SELECT vasilhame_placa, motivo
          INTO v_blocked
        FROM public.t_estoque_bloqueios
        WHERE tipo_evento = 'BLOQUEIO'
          AND ativo = true
          AND tipo_local = 'tanque'
          AND vasilhame_id = v_vas_id
        LIMIT 1;

        IF FOUND THEN
          RAISE EXCEPTION
            'O tanque % está bloqueado e não pode ser utilizado. Motivo: %',
            coalesce(v_blocked.vasilhame_placa, v_vas_id::text),
            coalesce(v_blocked.motivo, '—')
            USING ERRCODE = 'P0001';
        END IF;
      END IF;
    ELSIF v_tipo = 'tanka' THEN
      v_tanka_id := CASE
        WHEN NULLIF(trim(coalesce(v_item ->> 'tanka_id', '')), '') IS NOT NULL
        THEN (trim(v_item ->> 'tanka_id'))::uuid
        ELSE NULL
      END;
      v_tanka_codigo := nullif(trim(coalesce(v_item ->> 'tanka_codigo', '')), '');
      v_lote := nullif(trim(coalesce(v_item ->> 'lote', '')), '');

      IF (v_tanka_id IS NOT NULL OR v_tanka_codigo IS NOT NULL) AND v_lote IS NOT NULL THEN
        SELECT tanka_codigo, lote, motivo
          INTO v_blocked
        FROM public.t_estoque_bloqueios
        WHERE tipo_evento = 'BLOQUEIO'
          AND ativo = true
          AND tipo_local = 'tanka'
          AND (
            (v_tanka_id IS NOT NULL AND tanka_id = v_tanka_id)
            OR (v_tanka_codigo IS NOT NULL AND upper(trim(coalesce(tanka_codigo, ''))) = upper(trim(v_tanka_codigo)))
          )
          AND upper(trim(coalesce(lote, ''))) = upper(trim(v_lote))
        LIMIT 1;

        IF FOUND THEN
          RAISE EXCEPTION
            'O saldo do lote % na tanka % está bloqueado e não pode ser utilizado para envase. Motivo: %',
            coalesce(v_blocked.lote, v_lote),
            coalesce(v_blocked.tanka_codigo, v_tanka_codigo, '—'),
            coalesce(v_blocked.motivo, '—')
            USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.ep_assert_origens_nao_bloqueadas(jsonb) TO anon, authenticated;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
