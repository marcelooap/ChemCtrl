-- =============================================================================
-- CHEMCTRL — AJUSTE 01 — MIGRAÇÃO ESTRUTURAL DE 6 TABELAS (BANCO ORIGINAL)
-- =============================================================================
-- ATENÇÃO:
--   1) Execute 00_auditoria_pre_migracao.sql e faça backup lógico ANTES.
--   2) Este script NÃO faz DROP das tabelas originais: move-as para o schema
--      _backup_ajuste01 para rollback seguro.
--   3) Executa dentro de transação única (BEGIN ... COMMIT).
-- =============================================================================

BEGIN;

-- =============================================================================
-- 0) PRÉ-VALIDAÇÃO CRÍTICA DE INTEGRIDADE EM cadastro_analises
-- =============================================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.cadastro_analises WHERE registro IS NULL
  ) THEN
    RAISE EXCEPTION 'AJUSTE 01 ABORTADO: existem linhas com registro NULL em cadastro_analises.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cadastro_analises
    GROUP BY registro, linha_ordem
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'AJUSTE 01 ABORTADO: existem duplicidades em (registro, linha_ordem) em cadastro_analises.';
  END IF;
END $$;

-- =============================================================================
-- 1) TABELA: "01_cadastro_analises" (19 colunas, ordem física exata)
-- =============================================================================
CREATE TABLE public."01_cadastro_analises" (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  registro integer NOT NULL,
  codigo_en text GENERATED ALWAYS AS ('EN' || lpad(registro::text, 2, '0')) STORED,
  product text NOT NULL,
  client text,
  revision text,
  revision_date date,
  analysis_name text,
  methodology text,
  min_limit numeric,
  max_limit numeric,
  specification text,
  unit text,
  linha_ordem integer NOT NULL DEFAULT 1,
  validity_days numeric,
  created_by_id text,
  created_by text,
  created_date timestamptz DEFAULT now(),
  updated_date timestamptz DEFAULT now()
);

INSERT INTO public."01_cadastro_analises" (
  id, registro, product, client, revision, revision_date,
  analysis_name, methodology, min_limit, max_limit, specification,
  unit, linha_ordem, validity_days, created_by_id, created_by,
  created_date, updated_date
)
SELECT
  id, registro, product, client, revision, revision_date,
  analysis_name, methodology, min_limit, max_limit, specification,
  unit, coalesce(linha_ordem, 1), validity_days, created_by_id, created_by,
  created_date, updated_date
FROM public.cadastro_analises;

CREATE UNIQUE INDEX uq_01_cadastro_analises_registro_ordem
  ON public."01_cadastro_analises" (registro, linha_ordem);
CREATE INDEX idx_01_cadastro_analises_registro
  ON public."01_cadastro_analises" (registro);
CREATE INDEX idx_01_cadastro_analises_product
  ON public."01_cadastro_analises" (product);
CREATE INDEX idx_01_cadastro_analises_analysis_name
  ON public."01_cadastro_analises" (analysis_name);

ALTER TABLE public."01_cadastro_analises" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_01_cadastro_analises"
  ON public."01_cadastro_analises" FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_cadastro_analises" TO anon, authenticated, service_role;
ALTER TABLE public."01_cadastro_analises" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_date') THEN
    CREATE TRIGGER update_updated_date_01_cadastro_analises
      BEFORE UPDATE ON public."01_cadastro_analises"
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_date();
  END IF;
END $$;

-- =============================================================================
-- 2) TABELA: "01_cadastro_analises_metodologia" (9 colunas, ordem física exata)
-- =============================================================================
CREATE TABLE public."01_cadastro_analises_metodologia" (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  analysis_name text NOT NULL,
  methodology text,
  unit text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_id text,
  created_by text,
  created_date timestamptz DEFAULT now(),
  updated_date timestamptz DEFAULT now(),
  CONSTRAINT "01_cadastro_analises_metodologia_name_unique" UNIQUE (analysis_name)
);

INSERT INTO public."01_cadastro_analises_metodologia" (
  id, analysis_name, methodology, unit, is_active,
  created_by_id, created_by, created_date, updated_date
)
SELECT
  id, analysis_name, methodology, unit, coalesce(is_active, true),
  created_by_id, created_by, created_date, updated_date
FROM public.cadastro_analises_metodologia;

CREATE INDEX idx_01_cadastro_analises_metodologia_name
  ON public."01_cadastro_analises_metodologia" (analysis_name);

