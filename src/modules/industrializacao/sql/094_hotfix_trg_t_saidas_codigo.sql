-- =============================================================================
-- 094_hotfix_trg_t_saidas_codigo.sql
-- Corrige referência à coluna inexistente `s.codigo_saida` na função de trigger
-- `trg_fn_t_saidas_prevent_duplicate_vasilhame` (a coluna correta em `t_saidas`
-- é `codigo`).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_t_saidas_prevent_duplicate_vasilhame()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dup record;
BEGIN
  -- Só valida quando a saída está ativa e enviada ao fiscal
  IF NEW.status = 'cancelado' OR NOT (coalesce(NEW.enviado_ao_fiscal, false) OR NEW.status = 'enviado_fiscal') THEN
    RETURN NEW;
  END IF;

  SELECT
    it->>'vasilhame_id' AS vas_id,
    s.codigo AS outra_saida
  INTO v_dup
  FROM jsonb_array_elements(coalesce(NEW.itens, '[]'::jsonb)) it
  JOIN public.t_saidas s
    ON s.id <> NEW.id
   AND s.status <> 'cancelado'
   AND (coalesce(s.enviado_ao_fiscal, false) OR s.status = 'enviado_fiscal')
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(s.itens, '[]'::jsonb)) sit
  WHERE coalesce((it->>'tanque_vazio')::boolean, false) IS FALSE
    AND coalesce((sit->>'tanque_vazio')::boolean, false) IS FALSE
    AND nullif(trim(it->>'vasilhame_id'), '') IS NOT NULL
    AND nullif(trim(it->>'vasilhame_id'), '') = nullif(trim(sit->>'vasilhame_id'), '')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Vasilhame % já foi expedido fiscalmente na saída %.', v_dup.vas_id, v_dup.outra_saida
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;
