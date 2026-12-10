-- =============================================================================
-- 087d_corrige_migracao_industrializacao.sql
-- Corrige a migração dos 107 registros de ind_transbordo_ind feita pelo 087a.
--
-- Problema: ind_transbordo_ind guarda origins/destinations como JSON duplamente
-- codificado (jsonb do tipo string contendo o array). A conversão original leu
-- isso como "não é array" e gravou origens/destinos vazios, o que impediu a
-- separação das 72 expedições.
--
-- O que este script faz (transação única; qualquer falha desfaz tudo):
--   1. Verifica que nenhum registro novo depende das linhas a substituir.
--   2. Remove de 01_transbordos SOMENTE as cópias vindas de ind_transbordo_ind.
--   3. Refaz a migração da Industrialização com a conversão corrigida:
--        Transbordo -> 01_transbordos | Expedição -> 01_expedicao
--   4. Confere contagens e conteúdo antes do COMMIT.
--
-- NÃO altera ind_transbordo_ind nem t_transbordos. Não mexe nos 561 registros
-- do módulo Transbordo.
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 1. Guardas
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_refs integer := 0;
  v_n    integer;
BEGIN
  IF to_regclass('public."01_transbordos"') IS NULL OR to_regclass('public."01_expedicao"') IS NULL THEN
    RAISE EXCEPTION '087d: execute primeiro o 087a.';
  END IF;

  -- Registros da Industrialização em 01_transbordos que NÃO vieram do legado
  -- (criados pelo app após a migração) — não podem ser apagados.
  SELECT count(*) INTO v_n
    FROM public."01_transbordos" t
   WHERE t.origem_modulo = 'INDUSTRIALIZACAO'
     AND NOT EXISTS (SELECT 1 FROM public.ind_transbordo_ind i WHERE i.id::text = t.id::text);
  IF v_n > 0 THEN
    RAISE EXCEPTION '087d: existem % transbordos novos da Industrialização criados após a migração. Correção abortada para não perdê-los.', v_n;
  END IF;

  -- Expedições novas criadas após a migração — não podem ser apagadas.
  SELECT count(*) INTO v_n
    FROM public."01_expedicao" e
   WHERE NOT EXISTS (SELECT 1 FROM public.ind_transbordo_ind i
                      WHERE i.id::text = e.id::text OR i.id::text = e.transbordo_id::text);
  IF v_n > 0 THEN
    RAISE EXCEPTION '087d: existem % expedições criadas após a migração. Correção abortada para não perdê-las.', v_n;
  END IF;

  -- Nenhuma tabela pode estar apontando para as cópias que serão substituídas
  IF to_regclass('public."01_vasilhames"') IS NOT NULL THEN
    SELECT count(*) INTO v_n FROM public."01_vasilhames" v
     WHERE v.transbordo_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public."01_transbordos" t
                    WHERE t.origem_modulo = 'INDUSTRIALIZACAO' AND t.id::text = v.transbordo_id::text);
    v_refs := v_refs + v_n;
  END IF;
  IF to_regclass('public."01_estoque_produtos"') IS NOT NULL THEN
    SELECT count(*) INTO v_n FROM public."01_estoque_produtos" e
     WHERE e.transbordo_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public."01_transbordos" t
                    WHERE t.origem_modulo = 'INDUSTRIALIZACAO' AND t.id::text = e.transbordo_id::text);
    v_refs := v_refs + v_n;
  END IF;
  IF to_regclass('public.t_filtracoes') IS NOT NULL THEN
    SELECT count(*) INTO v_n FROM public.t_filtracoes f
     WHERE f.transbordo_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public."01_transbordos" t
                    WHERE t.origem_modulo = 'INDUSTRIALIZACAO' AND t.id::text = f.transbordo_id::text);
    v_refs := v_refs + v_n;
  END IF;
  IF v_refs > 0 THEN
    RAISE EXCEPTION '087d: % registros de outras tabelas apontam para transbordos da Industrialização. Correção abortada.', v_refs;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Helpers temporários (conversão corrigida para JSON duplamente codificado)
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
-- 3. Remover as cópias incorretas (somente as vindas de ind_transbordo_ind)
-- ---------------------------------------------------------------------------
DELETE FROM public."01_expedicao" e
 WHERE EXISTS (SELECT 1 FROM public.ind_transbordo_ind i
                WHERE i.id::text = e.id::text OR i.id::text = e.transbordo_id::text);

