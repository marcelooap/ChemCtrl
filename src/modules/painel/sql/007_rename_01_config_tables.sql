-- =============================================================================
-- 007_rename_01_config_tables.sql
-- Renomeia tabelas de configuração para o padrão 01_config_*:
--   public.ind_misturadores        -> public."01_config_misturadores"
--   public.t_etiqueta_configs      -> public."01_config_etiquetas"
--   public.t_faturamento_tarifas   -> public."01_config_tarifa"
--   public.t_justificativas_atraso -> public."01_config_atraso"
--   public.t_operadores            -> public."01_config_operadores"
--   public.t_saida_destinos        -> public."01_config_destinos"
--
-- Também adiciona a coluna `cliente` (nome do cliente referente à tarifa)
-- em public."01_config_tarifa" e ajusta o índice único de vigência para
-- permitir tarifas distintas por cliente na mesma data de início.
--
-- Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- 1. Renomear tabelas
DO $$
BEGIN
  IF to_regclass('public.ind_misturadores') IS NOT NULL
     AND to_regclass('public."01_config_misturadores"') IS NULL THEN
    ALTER TABLE public.ind_misturadores RENAME TO "01_config_misturadores";
  END IF;

  IF to_regclass('public.t_etiqueta_configs') IS NOT NULL
     AND to_regclass('public."01_config_etiquetas"') IS NULL THEN
    ALTER TABLE public.t_etiqueta_configs RENAME TO "01_config_etiquetas";
  END IF;

  IF to_regclass('public.t_faturamento_tarifas') IS NOT NULL
     AND to_regclass('public."01_config_tarifa"') IS NULL THEN
    ALTER TABLE public.t_faturamento_tarifas RENAME TO "01_config_tarifa";
  END IF;

  IF to_regclass('public.t_justificativas_atraso') IS NOT NULL
     AND to_regclass('public."01_config_atraso"') IS NULL THEN
    ALTER TABLE public.t_justificativas_atraso RENAME TO "01_config_atraso";
  END IF;

  IF to_regclass('public.t_operadores') IS NOT NULL
     AND to_regclass('public."01_config_operadores"') IS NULL THEN
    ALTER TABLE public.t_operadores RENAME TO "01_config_operadores";
  END IF;

  IF to_regclass('public.t_saida_destinos') IS NOT NULL
     AND to_regclass('public."01_config_destinos"') IS NULL THEN
    ALTER TABLE public.t_saida_destinos RENAME TO "01_config_destinos";
  END IF;
END $$;

-- 2. Adicionar coluna `cliente` em public."01_config_tarifa"
DO $$
BEGIN
  IF to_regclass('public."01_config_tarifa"') IS NOT NULL THEN
    ALTER TABLE public."01_config_tarifa"
      ADD COLUMN IF NOT EXISTS cliente text;

    COMMENT ON COLUMN public."01_config_tarifa".cliente IS
      'Nome do cliente referente à tarifa. NULL = tarifa padrão aplicável a todos os clientes.';

    -- Substituir índice único antigo (somente vigencia_inicio) por (cliente, vigencia_inicio)
    DROP INDEX IF EXISTS public.uq_t_faturamento_tarifas_vigencia;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_01_config_tarifa_cliente_vigencia
      ON public."01_config_tarifa" (COALESCE(lower(btrim(cliente)), ''), vigencia_inicio);

    CREATE INDEX IF NOT EXISTS idx_01_config_tarifa_cliente
      ON public."01_config_tarifa" (lower(btrim(cliente)));
  END IF;
END $$;

-- 3. Atualizar funções/RPCs do schema public que referenciam os nomes antigos
DO $$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND (
        pg_get_functiondef(p.oid) ~* '\m(public\.)?(ind_misturadores|t_etiqueta_configs|t_faturamento_tarifas|t_justificativas_atraso|t_operadores|t_saida_destinos)\M'
      )
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;

    v_new := regexp_replace(v_new, '\mpublic\.ind_misturadores\M', 'public."01_config_misturadores"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)ind_misturadores\M', '\1"01_config_misturadores"', 'gi');

    v_new := regexp_replace(v_new, '\mpublic\.t_etiqueta_configs\M', 'public."01_config_etiquetas"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)t_etiqueta_configs\M', '\1"01_config_etiquetas"', 'gi');

    v_new := regexp_replace(v_new, '\mpublic\.t_faturamento_tarifas\M', 'public."01_config_tarifa"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)t_faturamento_tarifas\M', '\1"01_config_tarifa"', 'gi');

    v_new := regexp_replace(v_new, '\mpublic\.t_justificativas_atraso\M', 'public."01_config_atraso"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)t_justificativas_atraso\M', '\1"01_config_atraso"', 'gi');

    v_new := regexp_replace(v_new, '\mpublic\.t_operadores\M', 'public."01_config_operadores"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)t_operadores\M', '\1"01_config_operadores"', 'gi');

    v_new := regexp_replace(v_new, '\mpublic\.t_saida_destinos\M', 'public."01_config_destinos"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)t_saida_destinos\M', '\1"01_config_destinos"', 'gi');

    IF v_new IS DISTINCT FROM v_def THEN
      EXECUTE v_new;
      RAISE NOTICE '007: função atualizada -> %', r.proname;
    END IF;
  END LOOP;
END $$;

-- 4. Garantir publicação no Realtime
DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY[
      '01_config_misturadores',
      '01_config_etiquetas',
      '01_config_tarifa',
      '01_config_atraso',
      '01_config_operadores',
      '01_config_destinos'
    ]
    LOOP
      IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
        BEGIN
          EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
        EXCEPTION WHEN duplicate_object THEN NULL;
        END;
      END IF;
    END LOOP;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
