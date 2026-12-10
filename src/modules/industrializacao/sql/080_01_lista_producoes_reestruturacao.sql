-- =============================================================================
-- 080_01_lista_producoes_reestruturacao.sql
-- Renomeação e reorganização física da tabela:
--   public.ind_lista_producoes  ->  public."01_lista_producoes"
--
-- Ordem física definitiva (45 colunas — Proposta A confirmada):
--   01..32: op_number .. public_token
--   33..39: fractional_supply .. complement_container_id
--   40..41: order_id, operator
--   42..45: id (PK), created_date, updated_date, created_by_id
--
-- Estratégia NÃO-DESTRUTIVA (sem DROP TABLE):
--   1. Cria public."01_lista_producoes_new" com as 45 colunas na ordem física alvo.
--   2. Copia integralmente todos os registros, IDs, timestamps, numéricos e JSONB.
--   3. Valida paridade exata de contagem antes do swap (aborta em caso de divergência).
--   4. Renomeia public.ind_lista_producoes -> public.ind_lista_producoes_legacy_080.
--   5. Renomeia public."01_lista_producoes_new" -> public."01_lista_producoes".
--   6. Recria todos os índices (incluindo índice único parcial de op_number não-TB
--      e índice único de public_token), RLS, policies, triggers e Realtime.
--   7. Atualiza automaticamente todas as funções/RPCs do schema public que
--      referenciam ind_lista_producoes para usar "01_lista_producoes".
--   8. Notifica PostgREST para recarregar o schema.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Guardas de segurança
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.ind_lista_producoes') IS NULL THEN
    RAISE EXCEPTION '080: tabela public.ind_lista_producoes não encontrada.';
  END IF;

  IF to_regclass('public."01_lista_producoes"') IS NOT NULL THEN
    RAISE EXCEPTION '080: tabela public."01_lista_producoes" já existe — migração já aplicada ou pendente de revisão.';
  END IF;

  IF to_regclass('public.ind_lista_producoes_legacy_080') IS NOT NULL THEN
    RAISE EXCEPTION '080: tabela public.ind_lista_producoes_legacy_080 já existe — revise antes de prosseguir.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Criar nova tabela com a ordem física definitiva das 45 colunas
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_lista_producoes_new" (
  -- Posições 01 a 10
  op_number text,
  date timestamptz,
  product text NOT NULL,
  client text,
  client_order text,
  lot text,
  volume numeric NOT NULL,
  density numeric,
  mass numeric,
  unit_price numeric,

  -- Posições 11 a 20
  total_value numeric,
  recipe_id text,
  recipe_revision text,
  status text DEFAULT 'Aguardando Início',
  priority text DEFAULT 'Média',
  misturador text,
  packaging_type text,
  packaging_info text,
  start_time timestamptz,
  end_time timestamptz,

  -- Posições 21 a 30
  qc_start_time timestamptz,
  envase_start_time timestamptz,
  pause_start_time timestamptz,
  total_pause_ms numeric DEFAULT 0,
  raw_materials_used jsonb,
  observations text,
  bypass_qc boolean DEFAULT false,
  qc_status text DEFAULT 'Pendente',
  qc_analyst text,
  qc_observations text,

  -- Posições 31 a 41 (Proposta A confirmada)
  invoiced boolean DEFAULT false,
  public_token text,
  fractional_supply boolean DEFAULT false,
  volume_apontado numeric,
  volume_pendente numeric DEFAULT 0,
  complement_status text DEFAULT 'Completa',
  supply_complements jsonb DEFAULT '[]'::jsonb,
  complement_packaging boolean DEFAULT false,
  complement_container_id text,
  order_id text,
  operator text,

  -- Posições 42 a 45 — Identificação e Auditoria
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  created_date timestamptz DEFAULT now(),
  updated_date timestamptz DEFAULT now(),
  created_by_id text
);

COMMENT ON TABLE public."01_lista_producoes_new" IS
  'Ordens de Produção (Industrialização) — anteriormente ind_lista_producoes.';