DELETE FROM public."01_transbordos" t
 WHERE t.origem_modulo = 'INDUSTRIALIZACAO'
   AND EXISTS (SELECT 1 FROM public.ind_transbordo_ind i WHERE i.id::text = t.id::text);

-- ---------------------------------------------------------------------------
-- 4. Refazer a migração da Industrialização (separação Transbordo x Expedição)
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

-- 4.1 Transbordos da Industrialização -> 01_transbordos
--     Em códigos repetidos (ex.: TB10), mantém o código exato no registro ligado
--     a 01_vasilhames.numero_op; os demais recebem sufixo -2, -3...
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
  END,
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
  ),
  COALESCE(
    (SELECT SUM(COALESCE(pg_temp.safe_numeric(d.elem->>'mass'), pg_temp.safe_numeric(d.elem->>'net_weight'), 0))
       FROM jsonb_array_elements(r.dests_transbordo) d(elem)),
    r.top_mass, 0
  ),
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

-- 4.2 Expedições da Industrialização -> 01_expedicao
--     Códigos repetidos: o mais antigo mantém o código; os demais recebem -2, -3...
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
  CASE WHEN NOT f.has_transbordo AND f.dest_ord = 1 THEN f.id ELSE gen_random_uuid() END,
  CASE WHEN f.code_dup_rank = 1 THEN f.base_exp_code ELSE f.base_exp_code || '-' || f.code_dup_rank::text END,
  CASE WHEN f.has_transbordo THEN f.id ELSE NULL END,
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
  ),
  NULLIF(btrim(COALESCE(f.dest_elem->>'placa', f.dest_elem->>'plate', '')), ''),
  NULLIF(btrim(COALESCE(f.dest_elem->>'barril', '')), ''),
  NULLIF(btrim(COALESCE(f.dest_elem->>'driver', f.top_driver, '')), ''),
  NULLIF(btrim(COALESCE(f.dest_elem->>'packaging_type', f.top_packaging_type, '')), ''),
  pg_temp.safe_numeric(f.dest_elem->>'quantidade_embalagens'),
  pg_temp.safe_numeric(f.dest_elem->>'volume_por_embalagem'),
  COALESCE(lower(f.dest_elem->>'fracionado') IN ('true', 't', '1', 'sim'), false),
  COALESCE(pg_temp.safe_numeric(f.dest_elem->>'volume'), f.top_volume, 0),
  COALESCE(
    pg_temp.safe_numeric(f.dest_elem->>'mass'),
    pg_temp.safe_numeric(f.dest_elem->>'net_weight'),
    f.top_mass, 0
  ),
  pg_temp.safe_numeric(f.dest_elem->>'tare'),
  COALESCE(pg_temp.safe_numeric(f.dest_elem->>'net_weight'), pg_temp.safe_numeric(f.dest_elem->>'mass')),
  pg_temp.safe_numeric(f.dest_elem->>'gross_weight'),
  NULLIF(btrim(COALESCE(f.dest_elem->>'seals', f.top_seals, '')), ''),
  NULLIF(btrim(COALESCE(f.dest_elem->>'sling', f.top_sling, '')), ''),
  NULLIF(btrim(COALESCE(f.dest_elem->>'gps', f.top_gps, '')), ''),
  COALESCE(pg_temp.safe_date(f.dest_elem->>'min_test_date'), f.top_min_test_date),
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
-- 5. Conferência antes do COMMIT (qualquer divergência desfaz tudo)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_legado_ind    integer;
  v_parse_vazio   integer;
  v_esp_tb        integer;
  v_esp_exp       integer;
  v_dst_tb        integer;
  v_dst_exp       integer;
  v_tb_transbordo integer;
  v_tb_sem_dest   integer;
  v_exp_sem_dest  integer;
