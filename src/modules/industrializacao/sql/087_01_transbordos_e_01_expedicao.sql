-- =============================================================================
-- 087_01_transbordos_e_01_expedicao.sql
-- Unificação estrutural das tabelas de transbordo e separação da expedição:
--   1. Cria public."01_transbordos" (unificando t_transbordos + transbordos de ind_transbordo_ind)
--   2. Cria public."01_expedicao"   (separando exclusivamente os registros de expedição)
--   3. Cria sequências globais atômicas:
--        - seq_01_transbordos_codigo -> T### compartilhado entre Industrialização e Transbordo
--        - seq_01_expedicao_codigo   -> EXP### para novas expedições
--   4. Migra integralmente os registros preservando UUIDs, códigos históricos
--      (TBxx e Txxx), datas, volumes, massas, origens, destinos e validação.
--   5. Resolve de forma determinística a colisão histórica de códigos 'TB10'
--      sem sobrescrever nem perder nenhum registro.
--   6. Redireciona FKs (01_vasilhames, 01_estoque_produtos, t_filtracoes) e
--      atualiza RPCs (aprovar_registro_validacao, persist_transbordo_create,
--      painel_dashboard_transbordo, painel_quitacao_ot_list).
--   7. Valida paridade exata antes do COMMIT (aborta em caso de divergência).
--
-- Estratégia 100% NÃO-DESTRUTIVA:
--   - NÃO executa DROP TABLE em ind_transbordo_ind nem em t_transbordos.
--   - NÃO altera nem exclui registros das tabelas legadas.
--
-- ATENÇÃO: NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA.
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
    RAISE EXCEPTION '087: tabela public.t_transbordos não encontrada.';
  END IF;

  IF to_regclass('public.ind_transbordo_ind') IS NULL THEN
    RAISE EXCEPTION '087: tabela public.ind_transbordo_ind não encontrada.';
  END IF;

  IF to_regclass('public."01_transbordos"') IS NOT NULL THEN
    RAISE EXCEPTION '087: tabela public."01_transbordos" já existe — migração já aplicada ou pendente de revisão.';
  END IF;

  IF to_regclass('public."01_expedicao"') IS NOT NULL THEN
    RAISE EXCEPTION '087: tabela public."01_expedicao" já existe — migração já aplicada ou pendente de revisão.';
  END IF;

  SELECT COUNT(*) INTO v_invalid_ind_uuid
    FROM public.ind_transbordo_ind
   WHERE id IS NULL
      OR id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF v_invalid_ind_uuid > 0 THEN
    RAISE EXCEPTION '087: encontrados % registros em ind_transbordo_ind com id fora do formato UUID.', v_invalid_ind_uuid;
  END IF;

  SELECT COUNT(*) INTO v_invalid_tb_uuid
    FROM public.t_transbordos
   WHERE id IS NULL
      OR id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF v_invalid_tb_uuid > 0 THEN
    RAISE EXCEPTION '087: encontrados % registros em t_transbordos com id fora do formato UUID.', v_invalid_tb_uuid;
  END IF;

  SELECT COUNT(*) INTO v_collisions
    FROM public.t_transbordos tb
    JOIN public.ind_transbordo_ind ind
      ON ind.id::uuid = tb.id;

  IF v_collisions > 0 THEN
    RAISE EXCEPTION '087: encontradas % colisões de UUID entre t_transbordos e ind_transbordo_ind.', v_collisions;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Criar tabela central public."01_transbordos" (25 colunas)
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_transbordos" (
  -- BLOCO 1 — IDENTIFICAÇÃO E ORIGEM
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_transbordo    text NOT NULL,
  origem_modulo        text NOT NULL
    CONSTRAINT chk_01_transbordos_origem_modulo
    CHECK (origem_modulo IN ('INDUSTRIALIZACAO', 'TRANSBORDO')),
  data                 date NOT NULL DEFAULT current_date,

  -- BLOCO 2 — CLIENTE E PRODUTO
  cliente_id           uuid REFERENCES public."01_clientes"(id) ON DELETE SET NULL,
  cliente_nome         text,
  produto_id           uuid REFERENCES public."01_cadastro_produtos"(id) ON DELETE SET NULL,
  produto_nome         text,
  produto_codigo       text,
  densidade            numeric,

  -- BLOCO 3 — QUANTIDADES E OPERAÇÃO
  volume_total         numeric NOT NULL DEFAULT 0,
  massa_total          numeric NOT NULL DEFAULT 0,
  operadores           jsonb NOT NULL DEFAULT '[]'::jsonb,
  operador_usuario_id  uuid,
  observacoes          text,

  -- BLOCO 4 — ORIGENS E DESTINOS (JSONB PADRONIZADO)
  origens              jsonb NOT NULL DEFAULT '[]'::jsonb,
  destinos             jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- BLOCO 5 — VALIDAÇÃO
  validacao            text NOT NULL DEFAULT 'VALIDADO'
    CONSTRAINT chk_01_transbordos_validacao
    CHECK (validacao IN ('PENDENTE', 'VALIDADO')),
  validado_por_id      text,
  validado_por_nome    text,
  validado_em          timestamptz,

  -- BLOCO 6 — AUDITORIA
  created_by_id        uuid,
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
COMMENT ON COLUMN public."01_transbordos".origens IS
  'Snapshot JSONB padronizado das origens do transbordo (entradas, tankas, embalados, vasilhames ou containers).';
COMMENT ON COLUMN public."01_transbordos".destinos IS
  'Snapshot JSONB padronizado dos destinos de transbordo (exclusivamente transbordo; expedições ficam em 01_expedicao).';

-- ---------------------------------------------------------------------------
-- 2. Criar tabela dedicada public."01_expedicao" (36 colunas)
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_expedicao" (
  -- BLOCO 1 — IDENTIFICAÇÃO E VÍNCULO
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_expedicao      text NOT NULL,
  transbordo_id         uuid REFERENCES public."01_transbordos"(id) ON DELETE SET NULL,
  origem_modulo         text NOT NULL DEFAULT 'INDUSTRIALIZACAO'
    CONSTRAINT chk_01_expedicao_origem_modulo
    CHECK (origem_modulo IN ('INDUSTRIALIZACAO', 'TRANSBORDO')),
  data                  date NOT NULL DEFAULT current_date,

  -- BLOCO 2 — CLIENTE E PRODUTO
  cliente_id            uuid REFERENCES public."01_clientes"(id) ON DELETE SET NULL,
  cliente_nome          text,
  produto_id            uuid REFERENCES public."01_cadastro_produtos"(id) ON DELETE SET NULL,
  produto_nome          text,
  produto_codigo        text,
  densidade             numeric,
  lote                  text,

  -- BLOCO 3 — TRANSPORTE, EMBALAGEM E PESAGEM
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

  -- BLOCO 4 — INSPEÇÃO, LACRES E OPERAÇÃO
  lacres                text,
  eslinga               text,
  gps                   text,
  menor_teste           date,
  operadores            jsonb NOT NULL DEFAULT '[]'::jsonb,
  observacoes           text,

  -- BLOCO 5 — ORIGENS E DETALHES/COMPOSIÇÃO
  origens               jsonb NOT NULL DEFAULT '[]'::jsonb,
  destinos              jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- BLOCO 6 — VALIDAÇÃO
  validacao             text NOT NULL DEFAULT 'VALIDADO'
    CONSTRAINT chk_01_expedicao_validacao
    CHECK (validacao IN ('PENDENTE', 'VALIDADO')),
  validado_por_id       text,
  validado_por_nome     text,
  validado_em           timestamptz,

  -- BLOCO 7 — AUDITORIA
  created_by_id         uuid,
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

