-- =============================================================================
-- 087f_realinha_numero_op_transbordo_desambiguado.sql
-- Realinha 01_vasilhames.numero_op dos destinos de transbordos da Industrialização
-- cujo código histórico foi desambiguado (ex.: TB10 -> TB10-2).
-- Idempotente: só atualiza quando a placa/barril/produto e a data identificam
-- um único transbordo da mesma família de código.
-- =============================================================================

WITH destinos AS (
  SELECT
    t.id AS transbordo_id,
    t.codigo_transbordo,
    regexp_replace(upper(btrim(t.codigo_transbordo)), '-[0-9]+$', '') AS familia,
    lower(btrim(COALESCE(t.produto_nome, ''))) AS produto,
    t.data,
    lower(btrim(COALESCE(d.elem->>'placa', d.elem->>'plate', d.elem->>'container_number', ''))) AS placa,
    lower(btrim(COALESCE(d.elem->>'barril', d.elem->>'barril_number', ''))) AS barril
  FROM public."01_transbordos" t
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(t.destinos) = 'array' THEN t.destinos
      ELSE '[]'::jsonb
    END
  ) AS d(elem)
  WHERE t.origem_modulo = 'INDUSTRIALIZACAO'
    AND t.codigo_transbordo ~ '^TB[0-9]+-[0-9]+$'
),
candidatos AS (
  SELECT
    v.id AS vasilhame_id,
    d.codigo_transbordo,
    COUNT(*) OVER (PARTITION BY v.id) AS matches
  FROM public."01_vasilhames" v
  JOIN destinos d
    ON lower(btrim(COALESCE(v.placa, ''))) = d.placa
   AND lower(btrim(COALESCE(v.barril, ''))) = d.barril
   AND (
     d.produto = ''
     OR lower(btrim(COALESCE(v.produto_nome, ''))) = d.produto
   )
  WHERE v.origem = 'INDUSTRIALIZACAO'
    AND d.placa <> ''
    AND regexp_replace(upper(btrim(COALESCE(v.numero_op, ''))), '-[0-9]+$', '') = d.familia
    AND upper(btrim(COALESCE(v.numero_op, ''))) <> upper(d.codigo_transbordo)
    AND (
      v.created_at IS NULL
      OR d.data IS NULL
      OR abs(v.created_at::date - d.data) <= 2
    )
)
UPDATE public."01_vasilhames" v
   SET numero_op = c.codigo_transbordo,
       updated_at = now()
  FROM candidatos c
 WHERE v.id = c.vasilhame_id
   AND c.matches = 1;