BEGIN
  SELECT count(*) INTO v_legado_ind FROM public.ind_transbordo_ind;

  SELECT count(*) INTO v_parse_vazio
    FROM _tmp_ind_parsed
   WHERE jsonb_array_length(destinations_json) = 0;

  SELECT count(*) INTO v_esp_tb FROM _tmp_ind_parsed WHERE has_transbordo;
  SELECT count(*) INTO v_esp_exp
    FROM _tmp_ind_parsed t
    LEFT JOIN LATERAL jsonb_array_elements(t.dests_expedicao) d(elem) ON true
   WHERE t.has_expedicao;

  SELECT count(*) INTO v_dst_tb FROM public."01_transbordos" WHERE origem_modulo = 'INDUSTRIALIZACAO';
  SELECT count(*) INTO v_dst_exp FROM public."01_expedicao";
  SELECT count(*) INTO v_tb_transbordo FROM public."01_transbordos" WHERE origem_modulo = 'TRANSBORDO';

  SELECT count(*) INTO v_tb_sem_dest
    FROM public."01_transbordos"
   WHERE origem_modulo = 'INDUSTRIALIZACAO' AND jsonb_array_length(destinos) = 0;
  SELECT count(*) INTO v_exp_sem_dest
    FROM public."01_expedicao"
   WHERE jsonb_array_length(destinos) = 0;

  RAISE NOTICE '087d: legado=% | transbordos Ind=% | expedições=% | sem destino (parse)=%',
    v_legado_ind, v_dst_tb, v_dst_exp, v_parse_vazio;

  IF v_parse_vazio > 0 THEN
    RAISE EXCEPTION '087d: % registros do legado continuam com destinos vazios após a conversão. Correção desfeita.', v_parse_vazio;
  END IF;
  IF v_dst_tb <> v_esp_tb THEN
    RAISE EXCEPTION '087d: transbordos da Industrialização: esperado %, gravado %.', v_esp_tb, v_dst_tb;
  END IF;
  IF v_dst_exp <> v_esp_exp THEN
    RAISE EXCEPTION '087d: expedições: esperado %, gravado %.', v_esp_exp, v_dst_exp;
  END IF;
  IF v_dst_tb + v_dst_exp < v_legado_ind THEN
    RAISE EXCEPTION '087d: registros perdidos: legado %, migrado %.', v_legado_ind, v_dst_tb + v_dst_exp;
  END IF;
  IF v_tb_sem_dest > 0 OR v_exp_sem_dest > 0 THEN
    RAISE EXCEPTION '087d: registros gravados sem destino (transbordos %, expedições %).', v_tb_sem_dest, v_exp_sem_dest;
  END IF;
  IF v_tb_transbordo <> (SELECT count(*) FROM public.t_transbordos) THEN
    RAISE EXCEPTION '087d: os registros do módulo Transbordo foram afetados (%). Correção desfeita.', v_tb_transbordo;
  END IF;
END $$;

COMMIT;

SELECT pg_notify('pgrst', 'reload schema');

-- ---------------------------------------------------------------------------
-- 6. Resultado (esperado: TRANSBORDO 561, INDUSTRIALIZACAO 35, EXPEDICAO 72,
--    e zero registros sem origens/destinos)
-- ---------------------------------------------------------------------------
SELECT 'TRANSBORDO' AS grupo,
       count(*) AS registros,
       count(*) FILTER (WHERE jsonb_array_length(origens) = 0)  AS sem_origens,
       count(*) FILTER (WHERE jsonb_array_length(destinos) = 0) AS sem_destinos
  FROM public."01_transbordos" WHERE origem_modulo = 'TRANSBORDO'
UNION ALL
SELECT 'INDUSTRIALIZACAO', count(*),
       count(*) FILTER (WHERE jsonb_array_length(origens) = 0),
       count(*) FILTER (WHERE jsonb_array_length(destinos) = 0)
  FROM public."01_transbordos" WHERE origem_modulo = 'INDUSTRIALIZACAO'
UNION ALL
SELECT 'EXPEDICAO', count(*),
       count(*) FILTER (WHERE jsonb_array_length(origens) = 0),
       count(*) FILTER (WHERE jsonb_array_length(destinos) = 0)
  FROM public."01_expedicao";