-- ---------------------------------------------------------------------------
-- 4. Migração A — t_transbordos -> public."01_transbordos" (origem_modulo = 'TRANSBORDO')
-- ---------------------------------------------------------------------------
INSERT INTO public."01_transbordos" (
  id,
  codigo_transbordo,
  origem_modulo,
  data,
  cliente_id,
  cliente_nome,
  produto_id,
  produto_nome,
  produto_codigo,
  densidade,
  volume_total,
  massa_total,
  operadores,
  operador_usuario_id,
  observacoes,
  origens,
  destinos,
  validacao,
  validado_por_id,
  validado_por_nome,
  validado_em,
  created_by_id,
  criado_por_nome,
  created_at,
  updated_at
)
SELECT
  t.id,
  btrim(t.codigo_transbordo),
  'TRANSBORDO',
  COALESCE(t.data, t.created_at::date, current_date),
  COALESCE(
    t.cliente_id,
    (
      SELECT CASE WHEN COUNT(*) = 1 THEN MIN(c.id::text)::uuid ELSE NULL END
        FROM public."01_clientes" c
       WHERE lower(btrim(c.nome)) = lower(btrim(COALESCE(t.cliente_nome, '')))
    )
  ) AS cliente_id,
  NULLIF(btrim(t.cliente_nome), ''),
  t.produto_id,
  NULLIF(btrim(t.produto_nome), ''),
  NULLIF(btrim(t.produto_codigo), ''),
  pg_temp.safe_numeric(t.densidade::text),
  COALESCE(t.volume_total, 0),
  COALESCE(t.massa_total, 0),
  CASE
    WHEN t.operadores IS NOT NULL AND jsonb_typeof(t.operadores) = 'array' THEN t.operadores
    ELSE '[]'::jsonb
  END,
  t.operador_usuario_id,
  NULLIF(t.observacoes, ''),
  CASE
    WHEN t.origens IS NOT NULL AND jsonb_typeof(t.origens) = 'array' THEN t.origens
    ELSE '[]'::jsonb
  END,
  CASE
    WHEN t.destinos IS NOT NULL AND jsonb_typeof(t.destinos) = 'array' THEN t.destinos
    ELSE '[]'::jsonb
  END,
  'VALIDADO',
  NULL,
  NULL,
  NULL,
  t.operador_usuario_id,
  NULL,
  COALESCE(t.created_at, now()),
  COALESCE(t.updated_at, t.created_at, now())
FROM public.t_transbordos t;

-- ---------------------------------------------------------------------------
-- 5. Migração B — ind_transbordo_ind (separação rigorosa Transbordo vs Expedição)
--    - Registros com destinos de Transbordo -> public."01_transbordos"
--    - Registros com destinos de Expedição  -> public."01_expedicao"
--    - Registros mistos (ambos os tipos)    -> separados sem duplicar volumes/massas,
--                                              vinculando 01_expedicao.transbordo_id
--    - Conflitos históricos de código (ex.: 'TB10') -> desambiguados de forma
--      determinística sem sobrescrever nem perder nenhum registro.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _tmp_ind_parsed ON COMMIT DROP AS
WITH base AS (
  SELECT
    ind.id::uuid AS id,
    btrim(COALESCE(ind.transfer_number, '')) AS raw_code,
    COALESCE(pg_temp.safe_date(ind.date::text), ind.created_date::date, current_date) AS op_date,
    NULLIF(btrim(ind.client), '') AS client_name,
    NULLIF(btrim(ind.product), '') AS product_name,
    NULLIF(btrim(ind.operator), '') AS operator_name,
    NULLIF(ind.observations, '') AS observations,
    pg_temp.safe_jsonb_array(ind.origins::text) AS origins_json,
    pg_temp.safe_jsonb_array(ind.destinations::text) AS destinations_json,
    ind.destination_type,
    ind.volume AS top_volume,
    ind.mass AS top_mass,
    ind.driver AS top_driver,
    ind.packaging_type AS top_packaging_type,
    ind.seals AS top_seals,
    ind.sling AS top_sling,
    ind.gps AS top_gps,
    pg_temp.safe_date(ind.min_test_date::text) AS top_min_test_date,
    CASE
      WHEN upper(btrim(COALESCE(ind.validacao, 'VALIDADO'))) = 'PENDENTE' THEN 'PENDENTE'
      ELSE 'VALIDADO'
    END AS validacao,
    NULLIF(btrim(ind.validado_por_id), '') AS validado_por_id,
    NULLIF(btrim(ind.validado_por_nome), '') AS validado_por_nome,
    ind.validado_em,
    pg_temp.safe_uuid(ind.created_by_id::text) AS created_by_id,
    NULLIF(btrim(ind.criado_por_nome), '') AS criado_por_nome,
    COALESCE(ind.created_date, now()) AS created_at,
    COALESCE(ind.updated_date, ind.created_date, now()) AS updated_at
  FROM public.ind_transbordo_ind ind
),
classified AS (
  SELECT
    b.*,
    -- Destinos classificados como Transbordo
    COALESCE((
      SELECT jsonb_agg(d.elem ORDER BY d.ord)
        FROM jsonb_array_elements(b.destinations_json) WITH ORDINALITY AS d(elem, ord)
       WHERE lower(COALESCE(d.elem->>'type', b.destination_type, 'Transbordo')) NOT LIKE 'expedi%'
    ), '[]'::jsonb) AS dests_transbordo,
    -- Destinos classificados como Expedição
    COALESCE((
      SELECT jsonb_agg(d.elem ORDER BY d.ord)
        FROM jsonb_array_elements(b.destinations_json) WITH ORDINALITY AS d(elem, ord)
       WHERE lower(COALESCE(d.elem->>'type', b.destination_type, '')) LIKE 'expedi%'
    ), '[]'::jsonb) AS dests_expedicao,
    -- Match inequívoco de cliente (somente quando único)
    (
      SELECT CASE WHEN COUNT(*) = 1 THEN MIN(c.id::text)::uuid ELSE NULL END
        FROM public."01_clientes" c
       WHERE lower(btrim(c.nome)) = lower(COALESCE(b.client_name, ''))
    ) AS resolved_cliente_id,
    -- Match inequívoco de produto (somente quando único por nome ou nome+cliente)
    (
      SELECT CASE
               WHEN COUNT(*) = 1 THEN MIN(p.id::text)::uuid
               WHEN COUNT(*) FILTER (WHERE lower(btrim(COALESCE(p.cliente_nome, ''))) = lower(COALESCE(b.client_name, ''))) = 1
                 THEN MIN(p.id::text) FILTER (WHERE lower(btrim(COALESCE(p.cliente_nome, ''))) = lower(COALESCE(b.client_name, '')))::uuid
               ELSE NULL
             END
        FROM public."01_cadastro_produtos" p
       WHERE lower(btrim(p.produto)) = lower(COALESCE(b.product_name, ''))
    ) AS resolved_produto_id
  FROM base b
)
SELECT
  c.*,
  p.codigo AS resolved_produto_codigo,
  pg_temp.safe_numeric(p.densidade::text) AS resolved_densidade,
  (jsonb_array_length(c.dests_transbordo) > 0
    OR (jsonb_array_length(c.destinations_json) = 0 AND lower(COALESCE(c.destination_type, '')) NOT LIKE 'expedi%')
  ) AS has_transbordo,
  (jsonb_array_length(c.dests_expedicao) > 0
    OR (jsonb_array_length(c.destinations_json) = 0 AND lower(COALESCE(c.destination_type, '')) LIKE 'expedi%')
  ) AS has_expedicao
