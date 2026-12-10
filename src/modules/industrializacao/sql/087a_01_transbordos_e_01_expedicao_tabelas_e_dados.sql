-- =============================================================================
-- 087a_01_transbordos_e_01_expedicao_tabelas_e_dados.sql
-- PARTE 1 de 3 — Tabelas, migração dos 668 registros, índices, sequências,
-- triggers e RLS (executa em ~1s, SEM lock em tabelas legadas ativas nem em
-- supabase_realtime).
--
-- Ordem de execução no SQL Editor do Supabase:
--   1) 087a_01_transbordos_e_01_expedicao_tabelas_e_dados.sql
--   2) 087b_01_transbordos_fks_e_realtime.sql
--   3) 087c_01_transbordos_rpcs.sql
--   4) 087_01_transbordos_e_01_expedicao_validacao.sql (auditoria somente leitura)
--
-- Estratégia 100% NÃO-DESTRUTIVA (não altera nem exclui ind_transbordo_ind / t_transbordos).
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 0. Guardas de segurança pré-migração
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_invalid_ind_uuid integer;
  v_invalid_tb_uuid  integer;
  v_collisions       integer;
BEGIN
  IF to_regclass('public.t_transbordos') IS NULL THEN
    RAISE EXCEPTION '087a: tabela public.t_transbordos não encontrada.';
  END IF;

  IF to_regclass('public.ind_transbordo_ind') IS NULL THEN
    RAISE EXCEPTION '087a: tabela public.ind_transbordo_ind não encontrada.';
  END IF;

  IF to_regclass('public."01_transbordos"') IS NOT NULL THEN
    RAISE EXCEPTION '087a: tabela public."01_transbordos" já existe — migração 087a já foi aplicada.';
  END IF;

  IF to_regclass('public."01_expedicao"') IS NOT NULL THEN
    RAISE EXCEPTION '087a: tabela public."01_expedicao" já existe — migração 087a já foi aplicada.';
  END IF;

  SELECT COUNT(*) INTO v_invalid_ind_uuid
    FROM public.ind_transbordo_ind
   WHERE id IS NULL
      OR id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF v_invalid_ind_uuid > 0 THEN
    RAISE EXCEPTION '087a: encontrados % registros em ind_transbordo_ind com id fora do formato UUID.', v_invalid_ind_uuid;
  END IF;

  SELECT COUNT(*) INTO v_invalid_tb_uuid
    FROM public.t_transbordos
   WHERE id IS NULL
      OR id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF v_invalid_tb_uuid > 0 THEN
    RAISE EXCEPTION '087a: encontrados % registros em t_transbordos com id fora do formato UUID.', v_invalid_tb_uuid;
  END IF;

  SELECT COUNT(*) INTO v_collisions
    FROM public.t_transbordos tb
    JOIN public.ind_transbordo_ind ind
      ON ind.id::text = tb.id::text;

  IF v_collisions > 0 THEN
    RAISE EXCEPTION '087a: encontradas % colisões de UUID entre t_transbordos e ind_transbordo_ind.', v_collisions;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Criar tabela central public."01_transbordos" (25 colunas)
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_transbordos" (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_transbordo    text NOT NULL,
  origem_modulo        text NOT NULL
    CONSTRAINT chk_01_transbordos_origem_modulo
    CHECK (origem_modulo IN ('INDUSTRIALIZACAO', 'TRANSBORDO')),
  data                 date NOT NULL DEFAULT current_date,

  cliente_id           uuid REFERENCES public."01_clientes"(id) ON DELETE SET NULL,
  cliente_nome         text,
  produto_id           uuid REFERENCES public."01_cadastro_produtos"(id) ON DELETE SET NULL,
  produto_nome         text,
  produto_codigo       text,
  densidade            numeric,

  volume_total         numeric NOT NULL DEFAULT 0,
  massa_total          numeric NOT NULL DEFAULT 0,
  operadores           jsonb NOT NULL DEFAULT '[]'::jsonb,
  operador_usuario_id  text,
  observacoes          text,

  origens              jsonb NOT NULL DEFAULT '[]'::jsonb,
  destinos             jsonb NOT NULL DEFAULT '[]'::jsonb,

  validacao            text NOT NULL DEFAULT 'VALIDADO'
    CONSTRAINT chk_01_transbordos_validacao
    CHECK (validacao IN ('PENDENTE', 'VALIDADO')),
  validado_por_id      text,
  validado_por_nome    text,
  validado_em          timestamptz,

  created_by_id        text,
  criado_por_nome      text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public."01_transbordos" IS
  'Tabela central unificada de transbordos dos módulos Industrialização e Transbordo.';
