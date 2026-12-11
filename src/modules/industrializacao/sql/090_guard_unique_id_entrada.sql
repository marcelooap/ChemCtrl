-- =============================================================================
-- 090_guard_unique_id_entrada.sql
-- Garante unicidade de `id_entrada` entre entradas distintas em
-- `public."01_estoque_produtos"` (várias linhas do MESMO `legacy_entrada_id`
-- continuam podendo compartilhar o mesmo `id_entrada`, mas entradas distintas
-- jamais podem receber o mesmo código E###).
--
-- Também endurece `next_entrada_id()` para nunca retornar um código já em uso
-- mesmo que `entrada_global_seq` fique dessincronizada.
--
-- Aplicar no SQL Editor do Supabase. Idempotente.
-- =============================================================================

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.entrada_global_seq AS bigint START WITH 1;

-- 1) Sincroniza a sequence com o maior código E### existente em 01_estoque_produtos
DO $$
DECLARE
  v_max bigint;
BEGIN
  SELECT COALESCE(
    MAX((regexp_match(upper(btrim(id_entrada)), '^E([0-9]+)$'))[1]::bigint),
    0
  )
  INTO v_max
  FROM public."01_estoque_produtos"
  WHERE id_entrada ~* '^E[0-9]+$';

  IF v_max <= 0 THEN
    PERFORM setval('public.entrada_global_seq', 1, false);
  ELSE
    PERFORM setval('public.entrada_global_seq', v_max, true);
  END IF;
END $$;

-- 2) Endurece next_entrada_id() para pular qualquer código já existente
CREATE OR REPLACE FUNCTION public.next_entrada_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_attempts int := 0;
BEGIN
  LOOP
    v_attempts := v_attempts + 1;
    v_code := 'E' || nextval('public.entrada_global_seq')::text;

    IF NOT EXISTS (
      SELECT 1
      FROM public."01_estoque_produtos"
      WHERE upper(btrim(id_entrada)) = v_code
    ) THEN
      RETURN v_code;
    END IF;

    IF v_attempts >= 50 THEN
      RAISE EXCEPTION 'Não foi possível alocar um id_entrada único após % tentativas.', v_attempts;
    END IF;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.next_entrada_id() TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.entrada_global_seq TO anon, authenticated;

-- 3) Trigger BEFORE INSERT/UPDATE impedindo colisão de id_entrada entre
--    legacy_entrada_id distintos (com advisory lock por código para concorrência)
CREATE OR REPLACE FUNCTION public.ep_guard_unique_id_entrada()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_code text;
  v_conflict boolean;
BEGIN
  v_code := upper(btrim(COALESCE(NEW.id_entrada, '')));
  IF v_code = '' THEN
    NEW.id_entrada := public.next_entrada_id();
    RETURN NEW;
  END IF;

  NEW.id_entrada := v_code;

  -- Serializa escritas concorrentes que tentam usar o mesmo id_entrada
  PERFORM pg_advisory_xact_lock(hashtext('01_estoque_produtos:id_entrada:' || v_code));

  SELECT EXISTS (
    SELECT 1
    FROM public."01_estoque_produtos" ep
    WHERE upper(btrim(ep.id_entrada)) = v_code
      AND (TG_OP = 'INSERT' OR ep.id <> NEW.id)
      AND (
        NEW.legacy_entrada_id IS NULL
        OR ep.legacy_entrada_id IS NULL
        OR ep.legacy_entrada_id <> NEW.legacy_entrada_id
      )
  ) INTO v_conflict;

  IF v_conflict THEN
    IF TG_OP = 'INSERT' THEN
      -- Se uma nova entrada tentar colidir com código já pertencente a outra,
      -- realoca automaticamente o próximo código livre.
      NEW.id_entrada := public.next_entrada_id();
    ELSE
      RAISE EXCEPTION 'id_entrada % já pertence a outra entrada em 01_estoque_produtos.', v_code
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ep_guard_unique_id_entrada ON public."01_estoque_produtos";
CREATE TRIGGER trg_ep_guard_unique_id_entrada
  BEFORE INSERT OR UPDATE OF id_entrada, legacy_entrada_id
  ON public."01_estoque_produtos"
  FOR EACH ROW
  EXECUTE FUNCTION public.ep_guard_unique_id_entrada();

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