FROM classified c
LEFT JOIN public."01_cadastro_produtos" p ON p.id = c.resolved_produto_id;

-- 5.1 Inserir Transbordos da Industrialização em public."01_transbordos"
--     Prioriza manter o código exato no registro já referenciado em 01_vasilhames.numero_op;
--     eventuais duplicatas (ex.: segundo TB10) recebem sufixo -2, -3... de forma determinística.
WITH ind_tb_flagged AS (
  SELECT
    t.*,
    EXISTS (
      SELECT 1
        FROM public."01_vasilhames" v
       WHERE v.origem = 'INDUSTRIALIZACAO'
         AND v.numero_op = t.raw_code
         AND lower(btrim(COALESCE(v.produto_nome, ''))) = lower(COALESCE(t.product_name, ''))
         AND abs(extract(epoch FROM (v.created_at - t.created_at))) < 300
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
  id,
  codigo_transbordo,
  origem_modulo,
  data,
  cliente_id,
  cliente_nome,
  produto_id,
  produto_nome,
  produto_codigo,
  densidade,
  volume_total,
  massa_total,
  operadores,
  operador_usuario_id,
  observacoes,
  origens,
  destinos,
  validacao,
  validado_por_id,
  validado_por_nome,
  validado_em,
  created_by_id,
  criado_por_nome,
  created_at,
  updated_at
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
    r.top_volume,
    0
  ) AS volume_total,
  COALESCE(
    (SELECT SUM(COALESCE(pg_temp.safe_numeric(d.elem->>'mass'), pg_temp.safe_numeric(d.elem->>'net_weight'), 0))
       FROM jsonb_array_elements(r.dests_transbordo) d(elem)),
    r.top_mass,
    0
  ) AS massa_total,
  CASE
    WHEN r.operator_name IS NOT NULL THEN jsonb_build_array(r.operator_name)
    ELSE '[]'::jsonb
  END,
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
--     - Expedição pura (has_expedicao AND NOT has_transbordo): preserva o UUID original (transbordo_id = NULL)
--     - Expedição derivada de registro misto (has_expedicao AND has_transbordo): novo UUID + transbordo_id = r.id
--     - Conflitos de código histórico (ex.: 8x 'TB10'): 1º cronológico mantém 'TB10', demais recebem 'TB10-2'..'TB10-8'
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
  id,
  codigo_expedicao,
  transbordo_id,
  origem_modulo,
  data,
  cliente_id,
  cliente_nome,
  produto_id,
  produto_nome,
  produto_codigo,
  densidade,
  lote,
  placa,
  barril,
  motorista,
  tipo_embalagem,
  quantidade_embalagens,
  volume_por_embalagem,
  fracionado,
  volume_total,
  massa_total,
  tara,
  peso_liquido,
  peso_bruto,
  lacres,
  eslinga,
  gps,
  menor_teste,
  operadores,
  observacoes,
  origens,
  destinos,
  validacao,
  validado_por_id,
  validado_por_nome,
  validado_em,
  created_by_id,
  criado_por_nome,
  created_at,
  updated_at
)
SELECT
  CASE
    WHEN NOT f.has_transbordo AND f.dest_ord = 1 THEN f.id
    ELSE gen_random_uuid()
  END AS id,
  CASE
    WHEN f.code_dup_rank = 1 THEN f.base_exp_code
    ELSE f.base_exp_code || '-' || f.code_dup_rank::text
  END AS codigo_expedicao,
  CASE
    WHEN f.has_transbordo THEN f.id
    ELSE NULL
  END AS transbordo_id,
  'INDUSTRIALIZACAO',
  f.op_date,
  f.resolved_cliente_id,
  f.client_name,
  f.resolved_produto_id,
  f.product_name,
  f.resolved_produto_codigo,
  f.resolved_densidade,
  -- Lote predominante (maior volume_used nas origens, com trim de CR/LF)
  (
    SELECT NULLIF(btrim(regexp_replace(COALESCE(o.elem->>'lot', ''), '[\r\n]+', '', 'g')), '')
      FROM jsonb_array_elements(f.origins_json) o(elem)
     ORDER BY COALESCE(pg_temp.safe_numeric(o.elem->>'volume_used'), 0) DESC
     LIMIT 1
  ) AS lote,
  NULLIF(btrim(COALESCE(f.dest_elem->>'placa', '')), '') AS placa,
  NULLIF(btrim(COALESCE(f.dest_elem->>'barril', '')), '') AS barril,
  NULLIF(btrim(COALESCE(f.dest_elem->>'driver', f.top_driver, '')), '') AS motorista,
  NULLIF(btrim(COALESCE(f.dest_elem->>'packaging_type', f.top_packaging_type, '')), '') AS tipo_embalagem,
  pg_temp.safe_numeric(f.dest_elem->>'quantidade_embalagens'),
  pg_temp.safe_numeric(f.dest_elem->>'volume_por_embalagem'),
  COALESCE((f.dest_elem->>'fracionado')::boolean, false),
  COALESCE(pg_temp.safe_numeric(f.dest_elem->>'volume'), f.top_volume, 0) AS volume_total,
  COALESCE(
    pg_temp.safe_numeric(f.dest_elem->>'mass'),
    pg_temp.safe_numeric(f.dest_elem->>'net_weight'),
    f.top_mass,
    0
  ) AS massa_total,
  pg_temp.safe_numeric(f.dest_elem->>'tare'),
  COALESCE(
    pg_temp.safe_numeric(f.dest_elem->>'net_weight'),
    pg_temp.safe_numeric(f.dest_elem->>'mass')
  ) AS peso_liquido,
  pg_temp.safe_numeric(f.dest_elem->>'gross_weight'),
  NULLIF(btrim(COALESCE(f.dest_elem->>'seals', f.top_seals, '')), '') AS lacres,
  NULLIF(btrim(COALESCE(f.dest_elem->>'sling', f.top_sling, '')), '') AS eslinga,
  NULLIF(btrim(COALESCE(f.dest_elem->>'gps', f.top_gps, '')), '') AS gps,
  COALESCE(pg_temp.safe_date(f.dest_elem->>'min_test_date'), f.top_min_test_date) AS menor_teste,
  CASE
    WHEN f.operator_name IS NOT NULL THEN jsonb_build_array(f.operator_name)
    ELSE '[]'::jsonb
  END,
  f.observations,
  f.origins_json,
  CASE
    WHEN f.dest_elem IS NOT NULL THEN jsonb_build_array(f.dest_elem)
    ELSE '[]'::jsonb
  END,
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
-- 6. Validação transacional de paridade antes de criar índices e redirecionar FKs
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
    RAISE EXCEPTION '087: divergência de contagem em 01_transbordos: esperado %, migrado %.',
      (v_src_tb + v_src_ind_tb), v_dst_tb;
  END IF;

  IF v_dst_exp <> v_src_ind_exp THEN
    RAISE EXCEPTION '087: divergência de contagem em 01_expedicao: esperado %, migrado %.',
      v_src_ind_exp, v_dst_exp;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Índices otimizados e unicidade