ALTER TABLE public."01_cadastro_analises_metodologia" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_01_cadastro_analises_metodologia"
  ON public."01_cadastro_analises_metodologia" FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_cadastro_analises_metodologia" TO anon, authenticated, service_role;
ALTER TABLE public."01_cadastro_analises_metodologia" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_date') THEN
    CREATE TRIGGER update_updated_date_01_cadastro_analises_metodologia
      BEFORE UPDATE ON public."01_cadastro_analises_metodologia"
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_date();
  END IF;
END $$;

-- =============================================================================
-- 3) TABELA: "01_cadastro_equipamentoslab" (25 colunas, registro_id PK + histórico em linhas)
-- =============================================================================
CREATE TABLE public."01_cadastro_equipamentoslab" (
  registro_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text,
  manufacturer text,
  model text,
  serial_number text,
  patrimony_number text,
  location text,
  responsible text,
  lab_responsible text,
  calibration_periodicity_days integer DEFAULT 365,
  calibration_company text,
  calibration_responsible text,
  certificate_number text,
  last_calibration_date date,
  next_calibration_date date,
  observations text,
  created_by_id uuid,
  created_date timestamptz DEFAULT now(),
  updated_date timestamptz DEFAULT now(),
  image_url text,
  certificate_url text,
  manual_url text,
  public_token text
);

-- 3a) Migra a calibração vigente (linha principal atual de cada equipamento)
INSERT INTO public."01_cadastro_equipamentoslab" (
  id, name, type, manufacturer, model, serial_number, patrimony_number,
  location, responsible, lab_responsible, calibration_periodicity_days,
  calibration_company, calibration_responsible, certificate_number,
  last_calibration_date, next_calibration_date, observations,
  created_by_id, created_date, updated_date,
  image_url, certificate_url, manual_url, public_token
)
SELECT
  id, name, type, manufacturer, model, serial_number, patrimony_number,
  location, responsible, lab_responsible, calibration_periodicity_days,
  calibration_company, calibration_responsible, certificate_number,
  last_calibration_date, next_calibration_date, observations,
  created_by_id, created_date, updated_date,
  image_url, certificate_url, manual_url, public_token
FROM public.cadastro_equipamentolab;

-- 3b) Expande itens de calibration_history (JSONB) como linhas históricas vinculadas ao mesmo id
INSERT INTO public."01_cadastro_equipamentoslab" (
  id, name, type, manufacturer, model, serial_number, patrimony_number,
  location, responsible, lab_responsible, calibration_periodicity_days,
  calibration_company, calibration_responsible, certificate_number,
  last_calibration_date, next_calibration_date, observations,
  created_by_id, created_date, updated_date,
  image_url, certificate_url, manual_url, public_token
)
SELECT
  e.id,
  e.name,
  e.type,
  e.manufacturer,
  e.model,
  e.serial_number,
  e.patrimony_number,
  e.location,
  e.responsible,
  e.lab_responsible,
  e.calibration_periodicity_days,
  coalesce(nullif(h->>'calibration_company', ''), nullif(h->>'company', ''), e.calibration_company),
  coalesce(nullif(h->>'calibration_responsible', ''), nullif(h->>'responsible', ''), e.calibration_responsible),
  coalesce(nullif(h->>'certificate_number', ''), nullif(h->>'certificate', '')),
  CASE
    WHEN nullif(coalesce(h->>'last_calibration_date', h->>'date', h->>'calibration_date'), '') ~ '^\d{4}-\d{2}-\d{2}'
      THEN substring(coalesce(h->>'last_calibration_date', h->>'date', h->>'calibration_date') from 1 for 10)::date
    ELSE NULL
  END,
  CASE
    WHEN nullif(coalesce(h->>'next_calibration_date', h->>'next_date'), '') ~ '^\d{4}-\d{2}-\d{2}'
      THEN substring(coalesce(h->>'next_calibration_date', h->>'next_date') from 1 for 10)::date
    ELSE NULL
  END,
  coalesce(nullif(h->>'observations', ''), nullif(h->>'notes', '')),
  e.created_by_id,
  coalesce(
    CASE
      WHEN nullif(h->>'recorded_at', '') IS NOT NULL THEN (h->>'recorded_at')::timestamptz
      ELSE NULL
    END,
    e.created_date - interval '1 second'
  ),
  now(),
  e.image_url,
  coalesce(nullif(h->>'certificate_url', ''), NULL),
  e.manual_url,
  e.public_token
