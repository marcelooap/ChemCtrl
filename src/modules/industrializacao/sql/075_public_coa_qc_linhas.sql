-- =============================================================================
-- 075 — Consulta pública: remonta ensaios do CQ a partir das linhas (053)
-- =============================================================================
-- Restaura get_public_coa_data / has_coa após migrations intermediárias terem
-- voltado ao modelo legado (1 row + results jsonb). Garante lotes já em estoque
-- (pós-053, 1 linha por análise) na tela pública do QR.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION get_public_lot_info(p_token text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH guard AS (SELECT enforce_public_rate_limit('get_public_lot_info'))
  SELECT jsonb_build_object(
    'product', p.product,
    'client', p.client,
    'lot', p.lot,
    'mfg_date', p.end_time,
    'expiry_date', CASE
      WHEN p.end_time IS NOT NULL AND v.validity_days IS NOT NULL
      THEN (p.end_time::date + (v.validity_days || ' day')::interval)::text
      ELSE NULL
    END,
    'status', p.status,
    'op_number', p.op_number,
    'has_coa', EXISTS(
      SELECT 1 FROM resultados_cq qr
      WHERE qr.production_id = p.id
        AND (
          nullif(btrim(coalesce(qr.result, '')), '') IS NOT NULL
          OR nullif(btrim(coalesce(qr.analysis_name, '')), '') IS NOT NULL
          OR (
            qr.results IS NOT NULL
            AND qr.results::text NOT IN ('[]', 'null', '')
          )
        )
    ),
    'has_sds', EXISTS(
      SELECT 1 FROM resolve_recipe_fds_for_production(p.id)
    )
  )
  FROM guard, ind_lista_producoes p
  LEFT JOIN LATERAL (
    SELECT ind_resolve_validity_days(p.product, p.client) AS validity_days
  ) v ON true
  WHERE p.public_token = p_token
    AND p.status != 'Cancelado';
$$;

CREATE OR REPLACE FUNCTION get_public_coa_data(p_token text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH guard AS (SELECT enforce_public_rate_limit('get_public_coa_data')),
  prod AS (
    SELECT p.*
    FROM guard
    CROSS JOIN ind_lista_producoes p
    WHERE p.public_token = p_token
      AND p.status != 'Cancelado'
    LIMIT 1
  ),
  chosen AS (
    SELECT qr.resultado_id, qr.id AS row_id
    FROM resultados_cq qr
    JOIN prod p ON p.id = qr.production_id
    ORDER BY qr.updated_date DESC NULLS LAST, qr.created_date DESC NULLS LAST, COALESCE(qr.linha_ordem, 1) ASC
    LIMIT 1
  ),
  lines AS (
    SELECT qr.*
    FROM resultados_cq qr
    JOIN chosen c ON (
      (c.resultado_id IS NOT NULL AND qr.resultado_id = c.resultado_id)
      OR (c.resultado_id IS NULL AND qr.id = c.row_id)
    )
  ),
  anchor AS (
    SELECT * FROM lines
    ORDER BY COALESCE(linha_ordem, 1) ASC, created_date ASC NULLS LAST
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'result', jsonb_build_object(
      'product', a.product,
      'lot', a.lot,
      'client', a.client,
      'op_number', a.op_number,
      'status', a.status,
      'observations', a.observations,
      'results', COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'analysis_name', l.analysis_name,
              'methodology', l.methodology,
              'specification', l.specification,
              'unit', l.unit,
              'min_limit', l.min_limit,
              'max_limit', l.max_limit,
              'result', l.result,
              'status', l.analysis_status
            )
            ORDER BY COALESCE(l.linha_ordem, 1)
          )
          FROM lines l
          WHERE nullif(btrim(coalesce(l.analysis_name, '')), '') IS NOT NULL
             OR nullif(btrim(coalesce(l.result, '')), '') IS NOT NULL
             OR nullif(btrim(coalesce(l.specification, '')), '') IS NOT NULL
        ),
        public.resultados_cq_parse_results(a.results)
      ),
      'sample_photo_url', null::text
    ),
    'production', jsonb_build_object(
      'end_time', p.end_time,
      'mass', p.mass,
      'client_order', p.client_order
    ),
    'containers', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
        'container_number', c.container_number,
        'barril_number', c.barril_number,
        'volume', c.volume
      ))
      FROM ind_lista_vasilhames c WHERE c.op_number = p.op_number),
      '[]'::jsonb
    ),
    'recipe', jsonb_build_object(
      'validity_days', ind_resolve_validity_days(
        COALESCE(a.product, p.product),
        COALESCE(a.client, p.client)
      )
    )
  )
  FROM anchor a
  JOIN prod p ON true;
$$;

GRANT EXECUTE ON FUNCTION get_public_lot_info(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION get_public_coa_data(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