-- ---------------------------------------------------------------------------
-- 01_transbordos
CREATE UNIQUE INDEX uq_01_transbordos_codigo
  ON public."01_transbordos" (codigo_transbordo);

CREATE INDEX idx_01_transbordos_origem_data
  ON public."01_transbordos" (origem_modulo, data DESC);

CREATE INDEX idx_01_transbordos_data
  ON public."01_transbordos" (data DESC);

CREATE INDEX idx_01_transbordos_created_at
  ON public."01_transbordos" (created_at DESC);

CREATE INDEX idx_01_transbordos_cliente_id
  ON public."01_transbordos" (cliente_id)
  WHERE cliente_id IS NOT NULL;

CREATE INDEX idx_01_transbordos_produto_id
  ON public."01_transbordos" (produto_id)
  WHERE produto_id IS NOT NULL;

CREATE INDEX idx_01_transbordos_operador_usuario_id
  ON public."01_transbordos" (operador_usuario_id)
  WHERE operador_usuario_id IS NOT NULL;

CREATE INDEX idx_01_transbordos_validacao_pendente
  ON public."01_transbordos" (origem_modulo, created_at DESC)
  WHERE validacao = 'PENDENTE';

-- 01_expedicao
CREATE UNIQUE INDEX uq_01_expedicao_codigo
  ON public."01_expedicao" (codigo_expedicao);

CREATE INDEX idx_01_expedicao_transbordo_id
  ON public."01_expedicao" (transbordo_id)
  WHERE transbordo_id IS NOT NULL;

CREATE INDEX idx_01_expedicao_origem_data
  ON public."01_expedicao" (origem_modulo, data DESC);

CREATE INDEX idx_01_expedicao_data
  ON public."01_expedicao" (data DESC);

CREATE INDEX idx_01_expedicao_created_at
  ON public."01_expedicao" (created_at DESC);

CREATE INDEX idx_01_expedicao_cliente_id
  ON public."01_expedicao" (cliente_id)
  WHERE cliente_id IS NOT NULL;

CREATE INDEX idx_01_expedicao_produto_id
  ON public."01_expedicao" (produto_id)
  WHERE produto_id IS NOT NULL;

CREATE INDEX idx_01_expedicao_placa
  ON public."01_expedicao" (placa)
  WHERE placa IS NOT NULL;

CREATE INDEX idx_01_expedicao_validacao_pendente
  ON public."01_expedicao" (origem_modulo, created_at DESC)
  WHERE validacao = 'PENDENTE';

-- ---------------------------------------------------------------------------
-- 8. Sequências atômicas globais e geração segura contra concorrência
--    - 01_transbordos: sequência global T### (baseada APENAS em ^T[0-9]+$,
--      ignorando históricos TBxx). Compartilhada entre Industrialização e Transbordo.
--    - 01_expedicao: sequência própria EXP### para novas expedições.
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
      SELECT 1
        FROM public."01_transbordos"
       WHERE codigo_transbordo = v_code
    );
  END LOOP;
  RETURN v_code;
END;
$$;

-- Compatibilidade: qualquer chamada legada a allocate_tb_number() agora aloca
-- o próximo código global T### (nunca mais gera TBxx).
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
      SELECT 1
        FROM public."01_expedicao"
       WHERE codigo_expedicao = v_code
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

-- Triggers de updated_at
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

-- Encerra transação de criação/migração antes de alterar tabelas ativas
COMMIT;

-- ---------------------------------------------------------------------------
-- 9. Redirecionamento zero-downtime de FKs dependentes para public."01_transbordos"(id)
--    (transações individuais curtas com lock_timeout + NOT VALID / VALIDATE CONSTRAINT)
-- ---------------------------------------------------------------------------
-- 9.1 01_vasilhames.transbordo_id
BEGIN;
SET LOCAL lock_timeout = '10s';
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'public."01_vasilhames"'::regclass
         AND contype = 'f'
         AND confrelid = 'public.t_transbordos'::regclass
    LOOP
      EXECUTE format('ALTER TABLE public."01_vasilhames" DROP CONSTRAINT %I', v_con.conname);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint
       WHERE conrelid = 'public."01_vasilhames"'::regclass
         AND conname = 'fk_01_vasilhames_01_transbordos'
    ) THEN
      ALTER TABLE public."01_vasilhames"
        ADD CONSTRAINT fk_01_vasilhames_01_transbordos
        FOREIGN KEY (transbordo_id)
        REFERENCES public."01_transbordos"(id)
        ON DELETE SET NULL
        NOT VALID;
    END IF;
  END IF;
END $$;
COMMIT;

ALTER TABLE public."01_vasilhames" VALIDATE CONSTRAINT fk_01_vasilhames_01_transbordos;

-- 9.2 01_estoque_produtos.transbordo_id
BEGIN;
SET LOCAL lock_timeout = '10s';
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public."01_estoque_produtos"') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'public."01_estoque_produtos"'::regclass
         AND contype = 'f'
         AND confrelid = 'public.t_transbordos'::regclass
    LOOP
      EXECUTE format('ALTER TABLE public."01_estoque_produtos" DROP CONSTRAINT %I', v_con.conname);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint
       WHERE conrelid = 'public."01_estoque_produtos"'::regclass
         AND conname = 'fk_01_estoque_produtos_01_transbordos'
    ) THEN
      ALTER TABLE public."01_estoque_produtos"
        ADD CONSTRAINT fk_01_estoque_produtos_01_transbordos
        FOREIGN KEY (transbordo_id)
        REFERENCES public."01_transbordos"(id)
        ON DELETE SET NULL
        NOT VALID;
    END IF;
  END IF;
END $$;
COMMIT;

ALTER TABLE public."01_estoque_produtos" VALIDATE CONSTRAINT fk_01_estoque_produtos_01_transbordos;

-- 9.3 t_filtracoes.transbordo_id
BEGIN;
SET LOCAL lock_timeout = '10s';
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.t_filtracoes') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'public.t_filtracoes'::regclass
         AND contype = 'f'
         AND confrelid = 'public.t_transbordos'::regclass
    LOOP
      EXECUTE format('ALTER TABLE public.t_filtracoes DROP CONSTRAINT %I', v_con.conname);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint
       WHERE conrelid = 'public.t_filtracoes'::regclass
         AND conname = 'fk_t_filtracoes_01_transbordos'
    ) THEN
      ALTER TABLE public.t_filtracoes
        ADD CONSTRAINT fk_t_filtracoes_01_transbordos
        FOREIGN KEY (transbordo_id)
        REFERENCES public."01_transbordos"(id)
        ON DELETE SET NULL
        NOT VALID;
    END IF;
  END IF;
END $$;
COMMIT;

ALTER TABLE public.t_filtracoes VALIDATE CONSTRAINT fk_t_filtracoes_01_transbordos;

-- ---------------------------------------------------------------------------
-- 10. Atualização das RPCs do sistema para 01_transbordos e 01_expedicao
-- ---------------------------------------------------------------------------

