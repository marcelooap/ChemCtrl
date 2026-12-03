-- =============================================================================
-- 076_estoque_produtos_bloqueio_lote.sql
-- Bloqueio / desbloqueio permanente de lotes de estoque (MP + Armazenagem).
-- Status atual em estoque_produtos; histórico imutável em t_estoque_bloqueios.
-- Admin-only. Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Colunas de status atual em estoque_produtos
-- ---------------------------------------------------------------------------
ALTER TABLE estoque_produtos
  ADD COLUMN IF NOT EXISTS bloqueado boolean NOT NULL DEFAULT false;

ALTER TABLE estoque_produtos
  ADD COLUMN IF NOT EXISTS bloqueio_motivo text;

ALTER TABLE estoque_produtos
  ADD COLUMN IF NOT EXISTS bloqueado_em timestamptz;

ALTER TABLE estoque_produtos
  ADD COLUMN IF NOT EXISTS bloqueado_por_id text;

ALTER TABLE estoque_produtos
  ADD COLUMN IF NOT EXISTS bloqueado_por_nome text;

CREATE INDEX IF NOT EXISTS idx_estoque_produtos_bloqueado
  ON estoque_produtos (id)
  WHERE bloqueado = true;

-- ---------------------------------------------------------------------------
-- 2. Ledger imutável de eventos de bloqueio / desbloqueio
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS t_estoque_bloqueios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estoque_produtos_id bigint NOT NULL REFERENCES estoque_produtos(id) ON DELETE RESTRICT,
  legacy_estoque_id uuid,
  legacy_mp_id_text text,
  origem text NOT NULL CHECK (origem IN ('MATERIA_PRIMA', 'ARMAZENAGEM')),
  modulo_origem text NOT NULL CHECK (modulo_origem IN ('industrializacao', 'transbordo')),
  tipo_evento text NOT NULL CHECK (tipo_evento IN ('BLOQUEIO', 'DESBLOQUEIO')),
  motivo text NOT NULL CHECK (length(btrim(motivo)) > 0),
  produto_codigo text,
  produto_nome text,
  lote text,
  saldo_final numeric,
  usuario_id text,
  usuario_nome text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t_estoque_bloqueios_ep_id
  ON t_estoque_bloqueios (estoque_produtos_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_t_estoque_bloqueios_lote
  ON t_estoque_bloqueios (lote, created_at DESC)
  WHERE lote IS NOT NULL;

ALTER TABLE t_estoque_bloqueios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chemflow_anon_all_t_estoque_bloqueios
  ON t_estoque_bloqueios;
CREATE POLICY chemflow_anon_all_t_estoque_bloqueios
  ON t_estoque_bloqueios
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 3. Gate admin-only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION _require_admin_bloqueio_lote()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session jsonb;
  v_nivel text;
  v_perfil_slug text;
  v_perfil_id text;
BEGIN
  v_session := get_current_session();
  IF v_session IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida' USING ERRCODE = '42501';
  END IF;

  v_nivel := lower(trim(coalesce(v_session ->> 'nivel_acesso', '')));
  v_perfil_slug := lower(trim(coalesce(
    v_session #>> '{perfil,slug}',
    v_session ->> 'perfil_slug',
    ''
  )));
  v_perfil_id := trim(coalesce(
    v_session #>> '{perfil,id}',
    v_session ->> 'perfil_id',
    ''
  ));

  IF v_nivel = 'administrador'
     OR v_perfil_slug = 'administrador'
     OR v_perfil_id = 'perfil_administrador' THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'Sem permissão para bloquear/desbloquear lotes (Administrador apenas)'
    USING ERRCODE = '42501';
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. RPC: bloquear / desbloquear lote
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ep_bloquear_lote(
  p_estoque_produtos_id bigint,
  p_bloquear boolean,
  p_motivo text,
  p_modulo_origem text DEFAULT 'industrializacao'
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
  v_ep estoque_produtos%ROWTYPE;
  v_modulo text;
  v_evento_id uuid;
  v_tipo_evento text;
BEGIN
  PERFORM _require_admin_bloqueio_lote();

  IF p_estoque_produtos_id IS NULL THEN
    RAISE EXCEPTION 'estoque_produtos_id obrigatório' USING ERRCODE = '22023';
  END IF;

  IF p_bloquear IS NULL THEN
    RAISE EXCEPTION 'p_bloquear obrigatório' USING ERRCODE = '22023';
  END IF;

  IF p_motivo IS NULL OR length(btrim(p_motivo)) = 0 THEN
    RAISE EXCEPTION 'Motivo/justificativa obrigatório' USING ERRCODE = '22023';
  END IF;

  v_modulo := lower(trim(coalesce(p_modulo_origem, '')));
  IF v_modulo NOT IN ('industrializacao', 'transbordo') THEN
    RAISE EXCEPTION 'modulo_origem inválido' USING ERRCODE = '22023';
  END IF;

  v_session := get_current_session();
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

  PERFORM pg_advisory_xact_lock(76076, (p_estoque_produtos_id % 2147483647)::integer);

  SELECT *
    INTO v_ep
  FROM estoque_produtos
  WHERE id = p_estoque_produtos_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de estoque não encontrado: %', p_estoque_produtos_id
      USING ERRCODE = 'P0002';
  END IF;

  IF p_bloquear AND COALESCE(v_ep.bloqueado, false) THEN
    RAISE EXCEPTION 'Lote já está bloqueado'
      USING ERRCODE = 'P0001';
  END IF;

  IF (NOT p_bloquear) AND NOT COALESCE(v_ep.bloqueado, false) THEN
    RAISE EXCEPTION 'Lote já está disponível (não bloqueado)'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_bloquear THEN
    v_tipo_evento := 'BLOQUEIO';
    UPDATE estoque_produtos
    SET
      bloqueado = true,
      bloqueio_motivo = btrim(p_motivo),
      bloqueado_em = now(),
      bloqueado_por_id = v_user_id,
      bloqueado_por_nome = v_user_nome,
      updated_at = now()
    WHERE id = v_ep.id;
  ELSE
    v_tipo_evento := 'DESBLOQUEIO';
    UPDATE estoque_produtos
    SET
      bloqueado = false,
      bloqueio_motivo = NULL,
      bloqueado_em = NULL,
      bloqueado_por_id = NULL,
      bloqueado_por_nome = NULL,
      updated_at = now()
    WHERE id = v_ep.id;
  END IF;

  INSERT INTO t_estoque_bloqueios (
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
    usuario_nome
  ) VALUES (
    v_ep.id,
    v_ep.legacy_estoque_id,
    v_ep.legacy_mp_id_text,
    v_ep.origem,
    v_modulo,
    v_tipo_evento,
    btrim(p_motivo),
    v_ep.produto_codigo,
    v_ep.produto_nome,
    v_ep.lote,
    COALESCE(v_ep.saldo_final, 0),
    v_user_id,
    v_user_nome
  )
  RETURNING id INTO v_evento_id;

  RETURN jsonb_build_object(
    'ok', true,
    'evento_id', v_evento_id,
    'estoque_produtos_id', v_ep.id,
    'legacy_estoque_id', v_ep.legacy_estoque_id,
    'legacy_mp_id_text', v_ep.legacy_mp_id_text,
    'origem', v_ep.origem,
    'bloqueado', p_bloquear,
    'tipo_evento', v_tipo_evento,
    'motivo', btrim(p_motivo),
    'usuario_id', v_user_id,
    'usuario_nome', v_user_nome,
    'produto_codigo', v_ep.produto_codigo,
    'produto_nome', v_ep.produto_nome,
    'lote', v_ep.lote,
    'saldo_final', COALESCE(v_ep.saldo_final, 0),
    'bloqueado_em', CASE WHEN p_bloquear THEN now() ELSE NULL END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION ep_bloquear_lote(bigint, boolean, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. RPC: listar histórico de bloqueios
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ep_listar_bloqueios_lote(
  p_estoque_produtos_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_estoque_produtos_id IS NULL THEN
    RAISE EXCEPTION 'estoque_produtos_id obrigatório' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_result
  FROM (
    SELECT
      id,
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
      created_at
    FROM t_estoque_bloqueios
    WHERE estoque_produtos_id = p_estoque_produtos_id
    ORDER BY created_at DESC
  ) t;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION ep_listar_bloqueios_lote(bigint) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. RPC: assert lotes disponíveis (Transbordo pré-persistência)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ep_assert_lotes_disponiveis(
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

  -- Deduplica e remove nulos
  SELECT ARRAY_AGG(DISTINCT x)
    INTO v_ids
  FROM unnest(p_estoque_produtos_ids) AS x
  WHERE x IS NOT NULL;

  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'checked', 0);
  END IF;

  SELECT COUNT(*)::int INTO v_count
  FROM estoque_produtos
  WHERE id = ANY (v_ids)
    AND COALESCE(bloqueado, false) = true;

  IF v_count > 0 THEN
    SELECT id, lote, produto_codigo, produto_nome, bloqueio_motivo
      INTO v_blocked
    FROM estoque_produtos
    WHERE id = ANY (v_ids)
      AND COALESCE(bloqueado, false) = true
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

GRANT EXECUTE ON FUNCTION ep_assert_lotes_disponiveis(bigint[]) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Guard de consumo MP: impede débito de lote bloqueado
--    (restaurações com delta > 0 continuam permitidas)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION adjust_raw_material_stock(
  p_stock_id text,
  p_delta numeric,
  p_require_sufficient boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id bigint;
  v_entry text;
  v_before numeric;
  v_after numeric;
  v_bloqueado boolean;
  v_lote text;
  v_motivo text;
BEGIN
  IF p_stock_id IS NULL OR btrim(p_stock_id) = '' THEN
    RAISE EXCEPTION 'stock_id obrigatório' USING ERRCODE = '22023';
  END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'delta inválido' USING ERRCODE = '22023';
  END IF;

  SELECT id, id_entrada, COALESCE(saldo_final, 0), COALESCE(bloqueado, false), lote, bloqueio_motivo
    INTO v_id, v_entry, v_before, v_bloqueado, v_lote, v_motivo
  FROM estoque_produtos
  WHERE origem = 'MATERIA_PRIMA'
    AND legacy_mp_id_text = p_stock_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Estoque MP não encontrado: %', p_stock_id USING ERRCODE = 'P0002';
  END IF;

  IF p_delta < 0 AND v_bloqueado THEN
    RAISE EXCEPTION
      'Este lote está bloqueado e não pode ser utilizado em uma nova produção. Lote: % %',
      COALESCE(NULLIF(btrim(v_lote), ''), p_stock_id),
      CASE WHEN v_motivo IS NOT NULL AND length(btrim(v_motivo)) > 0
           THEN 'Motivo: ' || btrim(v_motivo)
           ELSE ''
      END
      USING ERRCODE = 'P0001';
  END IF;

  v_after := round((v_before + p_delta)::numeric, 3);
  IF p_require_sufficient AND p_delta < 0 AND v_after < 0 THEN
    RAISE EXCEPTION 'Estoque insuficiente (disponível %, solicitado %)', v_before, abs(p_delta)
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_require_sufficient AND v_after < 0 THEN
    v_after := 0;
  END IF;

  UPDATE estoque_produtos
  SET saldo_final = v_after
  WHERE id = v_id;

  RETURN jsonb_build_object(
    'id', p_stock_id,
    'entry_id', v_entry,
    'balance_before', v_before,
    'balance_after', v_after,
    'delta', p_delta
  );
END;
$$;

GRANT EXECUTE ON FUNCTION adjust_raw_material_stock(text, numeric, boolean) TO anon, authenticated;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