COMMENT ON COLUMN public."01_transbordos".codigo_transbordo IS
  'Código único do transbordo: preserva históricos TBxx e Txxx; novos registros usam sequência global T###.';
COMMENT ON COLUMN public."01_transbordos".origem_modulo IS
  'Módulo de origem do transbordo: INDUSTRIALIZACAO ou TRANSBORDO.';

-- ---------------------------------------------------------------------------
-- 2. Criar tabela dedicada public."01_expedicao" (36 colunas)
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_expedicao" (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_expedicao      text NOT NULL,
  transbordo_id         uuid REFERENCES public."01_transbordos"(id) ON DELETE SET NULL,
  origem_modulo         text NOT NULL DEFAULT 'INDUSTRIALIZACAO'
    CONSTRAINT chk_01_expedicao_origem_modulo
    CHECK (origem_modulo IN ('INDUSTRIALIZACAO', 'TRANSBORDO')),
  data                  date NOT NULL DEFAULT current_date,

  cliente_id            uuid REFERENCES public."01_clientes"(id) ON DELETE SET NULL,
  cliente_nome          text,
  produto_id            uuid REFERENCES public."01_cadastro_produtos"(id) ON DELETE SET NULL,
  produto_nome          text,
  produto_codigo        text,
  densidade             numeric,
  lote                  text,

  placa                 text,
  barril                text,
  motorista             text,
  tipo_embalagem        text,
  quantidade_embalagens numeric,
  volume_por_embalagem  numeric,
  fracionado            boolean NOT NULL DEFAULT false,
  volume_total          numeric NOT NULL DEFAULT 0,
  massa_total           numeric NOT NULL DEFAULT 0,
  tara                  numeric,
  peso_liquido          numeric,
  peso_bruto            numeric,

  lacres                text,
  eslinga               text,
  gps                   text,
  menor_teste           date,
  operadores            jsonb NOT NULL DEFAULT '[]'::jsonb,
  observacoes           text,

  origens               jsonb NOT NULL DEFAULT '[]'::jsonb,
  destinos              jsonb NOT NULL DEFAULT '[]'::jsonb,

  validacao             text NOT NULL DEFAULT 'VALIDADO'
    CONSTRAINT chk_01_expedicao_validacao
    CHECK (validacao IN ('PENDENTE', 'VALIDADO')),
  validado_por_id       text,
  validado_por_nome     text,
  validado_em           timestamptz,

  created_by_id         text,
  criado_por_nome       text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public."01_expedicao" IS
  'Tabela dedicada exclusivamente aos registros operacionais de expedição, separada de 01_transbordos.';
COMMENT ON COLUMN public."01_expedicao".codigo_expedicao IS
  'Identificador operacional único da expedição: preserva códigos históricos TBxx; novos registros usam sequência EXP###.';
COMMENT ON COLUMN public."01_expedicao".transbordo_id IS
  'FK opcional para public."01_transbordos"(id) quando a expedição derivar de um transbordo (NULL para expedições independentes).';

