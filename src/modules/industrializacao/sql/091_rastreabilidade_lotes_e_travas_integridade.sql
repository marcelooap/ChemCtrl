-- =============================================================================
-- 091_rastreabilidade_lotes_e_travas_integridade.sql
-- Correções AUD-CRIT-05, AUD-CRIT-07, AUD-CRIT-08, AUD-HIGH-02:
-- 1. Cria tabela public."01_vasilhames_lote_historico" e trigger automático para
--    registrar toda alteração de lote em 01_vasilhames (cabeçalho ou composição).
-- 2. Bloqueia exclusão física (DELETE) de 01_vasilhames referenciados em
--    public.t_saidas ou public."01_expedicao" (evita novos órfãos AUD-HIGH-02).
-- 3. Impede dupla expedição fiscal do mesmo vasilhame_id em public.t_saidas
--    (evita novas duplicidades AUD-CRIT-08).
--
-- Idempotente. Execução transacional.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tabela de histórico imutável de alterações de lote em 01_vasilhames
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public."01_vasilhames_lote_historico" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vasilhame_id uuid NOT NULL REFERENCES public."01_vasilhames"(id) ON DELETE CASCADE,
  id_registro bigint,
  placa text,
  origem_modulo text,
  origem_estoque_id text,
  lote_anterior text,
  lote_novo text,
  composicao_anterior jsonb,
  composicao_nova jsonb,
  alterado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vlh_vasilhame_id
  ON public."01_vasilhames_lote_historico" (vasilhame_id, alterado_em DESC);

ALTER TABLE public."01_vasilhames_lote_historico" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_session_01_vasilhames_lote_historico" ON public."01_vasilhames_lote_historico";
CREATE POLICY "rls_session_01_vasilhames_lote_historico"
  ON public."01_vasilhames_lote_historico"
  FOR ALL
  TO anon, authenticated
  USING (
    CASE
      WHEN to_regprocedure('public.has_valid_app_session()') IS NOT NULL
        THEN public.has_valid_app_session()
      ELSE true
    END
  )
  WITH CHECK (
    CASE
      WHEN to_regprocedure('public.has_valid_app_session()') IS NOT NULL
        THEN public.has_valid_app_session()
      ELSE true
    END
  );

CREATE OR REPLACE FUNCTION public.trg_fn_01_vasilhames_audit_lote()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_lote text := coalesce(trim(OLD.lote), '');
  v_new_lote text := coalesce(trim(NEW.lote), '');
  v_comp_changed boolean := (OLD.composicao IS DISTINCT FROM NEW.composicao);
BEGIN
  IF v_old_lote <> v_new_lote OR (
    v_comp_changed AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(NEW.composicao, '[]'::jsonb)) n
      WHERE (n->>'lote_manual')::boolean IS TRUE
    )
  ) THEN
    INSERT INTO public."01_vasilhames_lote_historico" (
      vasilhame_id,
      id_registro,
      placa,
      origem_modulo,
      origem_estoque_id,
      lote_anterior,
      lote_novo,
      composicao_anterior,
      composicao_nova
    ) VALUES (
      NEW.id,
      NEW.id_registro,
      NEW.placa,
      NEW.origem,
      coalesce(NEW.composicao->0->>'origem_estoque_id', NEW.composicao->0->>'estoque_id'),
      nullif(v_old_lote, ''),
      nullif(v_new_lote, ''),
      OLD.composicao,
      NEW.composicao
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_vasilhames_audit_lote ON public."01_vasilhames";
CREATE TRIGGER trg_01_vasilhames_audit_lote
  AFTER UPDATE OF lote, composicao ON public."01_vasilhames"
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_01_vasilhames_audit_lote();

-- ---------------------------------------------------------------------------
-- 2. Proteção contra DELETE físico de vasilhame referenciado em saídas/expedição
--    01_expedicao não tem coluna vasilhame_id: o vínculo fica em origens/destinos
--    (container_id, tanka_id, vasilhame_id, vasilhame_existente_id).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_01_vasilhames_prevent_orphan_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expedicao text;
BEGIN
  SELECT coalesce(nullif(btrim(e.codigo_expedicao), ''), e.id::text)
    INTO v_expedicao
  FROM public."01_expedicao" e
  WHERE nullif(btrim(to_jsonb(e) ->> 'vasilhame_id'), '') = OLD.id::text
     OR EXISTS (
       SELECT 1
       FROM jsonb_array_elements(
         CASE
           WHEN jsonb_typeof(coalesce(e.origens, '[]'::jsonb)) = 'array'
             THEN coalesce(e.origens, '[]'::jsonb)
           ELSE '[]'::jsonb
         END
       ) o
       WHERE nullif(btrim(o ->> 'container_id'), '') = OLD.id::text
          OR nullif(btrim(o ->> 'vasilhame_id'), '') = OLD.id::text
          OR nullif(btrim(o ->> 'tanka_id'), '') = OLD.id::text
          OR nullif(btrim(o ->> 'vasilhame_existente_id'), '') = OLD.id::text
     )
     OR EXISTS (
       SELECT 1
       FROM jsonb_array_elements(
         CASE
           WHEN jsonb_typeof(coalesce(e.destinos, '[]'::jsonb)) = 'array'
             THEN coalesce(e.destinos, '[]'::jsonb)
           ELSE '[]'::jsonb
         END
       ) d
       WHERE nullif(btrim(d ->> 'container_id'), '') = OLD.id::text
          OR nullif(btrim(d ->> 'vasilhame_id'), '') = OLD.id::text
          OR nullif(btrim(d ->> 'tanka_id'), '') = OLD.id::text
          OR nullif(btrim(d ->> 'vasilhame_existente_id'), '') = OLD.id::text
     )
  LIMIT 1;

  IF v_expedicao IS NOT NULL THEN
    RAISE EXCEPTION 'Exclusão bloqueada: vasilhame % (%) está referenciado na expedição %.', OLD.id, OLD.placa, v_expedicao
      USING ERRCODE = '23503';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.t_saidas s,
         LATERAL jsonb_array_elements(coalesce(s.itens, '[]'::jsonb)) it
    WHERE s.status <> 'cancelado'
      AND nullif(trim(it->>'vasilhame_id'), '') = OLD.id::text
  ) THEN
    RAISE EXCEPTION 'Exclusão bloqueada: vasilhame % (%) está referenciado em t_saidas.', OLD.id, OLD.placa
      USING ERRCODE = '23503';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_vasilhames_prevent_orphan_delete ON public."01_vasilhames";
CREATE TRIGGER trg_01_vasilhames_prevent_orphan_delete
  BEFORE DELETE ON public."01_vasilhames"
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_01_vasilhames_prevent_orphan_delete();

-- ---------------------------------------------------------------------------
-- 3. Proteção contra dupla expedição fiscal do mesmo vasilhame_id em t_saidas
-- ---------------------------------------------------------------------------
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

DROP TRIGGER IF EXISTS trg_t_saidas_prevent_duplicate_vasilhame ON public.t_saidas;
CREATE TRIGGER trg_t_saidas_prevent_duplicate_vasilhame
  BEFORE INSERT OR UPDATE OF status, enviado_ao_fiscal, itens ON public.t_saidas
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_t_saidas_prevent_duplicate_vasilhame();

COMMIT;
