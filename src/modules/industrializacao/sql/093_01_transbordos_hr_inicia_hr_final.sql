-- =============================================================================
-- 093_01_transbordos_hr_inicia_hr_final.sql
-- Adiciona as colunas hr_inicia e hr_final na tabela public."01_transbordos"
-- e atualiza a RPC persist_transbordo_create para persistir esses campos.
--
-- Nota PostgreSQL: ALTER TABLE ADD COLUMN adiciona colunas ao final da tabela
-- fisicamente (o Postgres não suporta cláusula AFTER <coluna>).
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';

ALTER TABLE public."01_transbordos"
  ADD COLUMN IF NOT EXISTS hr_inicia text,
  ADD COLUMN IF NOT EXISTS hr_final  text;

COMMENT ON COLUMN public."01_transbordos".hr_inicia IS
  'Horário inicial da operação de transbordo/envase (formato HH:MM).';
COMMENT ON COLUMN public."01_transbordos".hr_final IS
  'Horário final da operação de transbordo/envase (formato HH:MM).';

-- Atualiza RPC persist_transbordo_create para incluir hr_inicia e hr_final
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
  v_codigo := NULLIF(btrim(p_payload ->> 'codigo_transbordo'), '');
  IF v_codigo IS NULL THEN
    v_codigo := public.next_codigo_transbordo();
  END IF;

  v_origem := upper(COALESCE(NULLIF(btrim(p_payload ->> 'origem_modulo'), ''), 'TRANSBORDO'));
  IF v_origem NOT IN ('INDUSTRIALIZACAO', 'TRANSBORDO') THEN
    v_origem := 'TRANSBORDO';
  END IF;

  INSERT INTO public."01_transbordos" (
    codigo_transbordo, origem_modulo, data,
    cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo, densidade,
    volume_total, massa_total, operadores, hr_inicia, hr_final, operador_usuario_id, observacoes,
    origens, destinos, validacao, created_by_id, criado_por_nome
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
    NULLIF(btrim(p_payload ->> 'hr_inicia'), ''),
    NULLIF(btrim(p_payload ->> 'hr_final'), ''),
    NULLIF(btrim(p_payload ->> 'operador_usuario_id'), ''),
    NULLIF(p_payload ->> 'observacoes', ''),
    COALESCE(p_payload -> 'origens', '[]'::jsonb),
    COALESCE(p_payload -> 'destinos', '[]'::jsonb),
    CASE WHEN upper(COALESCE(p_payload ->> 'validacao', 'VALIDADO')) = 'PENDENTE' THEN 'PENDENTE' ELSE 'VALIDADO' END,
    NULLIF(btrim(p_payload ->> 'created_by_id'), ''),
    NULLIF(btrim(p_payload ->> 'criado_por_nome'), '')
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.persist_transbordo_create(jsonb) TO anon, authenticated;

COMMIT;