-- 10.1 aprovar_registro_validacao (adiciona 01_expedicao e 01_transbordos)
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
  v_current      text;
  v_updated_id   text;
BEGIN
  IF p_tabela NOT IN ('01_estoque_produtos', '01_vasilhames', '01_expedicao', '01_transbordos') THEN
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
           WHERE lower(pp.perfil) = lower(v_user_perfil)
             AND pp.recurso = v_perm_recurso
             AND coalesce(pp.pode_editar, false) = true
        ) INTO v_has_perm;
      ELSE
        v_has_perm := true;
      END IF;

      IF NOT v_has_perm THEN
        RAISE EXCEPTION 'FORBIDDEN: usuário sem permissão (%) para validar.', v_perm_recurso;
      END IF;
    END IF;
  END IF;

  IF p_tabela = '01_estoque_produtos' THEN
    UPDATE public."01_estoque_produtos"
       SET validacao = 'VALIDADO',
           validado_por_id = p_validado_por_id,
           validado_por_nome = p_validado_por_nome,
           validado_em = v_now,
           updated_at = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT validacao INTO v_current FROM public."01_estoque_produtos" WHERE id::text = p_id;
    END IF;

  ELSIF p_tabela = '01_vasilhames' THEN
    UPDATE public."01_vasilhames"
       SET validacao = 'VALIDADO',
           validado_por_id = p_validado_por_id,
           validado_por_nome = p_validado_por_nome,
           validado_em = v_now,
           updated_at = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT validacao INTO v_current FROM public."01_vasilhames" WHERE id::text = p_id;
    END IF;

  ELSIF p_tabela = '01_expedicao' THEN
    UPDATE public."01_expedicao"
       SET validacao = 'VALIDADO',
           validado_por_id = p_validado_por_id,
           validado_por_nome = p_validado_por_nome,
           validado_em = v_now,
           updated_at = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT validacao INTO v_current FROM public."01_expedicao" WHERE id::text = p_id;
    END IF;

  ELSIF p_tabela = '01_transbordos' THEN
    UPDATE public."01_transbordos"
       SET validacao = 'VALIDADO',
           validado_por_id = p_validado_por_id,
           validado_por_nome = p_validado_por_nome,
           validado_em = v_now,
           updated_at = v_now
     WHERE id::text = p_id
       AND validacao = 'PENDENTE'
     RETURNING id::text INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      SELECT validacao INTO v_current FROM public."01_transbordos" WHERE id::text = p_id;
    END IF;
  END IF;

  IF v_updated_id IS NULL THEN
    IF v_current IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: registro % não encontrado em %.', p_id, p_tabela;
    ELSIF v_current = 'VALIDADO' THEN
      RAISE EXCEPTION 'ALREADY_VALIDATED: registro % já foi validado anteriormente.', p_id;
    ELSE
      RAISE EXCEPTION 'CONFLICT: registro % em estado inválido (%).', p_id, v_current;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'tabela', p_tabela,
    'id', v_updated_id,
    'validacao', 'VALIDADO',
    'validado_por_id', p_validado_por_id,
    'validado_por_nome', p_validado_por_nome,
    'validado_em', v_now
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.aprovar_registro_validacao(text, text, text, text, text) TO anon, authenticated;