FROM public.cadastro_equipamentolab e
CROSS JOIN LATERAL jsonb_array_elements(
  CASE
    WHEN jsonb_typeof(e.calibration_history) = 'array' THEN e.calibration_history
    ELSE '[]'::jsonb
  END
) AS h;

CREATE INDEX idx_01_cadastro_equipamentoslab_id
  ON public."01_cadastro_equipamentoslab" (id);
CREATE INDEX idx_01_cadastro_equipamentoslab_vigente
  ON public."01_cadastro_equipamentoslab" (id, last_calibration_date DESC NULLS LAST, created_date DESC);
CREATE INDEX idx_01_cadastro_equipamentoslab_public_token
  ON public."01_cadastro_equipamentoslab" (public_token)
  WHERE public_token IS NOT NULL AND btrim(public_token) <> '';

-- Garante que um mesmo public_token nunca pertença a dois equipamentos (id) distintos
CREATE OR REPLACE FUNCTION public.trg_01_equipamentoslab_check_public_token()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.public_token IS NOT NULL AND btrim(NEW.public_token) <> '' THEN
    IF EXISTS (
      SELECT 1
      FROM public."01_cadastro_equipamentoslab" e
      WHERE e.public_token = NEW.public_token
        AND e.id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'public_token "%" já pertence a outro equipamento.', NEW.public_token;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_01_cadastro_equipamentoslab_public_token
  BEFORE INSERT OR UPDATE OF public_token, id ON public."01_cadastro_equipamentoslab"
  FOR EACH ROW EXECUTE FUNCTION public.trg_01_equipamentoslab_check_public_token();

ALTER TABLE public."01_cadastro_equipamentoslab" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_01_cadastro_equipamentoslab"
  ON public."01_cadastro_equipamentoslab" FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_cadastro_equipamentoslab" TO anon, authenticated, service_role;
ALTER TABLE public."01_cadastro_equipamentoslab" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_date') THEN
    CREATE TRIGGER update_updated_date_01_cadastro_equipamentoslab
      BEFORE UPDATE ON public."01_cadastro_equipamentoslab"
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_date();
  END IF;
END $$;

-- =============================================================================
-- 4) TABELA: "01_cadastro_pedidos_ind" (16 colunas, ordem física exata)
-- =============================================================================
CREATE TABLE public."01_cadastro_pedidos_ind" (
  order_number text,
  client_order text,
  date timestamptz,
  product text NOT NULL,
  client text,
  requester text,
  volume_ordered numeric NOT NULL,
  volume_produced numeric,
  volume_pending numeric,
  expected_date date,
  status text DEFAULT 'Pendente',
  observations text,
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  created_by_id text,
  created_date timestamptz DEFAULT now(),
  updated_date timestamptz DEFAULT now()
);

INSERT INTO public."01_cadastro_pedidos_ind" (
  order_number, client_order, date, product, client, requester,
  volume_ordered, volume_produced, volume_pending, expected_date,
  status, observations, id, created_by_id, created_date, updated_date
)
SELECT
  order_number, client_order, date, product, client, requester,
  volume_ordered, volume_produced, volume_pending, expected_date,
  status, observations, id, created_by_id, created_date, updated_date
FROM public.cadastro_pedidos_ind;

CREATE INDEX idx_01_cadastro_pedidos_ind_status
  ON public."01_cadastro_pedidos_ind" (status);
CREATE INDEX idx_01_cadastro_pedidos_ind_client
  ON public."01_cadastro_pedidos_ind" (client);
CREATE INDEX idx_01_cadastro_pedidos_ind_created
  ON public."01_cadastro_pedidos_ind" (created_date);

ALTER TABLE public."01_cadastro_pedidos_ind" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_01_cadastro_pedidos_ind"
  ON public."01_cadastro_pedidos_ind" FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_cadastro_pedidos_ind" TO anon, authenticated, service_role;
ALTER TABLE public."01_cadastro_pedidos_ind" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_date') THEN
    CREATE TRIGGER update_updated_date_01_cadastro_pedidos_ind
      BEFORE UPDATE ON public."01_cadastro_pedidos_ind"
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_date();
  END IF;

  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sync_order_client_order_to_productions') THEN
    CREATE TRIGGER trg_sync_order_client_order
      AFTER UPDATE OF client_order ON public."01_cadastro_pedidos_ind"
      FOR EACH ROW EXECUTE FUNCTION public.sync_order_client_order_to_productions();
  END IF;
END $$;

