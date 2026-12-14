-- =============================================================================
-- 097_hotfix_trg_vasilhames_expedicao.sql
-- Corrige trg_fn_01_vasilhames_prevent_orphan_delete (091).
--
-- O DELETE em 01_vasilhames (regravação ao validar transbordo) falhava com:
--   column e.vasilhame_id does not exist
-- public."01_expedicao" não possui vasilhame_id. O vínculo do tanque fica em
-- origens/destinos (container_id, tanka_id, vasilhame_id, vasilhame_existente_id).
-- to_jsonb(e)->>'vasilhame_id' cobre a coluna caso ela exista no futuro,
-- sem quebrar o trigger quando ela não existe.
-- =============================================================================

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
