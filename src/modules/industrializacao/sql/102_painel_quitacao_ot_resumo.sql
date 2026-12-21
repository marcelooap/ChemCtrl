-- =============================================================================
-- 102_painel_quitacao_ot_resumo.sql
-- Reg. Operações: totais de volume e tempo do conjunto filtrado (rodapé).
-- Execute depois de 101_painel_quitacao_ot_tempo.sql.
-- Idempotente.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.painel_quitacao_ot_tempo_minutos(
  p_origem text,
  p_hr_inicia text,
  p_hr_final text,
  p_start timestamptz,
  p_end timestamptz
)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_origem text := lower(btrim(COALESCE(p_origem, '')));
  v_ini text;
  v_fim text;
  v_start_min integer;
  v_end_min integer;
  v_diff integer;
BEGIN
  IF v_origem = 'producao' THEN
    IF p_start IS NULL OR p_end IS NULL OR p_end < p_start THEN
      RETURN 0;
    END IF;
    RETURN (
      floor(extract(epoch FROM p_end) / 60)
      - floor(extract(epoch FROM p_start) / 60)
    )::integer;
  END IF;

  IF v_origem NOT IN ('transbordo', 'transbordo_ind') THEN
    RETURN 0;
  END IF;

  v_ini := substring(btrim(COALESCE(p_hr_inicia, '')) FROM '^([0-9]{1,2}:[0-9]{2})');
  v_fim := substring(btrim(COALESCE(p_hr_final, '')) FROM '^([0-9]{1,2}:[0-9]{2})');
  IF v_ini IS NULL OR v_fim IS NULL THEN
    RETURN 0;
  END IF;

  BEGIN
    v_start_min := split_part(v_ini, ':', 1)::integer * 60 + split_part(v_ini, ':', 2)::integer;
    v_end_min := split_part(v_fim, ':', 1)::integer * 60 + split_part(v_fim, ':', 2)::integer;
  EXCEPTION WHEN others THEN
    RETURN 0;
  END;

  IF v_start_min < 0 OR v_start_min > 1439 OR v_end_min < 0 OR v_end_min > 1439 THEN
    RETURN 0;
  END IF;

  v_diff := CASE
    WHEN v_end_min >= v_start_min THEN v_end_min - v_start_min
    ELSE v_end_min + 1440 - v_start_min
  END;
  RETURN v_diff;
END;
$$;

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
  v_totals jsonb := jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0, 'volume', 0, 'tempo_minutos', 0);
BEGIN
  IF v_operacao IS NOT NULL
    AND v_operacao NOT IN ('industrializacao', 'filtracao', 'convencional') THEN
    v_operacao := NULL;
  END IF;

  v_offset := (v_page - 1) * v_size;

  WITH raw AS (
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
      COALESCE(cp.filtrado, false) AS produto_filtrado,
      NULLIF(btrim(COALESCE(t.hr_inicia, '')), '') AS hr_inicia,
      NULLIF(btrim(COALESCE(t.hr_final, '')), '') AS hr_final,
      NULL::timestamptz AS start_time,
      NULL::timestamptz AS end_time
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
      false AS produto_filtrado,
      NULL::text AS hr_inicia,
      NULL::text AS hr_final,
      NULL::timestamptz AS start_time,
      NULL::timestamptz AS end_time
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
      false AS produto_filtrado,
      NULL::text AS hr_inicia,
      NULL::text AS hr_final,
      p.start_time AS start_time,
      p.end_time AS end_time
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
  resumo AS (
    SELECT jsonb_build_object(
      'volume', COALESCE(SUM(volume), 0),
      'tempo_minutos', COALESCE(SUM(public.painel_quitacao_ot_tempo_minutos(
        origem_fluxo, hr_inicia, hr_final, start_time, end_time
      )), 0)
    ) AS payload
    FROM scoped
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
            'produto_filtrado', p.produto_filtrado,
            'hr_inicia', p.hr_inicia,
            'hr_final', p.hr_final,
            'start_time', p.start_time,
            'end_time', p.end_time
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
      jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0, 'volume', 0, 'tempo_minutos', 0)
    ) || COALESCE(
      (SELECT payload FROM resumo),
      jsonb_build_object('volume', 0, 'tempo_minutos', 0)
    )
  INTO v_total, v_rows, v_totals;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total', v_total,
    'page', v_page,
    'page_size', v_size,
    'totals', COALESCE(v_totals, jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0, 'volume', 0, 'tempo_minutos', 0))
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.painel_quitacao_ot_tempo_minutos(text, text, text, timestamptz, timestamptz)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.painel_quitacao_ot_list(text, text, date, date, integer, integer, text, text)
  TO anon, authenticated;

SELECT pg_notify('pgrst', 'reload schema');