-- 10.2 persist_transbordo_create -> public."01_transbordos"
CREATE OR REPLACE FUNCTION public.persist_transbordo_create(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_codigo text;
  v_origem text;
  v_row    public."01_transbordos"%ROWTYPE;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'payload inválido' USING ERRCODE = '22023';
  END IF;

  v_codigo := NULLIF(btrim(p_payload ->> 'codigo_transbordo'), '');
  IF v_codigo IS NULL THEN
    v_codigo := public.allocate_transbordo_codigo();
  END IF;

  v_origem := upper(COALESCE(NULLIF(btrim(p_payload ->> 'origem_modulo'), ''), 'TRANSBORDO'));
  IF v_origem NOT IN ('INDUSTRIALIZACAO', 'TRANSBORDO') THEN
    v_origem := 'TRANSBORDO';
  END IF;

  INSERT INTO public."01_transbordos" (
    codigo_transbordo,
    origem_modulo,
    data,
    cliente_id,
    cliente_nome,
    produto_id,
    produto_nome,
    produto_codigo,
    densidade,
    volume_total,
    massa_total,
    operadores,
    operador_usuario_id,
    observacoes,
    origens,
    destinos,
    validacao,
    created_by_id,
    criado_por_nome
  )
  VALUES (
    v_codigo,
    v_origem,
    COALESCE((p_payload ->> 'data')::date, current_date),
    NULLIF(p_payload ->> 'cliente_id', '')::uuid,
    NULLIF(btrim(p_payload ->> 'cliente_nome'), ''),
    NULLIF(p_payload ->> 'produto_id', '')::uuid,
    NULLIF(btrim(p_payload ->> 'produto_nome'), ''),
    NULLIF(btrim(p_payload ->> 'produto_codigo'), ''),
    NULLIF(replace(btrim(COALESCE(p_payload ->> 'densidade', '')), ',', '.'), '')::numeric,
    COALESCE((p_payload ->> 'volume_total')::numeric, 0),
    COALESCE((p_payload ->> 'massa_total')::numeric, 0),
    COALESCE(p_payload -> 'operadores', '[]'::jsonb),
    NULLIF(p_payload ->> 'operador_usuario_id', '')::uuid,
    NULLIF(p_payload ->> 'observacoes', ''),
    COALESCE(p_payload -> 'origens', '[]'::jsonb),
    COALESCE(p_payload -> 'destinos', '[]'::jsonb),
    CASE WHEN upper(COALESCE(p_payload ->> 'validacao', 'VALIDADO')) = 'PENDENTE' THEN 'PENDENTE' ELSE 'VALIDADO' END,
    NULLIF(p_payload ->> 'created_by_id', '')::uuid,
    NULLIF(btrim(p_payload ->> 'criado_por_nome'), '')
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.persist_transbordo_create(jsonb) TO anon, authenticated;

-- 10.3 painel_dashboard_transbordo -> public."01_transbordos" (origem_modulo = 'TRANSBORDO')
CREATE OR REPLACE FUNCTION public.painel_dashboard_transbordo(p_year integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year integer := COALESCE(p_year, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_from date := make_date(v_year, 1, 1);
  v_to date := make_date(v_year, 12, 31);
  v_from_ts timestamptz := v_from::timestamptz;
  v_to_ts timestamptz := (v_to + 1)::timestamptz - interval '1 millisecond';
  v_convencional numeric := 0;
  v_filtrado numeric := 0;
  v_industrializado numeric := 0;
  v_monthly jsonb;
  v_operators jsonb;
BEGIN
  WITH dest AS (
    SELECT
      t.id AS transbordo_id,
      t.data,
      EXTRACT(MONTH FROM t.data)::int AS month_num,
      t.operadores,
      COALESCE(p.filtrado, false) AS produto_filtrado,
      COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') AS tipo_embalagem,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM jsonb_array_elements(COALESCE(t.origens, '[]'::jsonb)) o(elem)
          WHERE o.elem->>'_uid' IS NOT NULL
            AND o.elem->>'_uid' = d.elem->>'origem_uid'
            AND (
              o.elem->>'tipo_origem' = 'embalado'
              OR COALESCE((o.elem->>'embalado')::boolean, false)
            )
            AND lower(COALESCE(o.elem->>'unidade_medida', 'kg')) IN ('kg', 'lb')
        ) AND t.densidade IS NOT NULL AND t.densidade > 0
        THEN ROUND(
          (
            CASE
              WHEN lower(COALESCE((
                SELECT o.elem->>'unidade_medida'
                FROM jsonb_array_elements(COALESCE(t.origens, '[]'::jsonb)) o(elem)
                WHERE o.elem->>'_uid' = d.elem->>'origem_uid'
                LIMIT 1
              ), 'kg')) = 'lb'
              THEN COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0) * 0.453592
              ELSE COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0)
            END
          ) / NULLIF(t.densidade, 0),
          3
        )
        ELSE ROUND(COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0), 3)
      END AS volume_l,
      CASE
        WHEN COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Tankagem' THEN 'convencional'
        WHEN COALESCE(p.filtrado, false)
          AND COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Vasilhame'
          THEN 'filtrado'
        ELSE 'convencional'
      END AS categoria
    FROM public."01_transbordos" t
    LEFT JOIN public."01_cadastro_produtos" p ON p.id = t.produto_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.destinos, '[]'::jsonb)) AS d(elem)
    WHERE t.origem_modulo = 'TRANSBORDO'
      AND t.validacao = 'VALIDADO'
      AND t.data BETWEEN v_from AND v_to
  ),
  dest_ok AS (
    SELECT * FROM dest WHERE volume_l > 0
  ),
  prod AS (
    SELECT
      id,
      ROUND(COALESCE(volume, 0), 3) AS volume_l,
      COALESCE(NULLIF(btrim(operator), ''), NULL) AS operator_name,
      EXTRACT(MONTH FROM COALESCE(end_time, updated_date))::int AS month_num
    FROM public."01_lista_producoes"
    WHERE status = 'Finalizado'
      AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
      AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
      AND COALESCE(volume, 0) > 0
  )
  SELECT
    COALESCE(SUM(volume_l) FILTER (WHERE categoria = 'convencional'), 0),
    COALESCE(SUM(volume_l) FILTER (WHERE categoria = 'filtrado'), 0)
  INTO v_convencional, v_filtrado
  FROM dest_ok;

  SELECT COALESCE(SUM(ROUND(COALESCE(volume, 0), 3)), 0)
    INTO v_industrializado
    FROM public."01_lista_producoes"
   WHERE status = 'Finalizado'
     AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
     AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
     AND COALESCE(volume, 0) > 0;

  WITH months AS (
    SELECT generate_series(1, 12) AS month_num
  ),
  dest AS (
    SELECT
      EXTRACT(MONTH FROM t.data)::int AS month_num,
      ROUND(COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0), 3) AS volume_l,
      CASE
        WHEN COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Tankagem' THEN 'convencional'
        WHEN COALESCE(p.filtrado, false)
          AND COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Vasilhame'
          THEN 'filtrado'
        ELSE 'convencional'
      END AS categoria
    FROM public."01_transbordos" t
    LEFT JOIN public."01_cadastro_produtos" p ON p.id = t.produto_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.destinos, '[]'::jsonb)) AS d(elem)
    WHERE t.origem_modulo = 'TRANSBORDO'
      AND t.validacao = 'VALIDADO'
      AND t.data BETWEEN v_from AND v_to
  ),
  prod AS (
    SELECT
      EXTRACT(MONTH FROM COALESCE(end_time, updated_date))::int AS month_num,
      ROUND(COALESCE(volume, 0), 3) AS volume_l
    FROM public."01_lista_producoes"
    WHERE status = 'Finalizado'
      AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
      AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
      AND COALESCE(volume, 0) > 0
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'month', m.month_num,
      'convencional', COALESCE((SELECT SUM(volume_l) FROM dest WHERE month_num = m.month_num AND categoria = 'convencional'), 0),
      'filtrado', COALESCE((SELECT SUM(volume_l) FROM dest WHERE month_num = m.month_num AND categoria = 'filtrado'), 0),
      'industrializado', COALESCE((SELECT SUM(volume_l) FROM prod WHERE month_num = m.month_num), 0)
    ) ORDER BY m.month_num
  ), '[]'::jsonb)
  INTO v_monthly
  FROM months m;

  WITH op_tb AS (
    SELECT
      btrim(op_name) AS operator_name,
      ROUND(COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0), 3) /
        GREATEST(jsonb_array_length(COALESCE(t.operadores, '[]'::jsonb)), 1) AS vol_l
    FROM public."01_transbordos" t
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.destinos, '[]'::jsonb)) AS d(elem)
    CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(t.operadores, '[]'::jsonb)) AS op_name
    WHERE t.origem_modulo = 'TRANSBORDO'
      AND t.validacao = 'VALIDADO'
      AND t.data BETWEEN v_from AND v_to
      AND btrim(op_name) <> ''
  ),
  op_prod AS (
    SELECT
      btrim(operator) AS operator_name,
      ROUND(COALESCE(volume, 0), 3) AS vol_l
    FROM public."01_lista_producoes"
    WHERE status = 'Finalizado'
      AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
      AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
      AND btrim(COALESCE(operator, '')) <> ''
  ),
  all_ops AS (
    SELECT operator_name, vol_l FROM op_tb
    UNION ALL
    SELECT operator_name, vol_l FROM op_prod
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('operator', operator_name, 'volume', ROUND(SUM(vol_l), 3))
    ORDER BY SUM(vol_l) DESC
  ), '[]'::jsonb)
  INTO v_operators
  FROM (
    SELECT operator_name, SUM(vol_l) AS vol_l
    FROM all_ops
    GROUP BY operator_name
  ) s;

  RETURN jsonb_build_object(
    'year', v_year,
    'totals', jsonb_build_object(
      'convencional', ROUND(v_convencional, 3),
      'filtrado', ROUND(v_filtrado, 3),
      'industrializado', ROUND(v_industrializado, 3),
      'total', ROUND(v_convencional + v_filtrado + v_industrializado, 3)
    ),
    'monthly', v_monthly,
    'operators', v_operators
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.painel_dashboard_transbordo(integer) TO anon, authenticated;

-- 10.4 painel_quitacao_ot_list -> public."01_transbordos" + public."01_expedicao" + public."01_lista_producoes"
CREATE OR REPLACE FUNCTION public.painel_quitacao_ot_list(
  p_search text DEFAULT NULL,
  p_cliente text DEFAULT NULL,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 50,
  p_sort_dir text DEFAULT 'desc',
  p_operacao text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_search text := NULLIF(btrim(COALESCE(p_search, '')), '');
  v_cliente text := NULLIF(btrim(COALESCE(p_cliente, '')), '');
  v_operacao text := lower(NULLIF(btrim(COALESCE(p_operacao, '')), ''));
  v_page integer := GREATEST(1, COALESCE(p_page, 1));
  v_size integer := LEAST(200, GREATEST(1, COALESCE(p_page_size, 50)));
  v_offset integer;
  v_asc boolean := lower(COALESCE(p_sort_dir, 'desc')) = 'asc';
  v_from_ts timestamptz := CASE WHEN p_date_from IS NULL THEN NULL ELSE p_date_from::timestamptz END;
  v_to_ts timestamptz := CASE WHEN p_date_to IS NULL THEN NULL ELSE ((p_date_to + 1)::timestamptz - interval '1 millisecond') END;
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
  v_totals jsonb := jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0);
BEGIN
  IF v_operacao IS NOT NULL
     AND v_operacao NOT IN ('industrializacao', 'filtracao', 'convencional') THEN
    v_operacao := NULL;
  END IF;

  v_offset := (v_page - 1) * v_size;

  WITH raw AS (
    -- 1) Transbordos unificados (01_transbordos: TRANSBORDO + INDUSTRIALIZACAO)
    SELECT
      CASE
        WHEN t.origem_modulo = 'INDUSTRIALIZACAO' THEN 'transbordo_ind'::text
        ELSE 'transbordo'::text
      END AS origem_fluxo,
      t.id::text AS record_id,
      COALESCE(NULLIF(btrim(t.codigo_transbordo), ''), t.id::text) AS id_exibido,
      (t.data::timestamptz) AS operation_at,
      COALESCE(NULLIF(btrim(t.produto_codigo), ''), NULLIF(btrim(rr.code), ''), '') AS produto_codigo,
      COALESCE(NULLIF(btrim(t.produto_nome), ''), '') AS produto_nome,
      COALESCE(NULLIF(btrim(t.cliente_nome), ''), '') AS cliente,
      CASE
        WHEN t.origem_modulo = 'TRANSBORDO' THEN
          painel_quitacao_ot_volume_litros(t.volume_total, t.massa_total, t.densidade::text, t.origens)
        ELSE COALESCE(t.volume_total, 0)::numeric
      END AS volume,
      COALESCE(t.volume_total, 0)::numeric AS volume_total,
      t.massa_total::numeric AS massa_total,
      NULLIF(btrim(COALESCE(t.densidade::text, '')), '') AS densidade,
      painel_quitacao_ot_as_array(t.operadores) AS operadores,
      painel_quitacao_ot_as_array(t.origens) AS origens_json,
      painel_quitacao_ot_as_array(t.destinos) AS destinos_json,
      COALESCE(
        (
          SELECT string_agg(DISTINCT NULLIF(btrim(COALESCE(o.elem->>'lote', o.elem->>'lot')), ''), ' ')
          FROM jsonb_array_elements(painel_quitacao_ot_as_array(t.origens)) o(elem)
        ),
        ''
      ) AS lote_text,
      COALESCE(
        (
          SELECT string_agg(
            DISTINCT NULLIF(btrim(COALESCE(
              o.elem->>'tanka_codigo',
              o.elem->>'container_number',
              o.elem->>'placa',
              o.elem->>'barril',
              o.elem->>'barril_number'
            )), ''),
            ' '
          )
          FROM jsonb_array_elements(painel_quitacao_ot_as_array(t.origens)) o(elem)
        ),
        ''
      ) AS tanque_origem_text,
      COALESCE(
        (
          SELECT string_agg(
            DISTINCT NULLIF(btrim(COALESCE(d.elem->>'placa', d.elem->>'tanka_codigo', d.elem->>'barril')), ''),
            ' '
          )
          FROM jsonb_array_elements(painel_quitacao_ot_as_array(t.destinos)) d(elem)
        ),
        ''
      ) AS tanque_destino_text,
      NULL::text AS packaging_type,
      NULL::text AS packaging_info,
      NULL::text AS status_text,
      NULL::jsonb AS raw_materials_used,
      false AS fractional_supply,
      NULL::text AS complement_status,
      NULL::numeric AS volume_apontado,
      NULL::numeric AS volume_pendente,
      COALESCE(cp.filtrado, false) AS produto_filtrado
    FROM public."01_transbordos" t
    LEFT JOIN public."01_cadastro_produtos" cp ON cp.id = t.produto_id
    LEFT JOIN LATERAL (
      SELECT r.code
      FROM public."01_receitas" r
      WHERE t.origem_modulo = 'INDUSTRIALIZACAO'
        AND lower(btrim(r.product_name)) = lower(btrim(COALESCE(t.produto_nome, '')))
      ORDER BY r.revision_number DESC NULLS LAST, r.created_date DESC NULLS LAST
      LIMIT 1
    ) rr ON true
    WHERE t.validacao = 'VALIDADO'
      AND (v_from_ts IS NULL OR t.data >= p_date_from)
      AND (v_to_ts IS NULL OR t.data <= p_date_to)

    UNION ALL

    -- 2) Expedições (01_expedicao)
    SELECT
      'expedicao'::text AS origem_fluxo,
      ex.id::text AS record_id,
      COALESCE(NULLIF(btrim(ex.codigo_expedicao), ''), ex.id::text) AS id_exibido,
      (ex.data::timestamptz) AS operation_at,
      COALESCE(NULLIF(btrim(ex.produto_codigo), ''), NULLIF(btrim(rr.code), ''), '') AS produto_codigo,
      COALESCE(NULLIF(btrim(ex.produto_nome), ''), '') AS produto_nome,
      COALESCE(NULLIF(btrim(ex.cliente_nome), ''), '') AS cliente,
      COALESCE(ex.volume_total, 0)::numeric AS volume,
      COALESCE(ex.volume_total, 0)::numeric AS volume_total,
      ex.massa_total::numeric AS massa_total,
      NULLIF(btrim(COALESCE(ex.densidade::text, '')), '') AS densidade,
      painel_quitacao_ot_as_array(ex.operadores) AS operadores,
      painel_quitacao_ot_as_array(ex.origens) AS origens_json,
      painel_quitacao_ot_as_array(ex.destinos) AS destinos_json,
      COALESCE(NULLIF(btrim(ex.lote), ''), '') AS lote_text,
      COALESCE(
        (
          SELECT string_agg(
            DISTINCT NULLIF(btrim(COALESCE(o.elem->>'container_number', o.elem->>'barril_number')), ''),
            ' '
          )
          FROM jsonb_array_elements(painel_quitacao_ot_as_array(ex.origens)) o(elem)
        ),
        ''
      ) AS tanque_origem_text,
      COALESCE(NULLIF(btrim(ex.placa), ''), NULLIF(btrim(ex.barril), ''), '') AS tanque_destino_text,
      NULLIF(btrim(ex.tipo_embalagem), '') AS packaging_type,
      NULL::text AS packaging_info,
      NULL::text AS status_text,
      NULL::jsonb AS raw_materials_used,
      false AS fractional_supply,
      NULL::text AS complement_status,
      NULL::numeric AS volume_apontado,
      NULL::numeric AS volume_pendente,
      false AS produto_filtrado
    FROM public."01_expedicao" ex
    LEFT JOIN LATERAL (
      SELECT r.code
      FROM public."01_receitas" r
      WHERE lower(btrim(r.product_name)) = lower(btrim(COALESCE(ex.produto_nome, '')))
      ORDER BY r.revision_number DESC NULLS LAST, r.created_date DESC NULLS LAST
      LIMIT 1
    ) rr ON true
    WHERE ex.validacao = 'VALIDADO'
      AND (v_from_ts IS NULL OR ex.data >= p_date_from)
      AND (v_to_ts IS NULL OR ex.data <= p_date_to)

    UNION ALL

    -- 3) Produções finalizadas (01_lista_producoes)
    SELECT
      'producao'::text AS origem_fluxo,
      p.id::text AS record_id,
      COALESCE(NULLIF(btrim(p.op_number), ''), p.id::text) AS id_exibido,
      COALESCE(p.end_time, p.date, p.updated_date, p.created_date) AS operation_at,
      COALESCE(NULLIF(btrim(r.code), ''), '') AS produto_codigo,
      COALESCE(NULLIF(btrim(p.product), ''), '') AS produto_nome,
      COALESCE(NULLIF(btrim(p.client), ''), '') AS cliente,
      CASE
        WHEN COALESCE(p.fractional_supply, false)
          AND COALESCE(p.complement_status, '') = 'Pendente'
          AND COALESCE(p.volume_pendente, 0) > 0.001
          AND COALESCE(p.volume_apontado, 0) > 0
        THEN p.volume_apontado::numeric
        ELSE COALESCE(p.volume, 0)::numeric
      END AS volume,
      NULL::numeric AS volume_total,
      NULL::numeric AS massa_total,
      NULL::text AS densidade,
      CASE
        WHEN NULLIF(btrim(p.operator), '') IS NULL THEN '[]'::jsonb
        ELSE jsonb_build_array(btrim(p.operator))
      END AS operadores,
      '[]'::jsonb AS origens_json,
      '[]'::jsonb AS destinos_json,
      COALESCE(NULLIF(btrim(p.lot), ''), '') AS lote_text,
      COALESCE(
        (
          SELECT string_agg(DISTINCT NULLIF(btrim(COALESCE(c.placa, c.barril)), ''), ' ')
          FROM public."01_vasilhames" c
          WHERE c.production_id = p.id::text
             OR (p.op_number IS NOT NULL AND c.numero_op = p.op_number)
        ),
        ''
      ) AS tanque_origem_text,
      ''::text AS tanque_destino_text,
      NULLIF(btrim(p.packaging_type), '') AS packaging_type,
      NULLIF(btrim(p.packaging_info), '') AS packaging_info,
      p.status AS status_text,
      CASE
        WHEN jsonb_array_length(painel_quitacao_ot_as_array(p.raw_materials_used)) > 0
        THEN '[{"present":true}]'::jsonb
        ELSE '[]'::jsonb
      END AS raw_materials_used,
      COALESCE(p.fractional_supply, false) AS fractional_supply,
      NULLIF(btrim(p.complement_status), '') AS complement_status,
      p.volume_apontado::numeric AS volume_apontado,
      p.volume_pendente::numeric AS volume_pendente,
      false AS produto_filtrado
    FROM public."01_lista_producoes" p
    LEFT JOIN public."01_receitas" r ON r.id = p.recipe_id
    WHERE p.status = 'Finalizado'
      AND (p.op_number IS NULL OR p.op_number NOT LIKE 'TB%')
      AND (v_from_ts IS NULL OR COALESCE(p.end_time, p.date, p.updated_date, p.created_date) >= v_from_ts)
      AND (v_to_ts IS NULL OR COALESCE(p.end_time, p.date, p.updated_date, p.created_date) <= v_to_ts)
  ),
  filtered AS (
    SELECT *
    FROM raw
    WHERE (v_cliente IS NULL OR lower(cliente) = lower(v_cliente))
      AND (
        v_search IS NULL
        OR produto_codigo ILIKE '%' || v_search || '%'
        OR produto_nome ILIKE '%' || v_search || '%'
        OR lote_text ILIKE '%' || v_search || '%'
        OR tanque_origem_text ILIKE '%' || v_search || '%'
        OR tanque_destino_text ILIKE '%' || v_search || '%'
        OR id_exibido ILIKE '%' || v_search || '%'
      )
  ),
  classified AS (
    SELECT
      f.*,
      CASE
        WHEN f.origem_fluxo = 'producao' THEN 'industrializacao'
        WHEN f.origem_fluxo IN ('transbordo_ind', 'expedicao') THEN 'convencional'
        WHEN EXISTS (
          SELECT 1
          FROM jsonb_array_elements(f.origens_json) o(elem)
          WHERE lower(NULLIF(btrim(COALESCE(o.elem->>'tipo_origem', o.elem->>'tipo')), ''))
                IN ('entrada', 'granel')
             OR NULLIF(btrim(COALESCE(o.elem->>'tipo_origem', o.elem->>'tipo')), '') IS NULL
        )
          AND jsonb_array_length(f.origens_json) > 0
          THEN 'convencional'
        WHEN COALESCE(f.produto_filtrado, false)
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(f.origens_json) o(elem)
            WHERE lower(COALESCE(o.elem->>'tipo_origem', '')) = 'tanka'
          )
          THEN 'filtracao'
        ELSE 'convencional'
      END AS operacao
    FROM filtered f
  ),
  scoped AS (
    SELECT * FROM classified WHERE v_operacao IS NULL OR operacao = v_operacao
  ),
  counted AS (
    SELECT count(*)::bigint AS total FROM scoped
  ),
  totals AS (
    SELECT jsonb_build_object(
      'industrializacao', COALESCE(SUM(volume) FILTER (WHERE operacao = 'industrializacao'), 0),
      'filtracao', COALESCE(SUM(volume) FILTER (WHERE operacao = 'filtracao'), 0),
      'convencional', COALESCE(SUM(volume) FILTER (WHERE operacao = 'convencional'), 0)
    ) AS payload
    FROM classified
  ),
  page AS (
    SELECT s.*
    FROM scoped s
    ORDER BY
      CASE WHEN v_asc THEN s.operation_at END ASC NULLS LAST,
      CASE WHEN NOT v_asc THEN s.operation_at END DESC NULLS LAST,
      s.id_exibido DESC
    OFFSET v_offset
    LIMIT v_size
  )
  SELECT
    (SELECT total FROM counted),
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'origem_fluxo', p.origem_fluxo,
            'record_id', p.record_id,
            'id_exibido', p.id_exibido,
            'operation_at', p.operation_at,
            'produto_codigo', p.produto_codigo,
            'produto_nome', p.produto_nome,
            'cliente', p.cliente,
            'volume', p.volume,
            'volume_total', p.volume_total,
            'massa_total', p.massa_total,
            'densidade', p.densidade,
            'operadores', p.operadores,
            'lote', p.lote_text,
            'origens', p.origens_json,
            'destinos', p.destinos_json,
            'packaging_type', p.packaging_type,
            'packaging_info', p.packaging_info,
            'status', p.status_text,
            'raw_materials_used', p.raw_materials_used,
            'fractional_supply', p.fractional_supply,
            'complement_status', p.complement_status,
            'volume_apontado', p.volume_apontado,
            'volume_pendente', p.volume_pendente,
            'produto_filtrado', p.produto_filtrado
          )
          ORDER BY
            CASE WHEN v_asc THEN p.operation_at END ASC NULLS LAST,
            CASE WHEN NOT v_asc THEN p.operation_at END DESC NULLS LAST,
            p.id_exibido DESC
        )
        FROM page p
      ),
      '[]'::jsonb
    ),
    COALESCE(
      (SELECT payload FROM totals),
      jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0)
    )
  INTO v_total, v_rows, v_totals;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total', v_total,
    'page', v_page,
    'page_size', v_size,
    'totals', COALESCE(v_totals, jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0))
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.painel_quitacao_ot_list(text, text, date, date, integer, integer, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 11. RLS, Policies e Realtime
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = '01_transbordos'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_transbordos";
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = '01_expedicao'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_expedicao";
    END IF;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');