-- =============================================================================
-- 5) TABELA: "01_cadastro_produtos" (20 colunas, ordem física exata)
-- =============================================================================
CREATE TABLE public."01_cadastro_produtos" (
  origem text NOT NULL DEFAULT 'ARMAZENAGEM',
  codigo text NOT NULL,
  produto text NOT NULL,
  cliente_nome text,
  densidade_tabelada boolean NOT NULL DEFAULT false,
  densidade text,
  filtrado boolean NOT NULL DEFAULT false,
  controlado boolean NOT NULL DEFAULT false,
  orgao_regulamentador text,
  qtd_embalagem_por_palete numeric,
  fds_url text,
  fds_filename text,
  fds_uploaded_at timestamptz,
  fds_uploaded_by text,
  public_token text,
  data_cadastro date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid REFERENCES public.t_clientes(id) ON DELETE SET NULL,
  CONSTRAINT chk_01_cadastro_produtos_origem
    CHECK (origem IN ('INDUSTRIALIZACAO', 'ARMAZENAGEM', 'AMBOS')),
  CONSTRAINT chk_01_cadastro_produtos_orgao_regulamentador
    CHECK (orgao_regulamentador IS NULL OR orgao_regulamentador IN ('Federal', 'Exército'))
);

INSERT INTO public."01_cadastro_produtos" (
  origem, codigo, produto, cliente_nome, densidade_tabelada, densidade,
  filtrado, controlado, orgao_regulamentador, qtd_embalagem_por_palete,
  fds_url, fds_filename, fds_uploaded_at, fds_uploaded_by, public_token,
  data_cadastro, created_at, updated_at, id, cliente_id
)
SELECT
  coalesce(origem, 'ARMAZENAGEM'), codigo, produto, cliente_nome,
  coalesce(densidade_tabelada, false), densidade,
  coalesce(filtrado, false), coalesce(controlado, false),
  orgao_regulamentador, qtd_embalagem_por_palete,
  fds_url, fds_filename, fds_uploaded_at, fds_uploaded_by, public_token,
  coalesce(data_cadastro, current_date), coalesce(created_at, now()),
  coalesce(updated_at, now()), id, cliente_id
FROM public.cadastro_produtos;

CREATE INDEX idx_01_cadastro_produtos_origem
  ON public."01_cadastro_produtos" (origem);
CREATE INDEX idx_01_cadastro_produtos_controlado
  ON public."01_cadastro_produtos" (controlado)
  WHERE controlado = true;
CREATE UNIQUE INDEX uq_01_cadastro_produtos_public_token
  ON public."01_cadastro_produtos" (public_token)
  WHERE public_token IS NOT NULL AND btrim(public_token) <> '';

ALTER TABLE public."01_cadastro_produtos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_01_cadastro_produtos"
  ON public."01_cadastro_produtos" FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_cadastro_produtos" TO anon, authenticated, service_role;
ALTER TABLE public."01_cadastro_produtos" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 't_set_updated_at') THEN
    CREATE TRIGGER trg_01_cadastro_produtos_set_updated_at
      BEFORE UPDATE ON public."01_cadastro_produtos"
      FOR EACH ROW EXECUTE FUNCTION public.t_set_updated_at();
  END IF;
END $$;

-- =============================================================================
-- 6) TABELA: "01_cadastro_tanka" (13 colunas, ordem física exata)
-- =============================================================================
CREATE TABLE public."01_cadastro_tanka" (
  codigo_itku text,
  nome text NOT NULL,
  cliente_nome text,
  capacidade numeric,
  produto_nome text,
  observacao text,
  created_by_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid REFERENCES public.t_clientes(id) ON DELETE SET NULL,
  produto_id uuid REFERENCES public."01_cadastro_produtos"(id) ON DELETE SET NULL,
  inicio_locacao date
);

INSERT INTO public."01_cadastro_tanka" (
  codigo_itku, nome, cliente_nome, capacidade, produto_nome, observacao,
  created_by_id, created_at, updated_at, id, cliente_id, produto_id, inicio_locacao
)
SELECT
  codigo_itku, nome, cliente_nome, capacidade, produto_nome, observacao,
  created_by_id, coalesce(created_at, now()), coalesce(updated_at, now()),
  id, cliente_id, produto_id, inicio_locacao
FROM public.cadastro_tanka;

CREATE UNIQUE INDEX uq_01_cadastro_tanka_nome_norm
  ON public."01_cadastro_tanka" (public.cadastro_tanka_norm(nome));