-- ---------------------------------------------------------------------------
-- 3. Helpers temporários de conversão segura durante a migração
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.safe_jsonb_array(p_val text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_parsed jsonb;
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN '[]'::jsonb;
  END IF;
  v_parsed := p_val::jsonb;
  -- ind_transbordo_ind guarda JSON duplamente codificado (jsonb string contendo o array)
  FOR i IN 1..2 LOOP
    EXIT WHEN jsonb_typeof(v_parsed) <> 'string';
    v_parsed := (v_parsed #>> '{}')::jsonb;
  END LOOP;
  IF jsonb_typeof(v_parsed) = 'array' THEN
    RETURN v_parsed;
  END IF;
  RETURN '[]'::jsonb;
EXCEPTION WHEN OTHERS THEN
  RETURN '[]'::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_numeric(p_val text)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text;
BEGIN
  IF p_val IS NULL THEN
    RETURN NULL;
  END IF;
  v_clean := replace(btrim(p_val), ',', '.');
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;
  RETURN v_clean::numeric;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_date(p_val text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN left(btrim(p_val), 10)::date;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_uuid(p_val text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  IF btrim(p_val) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN btrim(p_val)::uuid;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_timestamptz(p_val text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN btrim(p_val)::timestamptz;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Migração A — t_transbordos -> public."01_transbordos" (origem_modulo = 'TRANSBORDO')
-- ---------------------------------------------------------------------------
INSERT INTO public."01_transbordos" (
  id, codigo_transbordo, origem_modulo, data,
  cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo, densidade,
  volume_total, massa_total, operadores, operador_usuario_id, observacoes,
  origens, destinos, validacao, validado_por_id, validado_por_nome, validado_em,
  created_by_id, criado_por_nome, created_at, updated_at
)
SELECT
  t.id::text::uuid,
  btrim(t.codigo_transbordo::text),
  'TRANSBORDO',
  COALESCE(
    pg_temp.safe_date(t.data::text),
    pg_temp.safe_timestamptz(t.created_at::text)::date,
    current_date
  ),
  COALESCE(
    (
      SELECT c.id
        FROM public."01_clientes" c
       WHERE c.id::text = pg_temp.safe_uuid(t.cliente_id::text)::text
    ),
    (
      SELECT CASE WHEN COUNT(*) = 1 THEN MIN(c.id::text)::uuid ELSE NULL END
        FROM public."01_clientes" c
       WHERE lower(btrim(c.nome::text)) = lower(btrim(COALESCE(t.cliente_nome::text, '')))
    )
  ) AS cliente_id,
  NULLIF(btrim(t.cliente_nome::text), ''),
  (
    SELECT p.id
      FROM public."01_cadastro_produtos" p
     WHERE p.id::text = pg_temp.safe_uuid(t.produto_id::text)::text
  ),
  NULLIF(btrim(t.produto_nome::text), ''),
  NULLIF(btrim(t.produto_codigo::text), ''),
  pg_temp.safe_numeric(t.densidade::text),
  COALESCE(pg_temp.safe_numeric(t.volume_total::text), 0),
  COALESCE(pg_temp.safe_numeric(t.massa_total::text), 0),
  pg_temp.safe_jsonb_array(t.operadores::text),
  NULLIF(btrim(t.operador_usuario_id::text), ''),
  NULLIF(t.observacoes::text, ''),
  pg_temp.safe_jsonb_array(t.origens::text),
  pg_temp.safe_jsonb_array(t.destinos::text),
  'VALIDADO',
  NULL, NULL, NULL,
  NULLIF(btrim(t.operador_usuario_id::text), ''),
  NULL,
  COALESCE(pg_temp.safe_timestamptz(t.created_at::text), now()),
  COALESCE(
    pg_temp.safe_timestamptz(t.updated_at::text),
    pg_temp.safe_timestamptz(t.created_at::text),
    now()
  )
FROM public.t_transbordos t;

-- ---------------------------------------------------------------------------
-- 5. Migração B — ind_transbordo_ind (separação rigorosa Transbordo vs Expedição)
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _tmp_ind_parsed ON COMMIT DROP AS
WITH base AS (
  SELECT
    ind.id::text::uuid AS id,
    btrim(COALESCE(ind.transfer_number::text, '')) AS raw_code,
    COALESCE(
      pg_temp.safe_date(ind.date::text),
      pg_temp.safe_timestamptz(ind.created_date::text)::date,
      current_date
    ) AS op_date,
    NULLIF(btrim(ind.client::text), '') AS client_name,
    NULLIF(btrim(ind.product::text), '') AS product_name,
    NULLIF(btrim(ind.operator::text), '') AS operator_name,
    NULLIF(ind.observations::text, '') AS observations,
    pg_temp.safe_jsonb_array(ind.origins::text) AS origins_json,
    pg_temp.safe_jsonb_array(ind.destinations::text) AS destinations_json,
    ind.destination_type::text AS destination_type,
    pg_temp.safe_numeric(ind.volume::text) AS top_volume,
    pg_temp.safe_numeric(ind.mass::text) AS top_mass,
    ind.driver::text AS top_driver,
    ind.packaging_type::text AS top_packaging_type,
    ind.seals::text AS top_seals,
    ind.sling::text AS top_sling,
    ind.gps::text AS top_gps,
    pg_temp.safe_date(ind.min_test_date::text) AS top_min_test_date,
    CASE
      WHEN upper(btrim(COALESCE(ind.validacao::text, 'VALIDADO'))) = 'PENDENTE' THEN 'PENDENTE'
      ELSE 'VALIDADO'
    END AS validacao,
    NULLIF(btrim(ind.validado_por_id::text), '') AS validado_por_id,
    NULLIF(btrim(ind.validado_por_nome::text), '') AS validado_por_nome,
    pg_temp.safe_timestamptz(ind.validado_em::text) AS validado_em,
    NULLIF(btrim(ind.created_by_id::text), '') AS created_by_id,
    NULLIF(btrim(ind.criado_por_nome::text), '') AS criado_por_nome,
    COALESCE(pg_temp.safe_timestamptz(ind.created_date::text), now()) AS created_at,
    COALESCE(
      pg_temp.safe_timestamptz(ind.updated_date::text),
      pg_temp.safe_timestamptz(ind.created_date::text),
      now()
    ) AS updated_at
  FROM public.ind_transbordo_ind ind
),
classified AS (
  SELECT
    b.*,
    COALESCE((
      SELECT jsonb_agg(d.elem ORDER BY d.ord)
        FROM jsonb_array_elements(b.destinations_json) WITH ORDINALITY AS d(elem, ord)
       WHERE lower(COALESCE(d.elem->>'type', b.destination_type, 'Transbordo')) NOT LIKE 'expedi%'
    ), '[]'::jsonb) AS dests_transbordo,
    COALESCE((
      SELECT jsonb_agg(d.elem ORDER BY d.ord)
        FROM jsonb_array_elements(b.destinations_json) WITH ORDINALITY AS d(elem, ord)
       WHERE lower(COALESCE(d.elem->>'type', b.destination_type, '')) LIKE 'expedi%'
    ), '[]'::jsonb) AS dests_expedicao,
    (
      SELECT CASE WHEN COUNT(*) = 1 THEN MIN(c.id::text)::uuid ELSE NULL END
        FROM public."01_clientes" c
       WHERE lower(btrim(c.nome::text)) = lower(COALESCE(b.client_name, ''))
    ) AS resolved_cliente_id,
    (
      SELECT CASE
               WHEN COUNT(*) = 1 THEN MIN(p.id::text)::uuid
               WHEN COUNT(*) FILTER (WHERE lower(btrim(COALESCE(p.cliente_nome::text, ''))) = lower(COALESCE(b.client_name, ''))) = 1
                 THEN MIN(p.id::text) FILTER (WHERE lower(btrim(COALESCE(p.cliente_nome::text, ''))) = lower(COALESCE(b.client_name, '')))::uuid
               ELSE NULL
             END
        FROM public."01_cadastro_produtos" p
       WHERE lower(btrim(p.produto::text)) = lower(COALESCE(b.product_name, ''))
    ) AS resolved_produto_id
  FROM base b
)
SELECT
  c.*,
  p.codigo::text AS resolved_produto_codigo,
  pg_temp.safe_numeric(p.densidade::text) AS resolved_densidade,
  (jsonb_array_length(c.dests_transbordo) > 0
    OR (jsonb_array_length(c.destinations_json) = 0 AND lower(COALESCE(c.destination_type, '')) NOT LIKE 'expedi%')
  ) AS has_transbordo,
  (jsonb_array_length(c.dests_expedicao) > 0
    OR (jsonb_array_length(c.destinations_json) = 0 AND lower(COALESCE(c.destination_type, '')) LIKE 'expedi%')
  ) AS has_expedicao
FROM classified c
LEFT JOIN public."01_cadastro_produtos" p ON p.id::text = c.resolved_produto_id::text;

-- 5.1 Inserir Transbordos da Industrialização em public."01_transbordos" (CTE de passada única)
WITH ind_tb_flagged AS (
  SELECT
    t.*,
    EXISTS (
      SELECT 1
        FROM public."01_vasilhames" v
       WHERE v.origem::text = 'INDUSTRIALIZACAO'
         AND v.numero_op::text = t.raw_code
         AND lower(btrim(COALESCE(v.produto_nome::text, ''))) = lower(COALESCE(t.product_name, ''))
         AND abs(extract(epoch FROM (pg_temp.safe_timestamptz(v.created_at::text) - t.created_at))) < 300
    ) AS linked_to_vasilhame
  FROM _tmp_ind_parsed t
  WHERE t.has_transbordo
),
ind_tb_ranked AS (
  SELECT
    f.*,
    row_number() OVER (
      PARTITION BY f.raw_code
      ORDER BY f.linked_to_vasilhame DESC, f.created_at ASC, f.id ASC
    ) AS dup_rank
  FROM ind_tb_flagged f
)
INSERT INTO public."01_transbordos" (
  id, codigo_transbordo, origem_modulo, data,
  cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo, densidade,
  volume_total, massa_total, operadores, operador_usuario_id, observacoes,
  origens, destinos, validacao, validado_por_id, validado_por_nome, validado_em,
  created_by_id, criado_por_nome, created_at, updated_at
)
SELECT
  r.id,
  CASE
    WHEN r.raw_code = '' THEN 'TB-SEM-COD-' || left(r.id::text, 8)
    WHEN r.dup_rank = 1 THEN r.raw_code
    ELSE r.raw_code || '-' || r.dup_rank::text
  END AS codigo_transbordo,
  'INDUSTRIALIZACAO',
  r.op_date,
  r.resolved_cliente_id,
  r.client_name,
  r.resolved_produto_id,
  r.product_name,
  r.resolved_produto_codigo,
  r.resolved_densidade,
  COALESCE(
    (SELECT SUM(COALESCE(pg_temp.safe_numeric(d.elem->>'volume'), 0))
       FROM jsonb_array_elements(r.dests_transbordo) d(elem)),
    r.top_volume, 0
  ) AS volume_total,
  COALESCE(
    (SELECT SUM(COALESCE(pg_temp.safe_numeric(d.elem->>'mass'), pg_temp.safe_numeric(d.elem->>'net_weight'), 0))
       FROM jsonb_array_elements(r.dests_transbordo) d(elem)),
    r.top_mass, 0
  ) AS massa_total,
  CASE WHEN r.operator_name IS NOT NULL THEN jsonb_build_array(r.operator_name) ELSE '[]'::jsonb END,
  NULL,
  r.observations,
  r.origins_json,
  r.dests_transbordo,
  r.validacao,
  r.validado_por_id,
  r.validado_por_nome,
  r.validado_em,
  r.created_by_id,
  COALESCE(r.criado_por_nome, r.operator_name),
  r.created_at,
  r.updated_at
FROM ind_tb_ranked r;

-- 5.2 Inserir Expedições em public."01_expedicao"
WITH ind_exp_expanded AS (
  SELECT
    t.*,
    d.elem AS dest_elem,
    d.ord::int AS dest_ord,
    jsonb_array_length(t.dests_expedicao) AS exp_dest_count
  FROM _tmp_ind_parsed t
  LEFT JOIN LATERAL jsonb_array_elements(t.dests_expedicao) WITH ORDINALITY AS d(elem, ord) ON true
  WHERE t.has_expedicao
),
ind_exp_ranked AS (
  SELECT
    e.*,
    CASE
      WHEN e.raw_code = '' THEN 'EXP-LEG-' || left(e.id::text, 8)
      WHEN e.exp_dest_count > 1 THEN e.raw_code || '-E' || e.dest_ord::text
      ELSE e.raw_code
    END AS base_exp_code
  FROM ind_exp_expanded e
),
ind_exp_final AS (
  SELECT
    r.*,
    row_number() OVER (
      PARTITION BY r.base_exp_code
      ORDER BY r.created_at ASC, r.id ASC, r.dest_ord ASC
    ) AS code_dup_rank
  FROM ind_exp_ranked r
)
INSERT INTO public."01_expedicao" (
  id, codigo_expedicao, transbordo_id, origem_modulo, data,
  cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo, densidade, lote,
  placa, barril, motorista, tipo_embalagem, quantidade_embalagens, volume_por_embalagem,
  fracionado, volume_total, massa_total, tara, peso_liquido, peso_bruto,
  lacres, eslinga, gps, menor_teste, operadores, observacoes, origens, destinos,
  validacao, validado_por_id, validado_por_nome, validado_em,
  created_by_id, criado_por_nome, created_at, updated_at
)
SELECT
  CASE WHEN NOT f.has_transbordo AND f.dest_ord = 1 THEN f.id ELSE gen_random_uuid() END AS id,
  CASE WHEN f.code_dup_rank = 1 THEN f.base_exp_code ELSE f.base_exp_code || '-' || f.code_dup_rank::text END AS codigo_expedicao,
  CASE WHEN f.has_transbordo THEN f.id ELSE NULL END AS transbordo_id,
  'INDUSTRIALIZACAO',
  f.op_date,
  f.resolved_cliente_id,
  f.client_name,
  f.resolved_produto_id,
  f.product_name,
  f.resolved_produto_codigo,
  f.resolved_densidade,
  (
    SELECT NULLIF(btrim(regexp_replace(COALESCE(o.elem->>'lot', o.elem->>'lote', ''), '[\r\n]+', '', 'g')), '')
      FROM jsonb_array_elements(f.origins_json) o(elem)
     ORDER BY COALESCE(pg_temp.safe_numeric(o.elem->>'volume_used'), 0) DESC
     LIMIT 1
  ) AS lote,
  NULLIF(btrim(COALESCE(f.dest_elem->>'placa', f.dest_elem->>'plate', '')), '') AS placa,
  NULLIF(btrim(COALESCE(f.dest_elem->>'barril', '')), '') AS barril,
  NULLIF(btrim(COALESCE(f.dest_elem->>'driver', f.top_driver, '')), '') AS motorista,
  NULLIF(btrim(COALESCE(f.dest_elem->>'packaging_type', f.top_packaging_type, '')), '') AS tipo_embalagem,
  pg_temp.safe_numeric(f.dest_elem->>'quantidade_embalagens'),
  pg_temp.safe_numeric(f.dest_elem->>'volume_por_embalagem'),
  COALESCE(lower(f.dest_elem->>'fracionado') IN ('true', 't', '1', 'sim'), false),
  COALESCE(pg_temp.safe_numeric(f.dest_elem->>'volume'), f.top_volume, 0) AS volume_total,
  COALESCE(
    pg_temp.safe_numeric(f.dest_elem->>'mass'),
    pg_temp.safe_numeric(f.dest_elem->>'net_weight'),
    f.top_mass, 0
  ) AS massa_total,
  pg_temp.safe_numeric(f.dest_elem->>'tare'),
  COALESCE(pg_temp.safe_numeric(f.dest_elem->>'net_weight'), pg_temp.safe_numeric(f.dest_elem->>'mass')),
  pg_temp.safe_numeric(f.dest_elem->>'gross_weight'),
  NULLIF(btrim(COALESCE(f.dest_elem->>'seals', f.top_seals, '')), '') AS lacres,
  NULLIF(btrim(COALESCE(f.dest_elem->>'sling', f.top_sling, '')), '') AS eslinga,
  NULLIF(btrim(COALESCE(f.dest_elem->>'gps', f.top_gps, '')), '') AS gps,
  COALESCE(pg_temp.safe_date(f.dest_elem->>'min_test_date'), f.top_min_test_date) AS menor_teste,
  CASE WHEN f.operator_name IS NOT NULL THEN jsonb_build_array(f.operator_name) ELSE '[]'::jsonb END,
  f.observations,
  f.origins_json,
  CASE WHEN f.dest_elem IS NOT NULL THEN jsonb_build_array(f.dest_elem) ELSE '[]'::jsonb END,
  f.validacao,
  f.validado_por_id,
  f.validado_por_nome,
  f.validado_em,
  f.created_by_id,
  COALESCE(f.criado_por_nome, f.operator_name),
  f.created_at,
  f.updated_at
FROM ind_exp_final f;

-- ---------------------------------------------------------------------------
-- 6. Validação transacional de paridade (aborta em caso de divergência)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_src_tb         integer;
  v_src_ind_tb     integer;
  v_src_ind_exp    integer;
  v_dst_tb         integer;
  v_dst_exp        integer;
BEGIN
  SELECT COUNT(*) INTO v_src_tb FROM public.t_transbordos;
  SELECT COUNT(*) INTO v_src_ind_tb FROM _tmp_ind_parsed WHERE has_transbordo;
  SELECT COUNT(*) INTO v_src_ind_exp
    FROM _tmp_ind_parsed t
    LEFT JOIN LATERAL jsonb_array_elements(t.dests_expedicao) d(elem) ON true
   WHERE t.has_expedicao;

  SELECT COUNT(*) INTO v_dst_tb  FROM public."01_transbordos";
  SELECT COUNT(*) INTO v_dst_exp FROM public."01_expedicao";

  IF v_dst_tb <> (v_src_tb + v_src_ind_tb) THEN
    RAISE EXCEPTION '087a: divergência em 01_transbordos: esperado %, migrado %.', (v_src_tb + v_src_ind_tb), v_dst_tb;
  END IF;

  IF v_dst_exp <> v_src_ind_exp THEN
    RAISE EXCEPTION '087a: divergência em 01_expedicao: esperado %, migrado %.', v_src_ind_exp, v_dst_exp;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Índices otimizados e unicidade
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX uq_01_transbordos_codigo            ON public."01_transbordos" (codigo_transbordo);
CREATE INDEX idx_01_transbordos_origem_data             ON public."01_transbordos" (origem_modulo, data DESC);
CREATE INDEX idx_01_transbordos_data                    ON public."01_transbordos" (data DESC);
CREATE INDEX idx_01_transbordos_created_at              ON public."01_transbordos" (created_at DESC);
CREATE INDEX idx_01_transbordos_cliente_id              ON public."01_transbordos" (cliente_id) WHERE cliente_id IS NOT NULL;
CREATE INDEX idx_01_transbordos_produto_id              ON public."01_transbordos" (produto_id) WHERE produto_id IS NOT NULL;
CREATE INDEX idx_01_transbordos_operador_usuario_id     ON public."01_transbordos" (operador_usuario_id) WHERE operador_usuario_id IS NOT NULL;
CREATE INDEX idx_01_transbordos_validacao_pendente      ON public."01_transbordos" (origem_modulo, created_at DESC) WHERE validacao = 'PENDENTE';

CREATE UNIQUE INDEX uq_01_expedicao_codigo              ON public."01_expedicao" (codigo_expedicao);
CREATE INDEX idx_01_expedicao_transbordo_id             ON public."01_expedicao" (transbordo_id) WHERE transbordo_id IS NOT NULL;
CREATE INDEX idx_01_expedicao_origem_data               ON public."01_expedicao" (origem_modulo, data DESC);
CREATE INDEX idx_01_expedicao_data                      ON public."01_expedicao" (data DESC);
CREATE INDEX idx_01_expedicao_created_at                ON public."01_expedicao" (created_at DESC);
CREATE INDEX idx_01_expedicao_cliente_id                ON public."01_expedicao" (cliente_id) WHERE cliente_id IS NOT NULL;
CREATE INDEX idx_01_expedicao_produto_id                ON public."01_expedicao" (produto_id) WHERE produto_id IS NOT NULL;
CREATE INDEX idx_01_expedicao_placa                     ON public."01_expedicao" (placa) WHERE placa IS NOT NULL;
CREATE INDEX idx_01_expedicao_validacao_pendente        ON public."01_expedicao" (origem_modulo, created_at DESC) WHERE validacao = 'PENDENTE';

-- ---------------------------------------------------------------------------
-- 8. Sequências atômicas globais, funções de código e triggers
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_01_transbordos_codigo;

DO $$
DECLARE
  v_max_t integer := 0;
BEGIN
  SELECT COALESCE(MAX(
    CASE
      WHEN codigo_transbordo ~* '^T[0-9]+$'
        THEN (regexp_match(upper(codigo_transbordo), '^T([0-9]+)$'))[1]::integer
      ELSE 0
    END
  ), 0)
    INTO v_max_t
    FROM public."01_transbordos";

  IF v_max_t <= 0 THEN
    PERFORM setval('public.seq_01_transbordos_codigo', 1, false);
  ELSE
    PERFORM setval('public.seq_01_transbordos_codigo', v_max_t, true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.allocate_transbordo_codigo()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_num  bigint;
  v_code text;
BEGIN
  LOOP
    v_num := nextval('public.seq_01_transbordos_codigo');
    v_code := 'T' || lpad(v_num::text, 3, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public."01_transbordos" WHERE codigo_transbordo = v_code
    );
  END LOOP;
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.allocate_tb_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.allocate_transbordo_codigo();
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_01_transbordos_assign_codigo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.codigo_transbordo IS NULL OR btrim(NEW.codigo_transbordo) = '' THEN
    NEW.codigo_transbordo := public.allocate_transbordo_codigo();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_transbordos_assign_codigo ON public."01_transbordos";
CREATE TRIGGER trg_01_transbordos_assign_codigo
  BEFORE INSERT ON public."01_transbordos"
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_01_transbordos_assign_codigo();

CREATE SEQUENCE IF NOT EXISTS public.seq_01_expedicao_codigo;

DO $$
DECLARE
  v_max_exp integer := 0;
BEGIN
  SELECT COALESCE(MAX(
    CASE
      WHEN codigo_expedicao ~* '^EXP[0-9]+$'
        THEN (regexp_match(upper(codigo_expedicao), '^EXP([0-9]+)$'))[1]::integer
      ELSE 0
    END
  ), 0)
    INTO v_max_exp
    FROM public."01_expedicao";

  IF v_max_exp <= 0 THEN
    PERFORM setval('public.seq_01_expedicao_codigo', 1, false);
  ELSE
    PERFORM setval('public.seq_01_expedicao_codigo', v_max_exp, true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.allocate_expedicao_codigo()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_num  bigint;
  v_code text;
BEGIN
  LOOP
    v_num := nextval('public.seq_01_expedicao_codigo');
    v_code := 'EXP' || lpad(v_num::text, 3, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public."01_expedicao" WHERE codigo_expedicao = v_code
    );
  END LOOP;
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_01_expedicao_assign_codigo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.codigo_expedicao IS NULL OR btrim(NEW.codigo_expedicao) = '' THEN
    NEW.codigo_expedicao := public.allocate_expedicao_codigo();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_expedicao_assign_codigo ON public."01_expedicao";
CREATE TRIGGER trg_01_expedicao_assign_codigo
  BEFORE INSERT ON public."01_expedicao"
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_01_expedicao_assign_codigo();

GRANT EXECUTE ON FUNCTION public.allocate_transbordo_codigo() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_tb_number() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_expedicao_codigo() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_fn_01_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_transbordos_updated_at ON public."01_transbordos";
CREATE TRIGGER trg_01_transbordos_updated_at
  BEFORE UPDATE ON public."01_transbordos"
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_01_set_updated_at();

DROP TRIGGER IF EXISTS trg_01_expedicao_updated_at ON public."01_expedicao";
CREATE TRIGGER trg_01_expedicao_updated_at
  BEFORE UPDATE ON public."01_expedicao"
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_01_set_updated_at();

-- ---------------------------------------------------------------------------
-- 9. RLS, Policies e REPLICA IDENTITY FULL nas tabelas recém-criadas
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_transbordos" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_01_transbordos" ON public."01_transbordos";
CREATE POLICY "allow_all_01_transbordos"
  ON public."01_transbordos"
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public."01_expedicao" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_01_expedicao" ON public."01_expedicao";
CREATE POLICY "allow_all_01_expedicao"
  ON public."01_expedicao"
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public."01_transbordos" REPLICA IDENTITY FULL;
ALTER TABLE public."01_expedicao"   REPLICA IDENTITY FULL;

COMMIT;

SELECT pg_notify('pgrst', 'reload schema');
