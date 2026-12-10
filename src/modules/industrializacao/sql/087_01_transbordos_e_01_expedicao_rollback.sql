-- =============================================================================
-- 087_01_transbordos_e_01_expedicao_rollback.sql
-- Rollback seguro da migration 087_01_transbordos_e_01_expedicao.sql.
-- Restaura as FKs para public.t_transbordos e remove apenas as novas tabelas
-- 01_expedicao / 01_transbordos e sequências criadas pela 087.
-- As tabelas legadas (t_transbordos e ind_transbordo_ind) permanecem intactas.
--
-- ATENÇÃO: NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA.
-- =============================================================================

BEGIN;

-- 1. Restaurar FKs apontando novamente para public.t_transbordos(id)
DO $$
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NOT NULL THEN
    ALTER TABLE public."01_vasilhames"
      DROP CONSTRAINT IF EXISTS fk_01_vasilhames_01_transbordos;
    IF to_regclass('public.t_transbordos') IS NOT NULL THEN
      ALTER TABLE public."01_vasilhames"
        ADD CONSTRAINT fk_01_vasilhames_t_transbordos
        FOREIGN KEY (transbordo_id)
        REFERENCES public.t_transbordos(id)
        ON DELETE SET NULL
        NOT VALID;
    END IF;
  END IF;

  IF to_regclass('public."01_estoque_produtos"') IS NOT NULL THEN
    ALTER TABLE public."01_estoque_produtos"
      DROP CONSTRAINT IF EXISTS fk_01_estoque_produtos_01_transbordos;
    IF to_regclass('public.t_transbordos') IS NOT NULL THEN
      ALTER TABLE public."01_estoque_produtos"
        ADD CONSTRAINT fk_01_estoque_produtos_transbordo_id
        FOREIGN KEY (transbordo_id)
        REFERENCES public.t_transbordos(id)
        ON DELETE SET NULL
        NOT VALID;
    END IF;
  END IF;

  IF to_regclass('public.t_filtracoes') IS NOT NULL THEN
    ALTER TABLE public.t_filtracoes
      DROP CONSTRAINT IF EXISTS fk_t_filtracoes_01_transbordos;
    IF to_regclass('public.t_transbordos') IS NOT NULL THEN
      ALTER TABLE public.t_filtracoes
        ADD CONSTRAINT fk_t_filtracoes_t_transbordos
        FOREIGN KEY (transbordo_id)
        REFERENCES public.t_transbordos(id)
        ON DELETE SET NULL
        NOT VALID;
    END IF;
  END IF;
END $$;

-- 2. Remover da publicação Realtime (se presentes)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = '01_expedicao'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public."01_expedicao";
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = '01_transbordos'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public."01_transbordos";
  END IF;
END $$;

-- 3. Remover tabelas novas (ordem respeitando FK 01_expedicao -> 01_transbordos)
DROP TABLE IF EXISTS public."01_expedicao";
DROP TABLE IF EXISTS public."01_transbordos";

-- 4. Remover funções/sequências exclusivas da 087
DROP FUNCTION IF EXISTS public.allocate_expedicao_codigo();
DROP FUNCTION IF EXISTS public.trg_fn_01_expedicao_assign_codigo();
DROP FUNCTION IF EXISTS public.trg_fn_01_transbordos_assign_codigo();
DROP FUNCTION IF EXISTS public.trg_fn_01_set_updated_at();
DROP SEQUENCE IF EXISTS public.seq_01_expedicao_codigo;
DROP SEQUENCE IF EXISTS public.seq_01_transbordos_codigo;

-- 5. Restaurar allocate_transbordo_codigo e allocate_tb_number legados
CREATE OR REPLACE FUNCTION public.allocate_transbordo_codigo()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'T' || lpad(nextval('t_transbordo_codigo_seq')::text, 3, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.allocate_tb_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'TB' || lpad(nextval('ind_tb_number_seq')::text, 2, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.allocate_transbordo_codigo() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_tb_number() TO anon, authenticated;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