CREATE UNIQUE INDEX uq_01_cadastro_tanka_itku_norm
  ON public."01_cadastro_tanka" (public.cadastro_tanka_norm(codigo_itku))
  WHERE codigo_itku IS NOT NULL AND btrim(codigo_itku) <> '';
CREATE INDEX idx_01_cadastro_tanka_cliente_id
  ON public."01_cadastro_tanka" (cliente_id);
CREATE INDEX idx_01_cadastro_tanka_produto_id
  ON public."01_cadastro_tanka" (produto_id);

ALTER TABLE public."01_cadastro_tanka" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_01_cadastro_tanka"
  ON public."01_cadastro_tanka" FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public."01_cadastro_tanka" TO anon, authenticated, service_role;
ALTER TABLE public."01_cadastro_tanka" REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 't_set_updated_at') THEN
    CREATE TRIGGER trg_01_cadastro_tanka_set_updated_at
      BEFORE UPDATE ON public."01_cadastro_tanka"
      FOR EACH ROW EXECUTE FUNCTION public.t_set_updated_at();
  END IF;
END $$;

-- =============================================================================
-- 7) REAPONTAR TODAS AS FOREIGN KEYS ENTRANTES PARA AS NOVAS TABELAS
-- =============================================================================
DO $$
DECLARE
  r record;
  v_new_target text;
  v_def text;
  v_new_def text;
BEGIN
  FOR r IN
    SELECT
      con.oid,
      con.conname,
      src_ns.nspname AS src_schema,
      src.relname AS src_table,
      tgt.relname AS tgt_table,
      pg_get_constraintdef(con.oid) AS condef
    FROM pg_constraint con
    JOIN pg_class src ON src.oid = con.conrelid
    JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_class tgt ON tgt.oid = con.confrelid
    JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
    WHERE con.contype = 'f'
      AND tgt_ns.nspname = 'public'
      AND tgt.relname IN (
        'cadastro_analises',
        'cadastro_analises_metodologia',
        'cadastro_equipamentolab',
        'cadastro_pedidos_ind',
        'cadastro_produtos',
        'cadastro_tanka'
      )
      AND src.relname NOT IN (
        'cadastro_analises',
        'cadastro_analises_metodologia',
        'cadastro_equipamentolab',
        'cadastro_pedidos_ind',
        'cadastro_produtos',
        'cadastro_tanka'
      )
  LOOP
    v_new_target := CASE r.tgt_table
      WHEN 'cadastro_analises' THEN '"01_cadastro_analises"'
      WHEN 'cadastro_analises_metodologia' THEN '"01_cadastro_analises_metodologia"'
      WHEN 'cadastro_equipamentolab' THEN '"01_cadastro_equipamentoslab"'
      WHEN 'cadastro_pedidos_ind' THEN '"01_cadastro_pedidos_ind"'
      WHEN 'cadastro_produtos' THEN '"01_cadastro_produtos"'
      WHEN 'cadastro_tanka' THEN '"01_cadastro_tanka"'
    END;

    v_new_def := regexp_replace(
      r.condef,
      'REFERENCES\s+(public\.)?' || r.tgt_table || '\b',
      'REFERENCES public.' || v_new_target,
      'gi'
    );

    EXECUTE format(
      'ALTER TABLE %I.%I DROP CONSTRAINT %I',
      r.src_schema, r.src_table, r.conname
    );
    EXECUTE format(
      'ALTER TABLE %I.%I ADD CONSTRAINT %I %s',
      r.src_schema, r.src_table, r.conname, v_new_def
    );
  END LOOP;
END $$;

