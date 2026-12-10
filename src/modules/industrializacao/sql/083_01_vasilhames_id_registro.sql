-- =============================================================================
-- 083_01_vasilhames_id_registro.sql
-- Unifica as colunas `codigo` e `registration_id` em uma única coluna sequencial
-- `id_registro` (1, 2, 3, ...) única para cada linha de public."01_vasilhames".
--
-- Passos (transacional e idempotente):
--   1. Preserva qualquer valor de `codigo` em `numero_op` caso `numero_op` esteja nulo.
--   2. Cria a sequence `seq_01_vasilhames_id_registro` e a coluna `id_registro` (bigint).
--   3. Numera todas as linhas existentes de 1..N em ordem cronológica (created_at, id).
--   4. Define NOT NULL, DEFAULT nextval(...) e índice UNIQUE em `id_registro`.
--   5. Remove as colunas redundantes `codigo` e `registration_id`.
--   6. Notifica PostgREST para recarregar o schema.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NULL THEN
    RAISE EXCEPTION '083: tabela public."01_vasilhames" não encontrada.';
  END IF;
END $$;

-- 1. Garantir que nenhum valor de `codigo` se perca antes da remoção
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = '01_vasilhames'
       AND column_name = 'codigo'
  ) THEN
    UPDATE public."01_vasilhames"
       SET numero_op = codigo
     WHERE numero_op IS NULL
       AND NULLIF(btrim(codigo), '') IS NOT NULL;
  END IF;
END $$;

-- 2. Criar sequence e coluna id_registro
CREATE SEQUENCE IF NOT EXISTS public.seq_01_vasilhames_id_registro
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

ALTER TABLE public."01_vasilhames"
  ADD COLUMN IF NOT EXISTS id_registro bigint;

-- 3. Preencher sequencialmente (1, 2, 3, ...) em ordem cronológica
WITH numbered AS (
  SELECT
    id,
    ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS seq_num
  FROM public."01_vasilhames"
)
UPDATE public."01_vasilhames" v
   SET id_registro = n.seq_num
  FROM numbered n
 WHERE v.id = n.id
   AND v.id_registro IS NULL;

-- 4. Ajustar sequence para o próximo número disponível, NOT NULL, DEFAULT e UNIQUE
SELECT setval(
  'public.seq_01_vasilhames_id_registro',
  COALESCE((SELECT MAX(id_registro) FROM public."01_vasilhames"), 0),
  true
);

ALTER SEQUENCE public.seq_01_vasilhames_id_registro
  OWNED BY public."01_vasilhames".id_registro;

ALTER TABLE public."01_vasilhames"
  ALTER COLUMN id_registro SET DEFAULT nextval('public.seq_01_vasilhames_id_registro'),
  ALTER COLUMN id_registro SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_01_vasilhames_id_registro
  ON public."01_vasilhames" (id_registro);

COMMENT ON COLUMN public."01_vasilhames".id_registro IS
  'Número sequencial único (1, 2, 3, ...) por registro de vasilhame. Substitui codigo e registration_id.';

-- 5. Remover colunas redundantes
ALTER TABLE public."01_vasilhames"
  DROP COLUMN IF EXISTS codigo,
  DROP COLUMN IF EXISTS registration_id;

-- 6. Recarregar schema do PostgREST
NOTIFY pgrst, 'reload schema';

COMMIT;