COMMENT ON COLUMN public."01_lista_producoes_new".misturador IS
  'Nome do misturador selecionado ao iniciar a produção.';

-- ---------------------------------------------------------------------------
-- 2. Copiar integralmente todos os dados preservando IDs, JSONB e timestamps
-- ---------------------------------------------------------------------------
INSERT INTO public."01_lista_producoes_new" (
  op_number,
  date,
  product,
  client,
  client_order,
  lot,
  volume,
  density,
  mass,
  unit_price,
  total_value,
  recipe_id,
  recipe_revision,
  status,
  priority,
  misturador,
  packaging_type,
  packaging_info,
  start_time,
  end_time,
  qc_start_time,
  envase_start_time,
  pause_start_time,
  total_pause_ms,
  raw_materials_used,
  observations,
  bypass_qc,
  qc_status,
  qc_analyst,
  qc_observations,
  invoiced,
  public_token,
  fractional_supply,
  volume_apontado,
  volume_pendente,
  complement_status,
  supply_complements,
  complement_packaging,
  complement_container_id,
  order_id,
  operator,
  id,
  created_date,
  updated_date,
  created_by_id
)
SELECT
  op_number,
  date,
  product,
  client,
  client_order,
  lot,
  volume,
  density,
  mass,
  unit_price,
  total_value,
  recipe_id,
  recipe_revision,
  status,
  priority,
  misturador,
  packaging_type,
  packaging_info,
  start_time,
  end_time,
  qc_start_time,
  envase_start_time,
  pause_start_time,
  total_pause_ms,
  raw_materials_used,
  observations,
  bypass_qc,
  qc_status,
  qc_analyst,
  qc_observations,
  invoiced,
  public_token,
  fractional_supply,
  volume_apontado,
  volume_pendente,
  complement_status,
  supply_complements,
  complement_packaging,
  complement_container_id,
  order_id,
  operator,
  id,
  created_date,
  updated_date,
  created_by_id
FROM public.ind_lista_producoes;

-- Verificar paridade exata de contagem antes do swap
DO $$
DECLARE
  v_src bigint;
  v_dst bigint;
BEGIN
  SELECT COUNT(*) INTO v_src FROM public.ind_lista_producoes;
  SELECT COUNT(*) INTO v_dst FROM public."01_lista_producoes_new";
  IF v_src <> v_dst THEN
    RAISE EXCEPTION '080: divergência na cópia de dados (origem=%, destino=%). Abortando.', v_src, v_dst;
  END IF;
  RAISE NOTICE '080: % registros copiados com paridade confirmada.', v_dst;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Swap atômico (SEM DROP TABLE — tabela antiga preservada como legacy_080)
-- ---------------------------------------------------------------------------
ALTER TABLE public.ind_lista_producoes RENAME TO ind_lista_producoes_legacy_080;
ALTER TABLE public."01_lista_producoes_new" RENAME TO "01_lista_producoes";

-- Desabilitar triggers operacionais na tabela legada para evitar efeitos colaterais
DROP TRIGGER IF EXISTS trg_ind_assign_op_number ON public.ind_lista_producoes_legacy_080;
DROP TRIGGER IF EXISTS trg_require_operational_checklist ON public.ind_lista_producoes_legacy_080;

-- ---------------------------------------------------------------------------
-- 4. Índices (incluindo unicidade parcial de op_number não-TB e public_token)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_status
  ON public."01_lista_producoes" (status);

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_op_number
  ON public."01_lista_producoes" (op_number);

CREATE UNIQUE INDEX IF NOT EXISTS uq_01_lista_producoes_op_number
  ON public."01_lista_producoes" (op_number)
  WHERE op_number IS NOT NULL
    AND btrim(op_number) <> ''
    AND op_number NOT LIKE 'TB%';