-- =============================================================================
-- 8) ATUALIZAR RPCs PÚBLICAS (QR CODE DE EQUIPAMENTO E FDS DE PRODUTO)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_public_equipment_info(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public."01_cadastro_equipamentoslab"%ROWTYPE;
BEGIN
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RETURN NULL;
  END IF;

  PERFORM enforce_public_rate_limit('get_public_equipment_info');

  BEGIN
    PERFORM set_config('row_security', 'off', true);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  SELECT * INTO v_row
  FROM public."01_cadastro_equipamentoslab"
  WHERE public_token = p_token
  ORDER BY last_calibration_date DESC NULLS LAST, created_date DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_produto_info(p_token text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH guard AS (SELECT enforce_public_rate_limit('get_public_produto_info'))
  SELECT jsonb_build_object(
    'product', p.produto,
    'code', p.codigo,
    'client', p.cliente_nome,
    'has_sds', (p.fds_url IS NOT NULL AND p.fds_url <> '')
  )
  FROM guard, public."01_cadastro_produtos" p
  WHERE p.public_token = p_token
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_public_produto_sds_path(p_token text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH guard AS (SELECT enforce_public_rate_limit('get_public_produto_sds_path'))
  SELECT CASE
    WHEN p.fds_url IS NOT NULL AND p.fds_url <> '' THEN
      jsonb_build_object(
        'has_sds', true,
        'fds_url', p.fds_url,
        'fds_filename', COALESCE(p.fds_filename, 'sds.pdf')
      )
    ELSE
      jsonb_build_object('has_sds', false)
  END
  FROM guard, public."01_cadastro_produtos" p
  WHERE p.public_token = p_token
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_equipment_info(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_produto_info(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_produto_sds_path(text) TO anon, authenticated, service_role;

-- =============================================================================
-- 8b) REESCREVER DEMAIS FUNÇÕES SQL EM public QUE REFERENCIAM AS 6 TABELAS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public._chemctrl_ajuste01_fn_backup (
  id bigserial PRIMARY KEY,
  migrated_at timestamptz NOT NULL DEFAULT now(),
  function_identity text NOT NULL,
  definition text NOT NULL
);

DO $$
DECLARE
  r record;
  v_def text;
  v_new_def text;
BEGIN
  FOR r IN
    SELECT
      p.oid,
      p.proname,
      pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname NOT IN (
        'get_public_equipment_info',
        'get_public_produto_info',
        'get_public_produto_sds_path',
        'trg_01_equipamentoslab_check_public_token'
      )
      AND pg_get_functiondef(p.oid) ~* '\mcadastro_(analises|analises_metodologia|equipamentolab|pedidos_ind|produtos|tanka)\M'
  LOOP
    v_def := pg_get_functiondef(r.oid);

    INSERT INTO public._chemctrl_ajuste01_fn_backup (function_identity, definition)
    VALUES (r.proname || '(' || r.args || ')', v_def);

    v_new_def := v_def;
    v_new_def := regexp_replace(v_new_def, '(?<!01_)\mcadastro_analises_metodologia\M', '"01_cadastro_analises_metodologia"', 'g');
    v_new_def := regexp_replace(v_new_def, '(?<!01_)\mcadastro_analises\M', '"01_cadastro_analises"', 'g');
    v_new_def := regexp_replace(v_new_def, '(?<!01_)\mcadastro_equipamentolab\M', '"01_cadastro_equipamentoslab"', 'g');
    v_new_def := regexp_replace(v_new_def, '(?<!01_)\mcadastro_pedidos_ind\M', '"01_cadastro_pedidos_ind"', 'g');
    v_new_def := regexp_replace(v_new_def, '(?<!01_)\mcadastro_produtos\M', '"01_cadastro_produtos"', 'g');
    v_new_def := regexp_replace(v_new_def, '(?<!01_)\mcadastro_tanka\M', '"01_cadastro_tanka"', 'g');

    IF v_new_def <> v_def THEN
      EXECUTE v_new_def;
    END IF;
  END LOOP;
END $$;

-- =============================================================================
-- 9) PUBLICAÇÃO REALTIME
-- =============================================================================
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY[
      '01_cadastro_analises',
      '01_cadastro_analises_metodologia',
      '01_cadastro_equipamentoslab',
      '01_cadastro_pedidos_ind',
      '01_cadastro_produtos',
      '01_cadastro_tanka'
    ] LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      END;
    END LOOP;
  END IF;
END $$;

-- =============================================================================
-- 10) PRESERVAR TABELAS ANTIGAS EM SCHEMA DE BACKUP (SEM DROP)
-- =============================================================================
CREATE SCHEMA IF NOT EXISTS _backup_ajuste01;

ALTER TABLE public.cadastro_analises SET SCHEMA _backup_ajuste01;
ALTER TABLE public.cadastro_analises_metodologia SET SCHEMA _backup_ajuste01;
ALTER TABLE public.cadastro_equipamentolab SET SCHEMA _backup_ajuste01;
ALTER TABLE public.cadastro_pedidos_ind SET SCHEMA _backup_ajuste01;
ALTER TABLE public.cadastro_produtos SET SCHEMA _backup_ajuste01;
ALTER TABLE public.cadastro_tanka SET SCHEMA _backup_ajuste01;

COMMIT;