CREATE UNIQUE INDEX IF NOT EXISTS idx_01_lista_producoes_public_token
  ON public."01_lista_producoes" (public_token)
  WHERE public_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_created_date
  ON public."01_lista_producoes" (created_date DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_status_created
  ON public."01_lista_producoes" (status, created_date DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_client
  ON public."01_lista_producoes" (client);

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_lot
  ON public."01_lista_producoes" (lot);

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_recipe_id
  ON public."01_lista_producoes" (recipe_id);

CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_order_id
  ON public."01_lista_producoes" (order_id);

-- ---------------------------------------------------------------------------
-- 5. RLS, Policies, Permissões e Replica Identity
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_lista_producoes" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_01_lista_producoes" ON public."01_lista_producoes";
CREATE POLICY "allow_all_01_lista_producoes"
  ON public."01_lista_producoes"
  FOR ALL
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_lista_producoes" TO anon, authenticated, service_role;

ALTER TABLE public."01_lista_producoes" REPLICA IDENTITY FULL;

-- ---------------------------------------------------------------------------
-- 6. Triggers na nova tabela public."01_lista_producoes"
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS update_updated_date_01_lista_producoes ON public."01_lista_producoes";
CREATE TRIGGER update_updated_date_01_lista_producoes
  BEFORE UPDATE ON public."01_lista_producoes"
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_date();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'ind_assign_op_number'
  ) THEN
    DROP TRIGGER IF EXISTS trg_ind_assign_op_number ON public."01_lista_producoes";
    CREATE TRIGGER trg_ind_assign_op_number
      BEFORE INSERT ON public."01_lista_producoes"
      FOR EACH ROW
      EXECUTE FUNCTION public.ind_assign_op_number();
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'require_operational_checklist_on_production'
  ) THEN
    DROP TRIGGER IF EXISTS trg_require_operational_checklist ON public."01_lista_producoes";
    CREATE TRIGGER trg_require_operational_checklist
      BEFORE UPDATE ON public."01_lista_producoes"
      FOR EACH ROW
      EXECUTE FUNCTION public.require_operational_checklist_on_production();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Atualizar todas as funções/RPCs do schema public que referenciam
--    ind_lista_producoes (ex.: allocate_op_number, optimistic_update_row,
--    sync_order_client_order_to_productions, reconcile_stuck_envase_productions,
--    get_public_lot_info, get_public_lot_coa, submit_production_checklist,
--    RPCs do Painel e KPIs)
-- ---------------------------------------------------------------------------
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
      AND pg_get_functiondef(p.oid) ~* '\m(public\.)?ind_lista_producoes\M'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;

    -- Referências SQL qualificadas e não-qualificadas
    v_new := regexp_replace(v_new, '\mpublic\.ind_lista_producoes\M', 'public."01_lista_producoes"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)ind_lista_producoes\M', '\1"01_lista_producoes"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|JOIN)\s+[^;\n]+,\s*)ind_lista_producoes\M', '\1"01_lista_producoes"', 'gi');
    v_new := regexp_replace(v_new, '\mind_lista_producoes%ROWTYPE\M', '"01_lista_producoes"%ROWTYPE', 'gi');
    -- Allowlist em funções dinâmicas (ex.: optimistic_update_row)
    v_new := replace(v_new, '''ind_lista_producoes''', '''01_lista_producoes''');

    IF v_new IS DISTINCT FROM v_def THEN
      EXECUTE v_new;
      RAISE NOTICE '080: função atualizada -> %', r.proname;
    END IF;
  END LOOP;
END $$;

-- Alertar caso exista alguma VIEW referenciando ind_lista_producoes_legacy_080
DO $$
DECLARE
  v record;
BEGIN
  FOR v IN
    SELECT schemaname, viewname
    FROM pg_views
    WHERE schemaname = 'public'
      AND (definition ~* 'ind_lista_producoes')
  LOOP
    RAISE NOTICE '080: ATENÇÃO — view %.% ainda referencia ind_lista_producoes (revisar definição).', v.schemaname, v.viewname;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 8. Publicação no Supabase Realtime e reload do PostgREST
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime DROP TABLE public.ind_lista_producoes_legacy_080;
    EXCEPTION WHEN undefined_object OR object_not_in_prerequisite_state THEN NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_lista_producoes";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
