-- =============================================================================
-- 082_01_vasilhames_unificacao.sql
-- Unificação estrutural das tabelas de vasilhames em public."01_vasilhames":
--   1. public.t_vasilhames             (módulo Transbordo / ChemFlow)
--   2. public.ind_lista_vasilhames     (módulo Industrialização)
--   3. public.ind_composicao_vasilhame (composição multi-OP -> composicao JSONB)
--
-- Estratégia NÃO-DESTRUTIVA (NÃO executa DROP TABLE nas tabelas legadas):
--   1. Guardas de segurança: valida existência das tabelas legadas, ausência de
--      01_vasilhames, validade UUID de todos os IDs da Industrialização e zero
--      colisões de ID entre t_vasilhames e ind_lista_vasilhames.
--   2. Cria public."01_vasilhames" com as 39 colunas na ordem física definitiva.
--   3. Migra todos os registros de t_vasilhames (origem = 'TRANSBORDO',
--      preservando tipo_origem_cadastro e composicao FIFO integralmente).
--   4. Migra todos os registros de ind_lista_vasilhames (origem = 'INDUSTRIALIZACAO',
--      incorporando ind_composicao_vasilhame agrupada em composicao JSONB).
--   5. Valida paridade exata de contagem e composição antes do commit (aborta em
--      caso de divergência).
--   6. Cria índices enxutos (parciais onde aplicável para preservar Disk I/O),
--      trigger de updated_at, RLS, policy e RPC concorrente de composição.
--   7. Redireciona FKs (01_estoque_produtos, t_filtracoes, 01_estoque_ajuste),
--      atualiza funções/RPCs (get_public_coa_data, painel_quitacao_ot,
--      optimistic_update_row, estoque ajuste, views/helpers) e ativa Realtime.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Guardas de segurança
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_invalid_uuid integer;
  v_collisions   integer;
BEGIN
  IF to_regclass('public.t_vasilhames') IS NULL THEN
    RAISE EXCEPTION '082: tabela public.t_vasilhames não encontrada.';
  END IF;

  IF to_regclass('public.ind_lista_vasilhames') IS NULL THEN
    RAISE EXCEPTION '082: tabela public.ind_lista_vasilhames não encontrada.';
  END IF;

  IF to_regclass('public.ind_composicao_vasilhame') IS NULL THEN
    RAISE EXCEPTION '082: tabela public.ind_composicao_vasilhame não encontrada.';
  END IF;

  IF to_regclass('public."01_vasilhames"') IS NOT NULL THEN
    RAISE EXCEPTION '082: tabela public."01_vasilhames" já existe — migração já aplicada ou pendente de revisão.';
  END IF;

  SELECT COUNT(*)
    INTO v_invalid_uuid
    FROM public.ind_lista_vasilhames
   WHERE id IS NULL
      OR id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF v_invalid_uuid > 0 THEN
    RAISE EXCEPTION '082: encontrados % registros em ind_lista_vasilhames com id fora do formato UUID.', v_invalid_uuid;
  END IF;

  SELECT COUNT(*)
    INTO v_collisions
    FROM public.t_vasilhames tv
    JOIN public.ind_lista_vasilhames iv
      ON iv.id::uuid = tv.id;

  IF v_collisions > 0 THEN
    RAISE EXCEPTION '082: encontradas % colisões de UUID entre t_vasilhames e ind_lista_vasilhames.', v_collisions;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Criar public."01_vasilhames" (39 colunas na ordem física definitiva)
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_vasilhames" (
  -- BLOCO 1 — IDENTIFICAÇÃO E ORIGEM (01..08)
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  origem               text NOT NULL
    CONSTRAINT chk_01_vasilhames_origem
    CHECK (origem IN ('INDUSTRIALIZACAO', 'TRANSBORDO')),
  tipo_origem_cadastro text,
  numero_op            text,
  production_id        text,
  transbordo_id        uuid REFERENCES public.t_transbordos(id) ON DELETE SET NULL,
  codigo               text,
  registration_id      numeric,

  -- BLOCO 2 — IDENTIFICAÇÃO FÍSICA (09..11)
  placa                text,
  barril               text,
  tipo                 text,

  -- BLOCO 3 — PRODUTO E CLIENTE (12..18)
  produto_id           uuid,
  produto_nome         text,
  produto_codigo       text,
  cliente_id           uuid REFERENCES public.t_clientes(id) ON DELETE SET NULL,
  cliente_nome         text,
  lote                 text,
  densidade            text,

  -- BLOCO 4 — QUANTIDADES E PESAGEM (19..23)
  volume               numeric NOT NULL DEFAULT 0,
  capacidade           numeric,
  tara                 numeric,
  peso_liquido         numeric,
  peso_bruto           numeric,

  -- BLOCO 5 — CARACTERÍSTICAS E INSPEÇÃO (24..27)
  lacres               text,
  eslinga              text,
  gps                  text,
  menor_teste          date,

  -- BLOCO 6 — OPERAÇÃO E STATUS (28..32)
  observacao           text,
  status               text NOT NULL DEFAULT 'No Pátio'
    CONSTRAINT chk_01_vasilhames_status
    CHECK (status IN ('No Pátio', 'Expedido')),
  data_saida           date,
  responsavel          text,
  fracionado           boolean NOT NULL DEFAULT false,

  -- BLOCO 7 — COMPOSIÇÃO E CONTROLE DE SAÍDAS PARCIAIS (33..36)
  composicao           jsonb NOT NULL DEFAULT '[]'::jsonb,
  destino_index        integer,
  original_package_qty integer,
  package_exits        jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- BLOCO 8 — AUDITORIA (37..39)
  created_by_id        text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- FK dinâmica para o cadastro mestre de produtos (01_cadastro_produtos / cadastro_produtos / t_produtos)
DO $$
DECLARE
  v_prod_table text;
BEGIN
  IF to_regclass('public."01_cadastro_produtos"') IS NOT NULL THEN
    v_prod_table := 'public."01_cadastro_produtos"';
  ELSIF to_regclass('public.cadastro_produtos') IS NOT NULL THEN
    v_prod_table := 'public.cadastro_produtos';
  ELSIF to_regclass('public.t_produtos') IS NOT NULL THEN
    v_prod_table := 'public.t_produtos';
  END IF;

  IF v_prod_table IS NOT NULL THEN
    EXECUTE format(
      'ALTER TABLE public."01_vasilhames"
         ADD CONSTRAINT fk_01_vasilhames_produto_id
         FOREIGN KEY (produto_id) REFERENCES %s(id) ON DELETE SET NULL NOT VALID',
      v_prod_table
    );
  END IF;
END $$;

COMMENT ON TABLE public."01_vasilhames" IS
  'Tabela unificada de vasilhames/contentores (Industrialização + Transbordo). Substitui t_vasilhames, ind_lista_vasilhames e ind_composicao_vasilhame.';
COMMENT ON COLUMN public."01_vasilhames".origem IS
  'Módulo de origem do registro: INDUSTRIALIZACAO ou TRANSBORDO.';
COMMENT ON COLUMN public."01_vasilhames".tipo_origem_cadastro IS
  'Método de criação do registro (ex.: manual, transbordo, envase). Preserva o valor histórico de t_vasilhames.origem.';
COMMENT ON COLUMN public."01_vasilhames".numero_op IS
  'Número da operação de origem: número da OP (Industrialização) ou código do transbordo (Transbordo).';
COMMENT ON COLUMN public."01_vasilhames".composicao IS
  'Composição JSONB unificada: parcelas multi-OP/lote na Industrialização e camadas FIFO de lotes no Transbordo.';

-- ---------------------------------------------------------------------------
-- 2. Migrar registros de public.t_vasilhames (origem = 'TRANSBORDO')
--    Usa to_jsonb(t) para colunas opcionais (original_package_qty, package_exits,
--    observacao) caso alguma migration antiga não tenha sido aplicada no ambiente.
-- ---------------------------------------------------------------------------
INSERT INTO public."01_vasilhames" (
  id,
  origem,
  tipo_origem_cadastro,
  numero_op,
  production_id,
  transbordo_id,
  codigo,
  registration_id,
  placa,
  barril,
  tipo,
  produto_id,
  produto_nome,
  produto_codigo,
  cliente_id,
  cliente_nome,
  lote,
  densidade,
  volume,
  capacidade,
  tara,
  peso_liquido,
  peso_bruto,
  lacres,
  eslinga,
  gps,
  menor_teste,
  observacao,
  status,
  data_saida,
  responsavel,
  fracionado,
  composicao,
  destino_index,
  original_package_qty,
  package_exits,
  created_by_id,
  created_at,
  updated_at
)
SELECT
  t.id,
  'TRANSBORDO' AS origem,
  COALESCE(
    NULLIF(btrim(t.origem), ''),
    CASE WHEN t.transbordo_id IS NOT NULL THEN 'transbordo' ELSE 'manual' END
  ) AS tipo_origem_cadastro,
  t.numero_op,
  NULL::text AS production_id,
  t.transbordo_id,
  t.codigo,
  NULL::numeric AS registration_id,
  t.placa,
  t.barril,
  t.tipo,
  t.produto_id,
  t.produto_nome,
  t.produto_codigo,
  t.cliente_id,
  t.cliente_nome,
  t.lote,
  t.densidade,
  COALESCE(t.volume, 0),
  t.capacidade,
  t.tara,
  t.peso_liquido,
  t.peso_bruto,
  t.lacres,
  t.eslinga,
  t.gps,
  t.menor_teste,
  (to_jsonb(t) ->> 'observacao')::text,
  COALESCE(NULLIF(btrim(t.status), ''), 'No Pátio'),
  t.data_saida,
  t.responsavel,
  COALESCE(t.fracionado, false),
  CASE
    WHEN jsonb_typeof(t.composicao) = 'array' THEN t.composicao
    ELSE '[]'::jsonb
  END,
  t.destino_index,
  NULLIF(to_jsonb(t) ->> 'original_package_qty', '')::integer,
  CASE
    WHEN jsonb_typeof(to_jsonb(t) -> 'package_exits') = 'array'
      THEN to_jsonb(t) -> 'package_exits'
    ELSE '[]'::jsonb
  END,
  NULL::text AS created_by_id,
  COALESCE(t.created_at, now()),
  COALESCE(t.updated_at, t.created_at, now())
FROM public.t_vasilhames t;

-- ---------------------------------------------------------------------------
-- 3. Migrar registros de public.ind_lista_vasilhames (origem = 'INDUSTRIALIZACAO')
--    incorporando public.ind_composicao_vasilhame em composicao JSONB.
-- ---------------------------------------------------------------------------
WITH comp_por_vasilhame AS (
  SELECT
    o.container_id::uuid AS vasilhame_id,
    jsonb_agg(
      jsonb_build_object(
        'id',             o.id,
        'production_id',  o.production_id,
        'numero_op',      o.op_number,
        'lote',           o.lot,
        'volume_inicial', COALESCE(o.initial_volume, 0),
        'volume_atual',   COALESCE(o.volume, 0),
        'operador',       o.operator,
        'created_at',     o.created_date,
        'updated_at',     o.updated_date
      )
      ORDER BY COALESCE(o.created_date, '1970-01-01'::timestamptz) ASC, o.id ASC
    ) AS composicao_json
  FROM public.ind_composicao_vasilhame o
  JOIN public.ind_lista_vasilhames iv
    ON iv.id = o.container_id
  GROUP BY o.container_id::uuid
)
INSERT INTO public."01_vasilhames" (
  id,
  origem,
  tipo_origem_cadastro,
  numero_op,
  production_id,
  transbordo_id,
  codigo,
  registration_id,
  placa,
  barril,
  tipo,
  produto_id,
  produto_nome,
  produto_codigo,
  cliente_id,
  cliente_nome,
  lote,
  densidade,
  volume,
  capacidade,
  tara,
  peso_liquido,
  peso_bruto,
  lacres,
  eslinga,
  gps,
  menor_teste,
  observacao,
  status,
  data_saida,
  responsavel,
  fracionado,
  composicao,
  destino_index,
  original_package_qty,
  package_exits,
  created_by_id,
  created_at,
  updated_at
)
SELECT
  i.id::uuid,
  'INDUSTRIALIZACAO' AS origem,
  CASE
    WHEN i.production_id IS NOT NULL OR NULLIF(btrim(i.op_number), '') IS NOT NULL
      THEN 'envase'
    ELSE 'manual'
  END AS tipo_origem_cadastro,
  i.op_number,
  i.production_id,
  NULL::uuid AS transbordo_id,
  NULL::text AS codigo,
  i.registration_id,
  i.container_number,
  i.barril_number,
  i.type,
  NULL::uuid AS produto_id,
  i.product,
  NULL::text AS produto_codigo,
  NULL::uuid AS cliente_id,
  i.client,
  i.lot,
  NULL::text AS densidade,
  COALESCE(i.volume, 0),
  NULL::numeric AS capacidade,
  i.tare,
  i.net_weight,
  i.gross_weight,
  i.seals,
  i.sling,
  i.gps,
  i.min_test_date,
  NULL::text AS observacao,
  COALESCE(NULLIF(btrim(i.status), ''), 'No Pátio'),
  i.departure_date,
  i.operator,
  COALESCE((to_jsonb(i) ->> 'is_fractional')::boolean, false),
  COALESCE(c.composicao_json, '[]'::jsonb),
  NULL::integer AS destino_index,
  NULLIF(to_jsonb(i) ->> 'original_package_qty', '')::integer,
  CASE
    WHEN jsonb_typeof(to_jsonb(i) -> 'package_exits') = 'array'
      THEN to_jsonb(i) -> 'package_exits'
    ELSE '[]'::jsonb
  END,
  i.created_by_id,
  COALESCE(i.created_date, now()),
  COALESCE(i.updated_date, i.created_date, now())
FROM public.ind_lista_vasilhames i
LEFT JOIN comp_por_vasilhame c
  ON c.vasilhame_id = i.id::uuid;

-- ---------------------------------------------------------------------------
-- 4. Validação transacional de paridade (aborta em caso de divergência)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_cnt_tv       bigint;
  v_cnt_iv       bigint;
  v_cnt_new_tb   bigint;
  v_cnt_new_ind  bigint;
  v_cnt_comp_src bigint;
  v_cnt_comp_dst bigint;
BEGIN
  SELECT COUNT(*) INTO v_cnt_tv FROM public.t_vasilhames;
  SELECT COUNT(*) INTO v_cnt_iv FROM public.ind_lista_vasilhames;
  SELECT COUNT(*) INTO v_cnt_new_tb  FROM public."01_vasilhames" WHERE origem = 'TRANSBORDO';
  SELECT COUNT(*) INTO v_cnt_new_ind FROM public."01_vasilhames" WHERE origem = 'INDUSTRIALIZACAO';

  IF v_cnt_new_tb <> v_cnt_tv THEN
    RAISE EXCEPTION '082: divergência na migração de t_vasilhames (esperado %, migrado %).', v_cnt_tv, v_cnt_new_tb;
  END IF;

  IF v_cnt_new_ind <> v_cnt_iv THEN
    RAISE EXCEPTION '082: divergência na migração de ind_lista_vasilhames (esperado %, migrado %).', v_cnt_iv, v_cnt_new_ind;
  END IF;

  SELECT COUNT(*)
    INTO v_cnt_comp_src
    FROM public.ind_composicao_vasilhame o
    JOIN public.ind_lista_vasilhames iv ON iv.id = o.container_id;

  SELECT COALESCE(SUM(jsonb_array_length(composicao)), 0)
    INTO v_cnt_comp_dst
    FROM public."01_vasilhames"
   WHERE origem = 'INDUSTRIALIZACAO';

  IF v_cnt_comp_dst <> v_cnt_comp_src THEN
    RAISE EXCEPTION '082: divergência na migração de ind_composicao_vasilhame (esperado %, migrado %).', v_cnt_comp_src, v_cnt_comp_dst;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Índices enxutos (parciais onde aplicável para menor consumo de Disk I/O)
--    OBS: NÃO criar UNIQUE em placa, barril ou (placa, barril).
-- ---------------------------------------------------------------------------
CREATE INDEX idx_01_vasilhames_origem_created_at
  ON public."01_vasilhames" (origem, created_at DESC, id DESC);

CREATE INDEX idx_01_vasilhames_origem_status
  ON public."01_vasilhames" (origem, status);

CREATE INDEX idx_01_vasilhames_transbordo_id
  ON public."01_vasilhames" (transbordo_id)
  WHERE transbordo_id IS NOT NULL;

CREATE INDEX idx_01_vasilhames_production_id
  ON public."01_vasilhames" (production_id)
  WHERE production_id IS NOT NULL;

CREATE INDEX idx_01_vasilhames_numero_op
  ON public."01_vasilhames" (numero_op)
  WHERE numero_op IS NOT NULL;

CREATE INDEX idx_01_vasilhames_placa
  ON public."01_vasilhames" (placa)
  WHERE placa IS NOT NULL;

CREATE INDEX idx_01_vasilhames_produto_id
  ON public."01_vasilhames" (produto_id)
  WHERE produto_id IS NOT NULL;

CREATE INDEX idx_01_vasilhames_cliente_id
  ON public."01_vasilhames" (cliente_id)
  WHERE cliente_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Trigger updated_at + RLS + Policy
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_01_vasilhames_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_vasilhames_set_updated_at ON public."01_vasilhames";
CREATE TRIGGER trg_01_vasilhames_set_updated_at
  BEFORE UPDATE ON public."01_vasilhames"
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_01_vasilhames_set_updated_at();

ALTER TABLE public."01_vasilhames" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS allow_all_01_vasilhames ON public."01_vasilhames";
CREATE POLICY allow_all_01_vasilhames
  ON public."01_vasilhames"
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 7. RPC concorrente para mutação atômica de 01_vasilhames.composicao
--    Usa SELECT ... FOR UPDATE (row-level lock) evitando sobrescrita concorrente.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vasilhame_mutate_composicao(
  p_vasilhame_id uuid,
  p_action       text,
  p_item         jsonb DEFAULT NULL,
  p_item_id      text  DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_comp    jsonb;
  v_next    jsonb;
  v_item    jsonb;
  v_now     timestamptz := now();
  v_id      text;
BEGIN
  SELECT composicao
    INTO v_comp
    FROM public."01_vasilhames"
   WHERE id = p_vasilhame_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vasilhame % não encontrado em 01_vasilhames', p_vasilhame_id;
  END IF;

  IF v_comp IS NULL OR jsonb_typeof(v_comp) <> 'array' THEN
    v_comp := '[]'::jsonb;
  END IF;

  IF p_action = 'append' THEN
    v_id := COALESCE(NULLIF(btrim(p_item ->> 'id'), ''), gen_random_uuid()::text);
    v_item := COALESCE(p_item, '{}'::jsonb)
      || jsonb_build_object(
           'id',         v_id,
           'created_at', COALESCE(p_item -> 'created_at', to_jsonb(v_now)),
           'updated_at', to_jsonb(v_now)
         );
    v_next := v_comp || jsonb_build_array(v_item);

  ELSIF p_action = 'update' THEN
    v_id := COALESCE(NULLIF(btrim(p_item_id), ''), NULLIF(btrim(p_item ->> 'id'), ''));
    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN elem ->> 'id' = v_id THEN
            elem || COALESCE(p_item, '{}'::jsonb) || jsonb_build_object('updated_at', to_jsonb(v_now))
          ELSE elem
        END
      ),
      '[]'::jsonb
    )
    INTO v_next
    FROM jsonb_array_elements(v_comp) AS elem;

  ELSIF p_action = 'delete' THEN
    v_id := COALESCE(NULLIF(btrim(p_item_id), ''), NULLIF(btrim(p_item ->> 'id'), ''));
    SELECT COALESCE(
      jsonb_agg(elem),
      '[]'::jsonb
    )
    INTO v_next
    FROM jsonb_array_elements(v_comp) AS elem
    WHERE elem ->> 'id' IS DISTINCT FROM v_id;

  ELSIF p_action = 'clear' THEN
    v_next := '[]'::jsonb;

  ELSIF p_action = 'replace' THEN
    v_next := CASE
      WHEN p_item IS NOT NULL AND jsonb_typeof(p_item) = 'array' THEN p_item
      ELSE '[]'::jsonb
    END;

  ELSE
    RAISE EXCEPTION 'Ação inválida em vasilhame_mutate_composicao: %', p_action;
  END IF;

  UPDATE public."01_vasilhames"
     SET composicao = v_next,
         updated_at = v_now
   WHERE id = p_vasilhame_id;

  RETURN v_next;
END;
$$;

GRANT EXECUTE ON FUNCTION public.vasilhame_mutate_composicao(uuid, text, jsonb, text)
  TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. Redirecionar FKs de tabelas dependentes para public."01_vasilhames"(id)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT
      con.conname,
      con.conrelid::regclass AS tbl,
      pg_get_constraintdef(con.oid) AS def
    FROM pg_constraint con
    WHERE con.contype = 'f'
      AND con.confrelid = 'public.t_vasilhames'::regclass
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s',
      r.tbl,
      r.conname,
      regexp_replace(r.def, 'REFERENCES\s+(public\.)?t_vasilhames\b', 'REFERENCES public."01_vasilhames"', 'i')
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 9. Atualizar funções/RPCs dependentes para consultar public."01_vasilhames"
-- ---------------------------------------------------------------------------
-- 9a. get_public_coa_data (usa placa/barril/numero_op em 01_vasilhames)
DO $$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'get_public_coa_data'
   LIMIT 1;

  IF v_def IS NOT NULL AND v_def ~* 'ind_lista_vasilhames' THEN
    v_new := regexp_replace(v_def, '\m(public\.)?ind_lista_vasilhames\M', 'public."01_vasilhames"', 'gi');
    v_new := regexp_replace(v_new, '\mc\.container_number\M', 'c.placa', 'gi');
    v_new := regexp_replace(v_new, '\mc\.barril_number\M', 'c.barril', 'gi');
    v_new := regexp_replace(v_new, '\mc\.op_number\M', 'c.numero_op', 'gi');
    EXECUTE v_new;
  END IF;
END $$;

-- 9b. painel_quitacao_ot (usa placa/barril/numero_op em 01_vasilhames)
DO $$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'painel_quitacao_ot'
   LIMIT 1;

  IF v_def IS NOT NULL AND v_def ~* 'ind_lista_vasilhames' THEN
    v_new := regexp_replace(v_def, '\m(public\.)?ind_lista_vasilhames\M', 'public."01_vasilhames"', 'gi');
    v_new := regexp_replace(v_new, '\mc\.container_number\M', 'c.placa', 'gi');
    v_new := regexp_replace(v_new, '\mc\.barril_number\M', 'c.barril', 'gi');
    v_new := regexp_replace(v_new, '\mc\.op_number\M', 'c.numero_op', 'gi');
    EXECUTE v_new;
  END IF;
END $$;

-- 9c. Demais funções/RPCs que referenciam public.t_vasilhames diretamente
--     (ex.: t_estoque_ajuste_*, ep_lote_json, optimistic_update_row)
DO $$
DECLARE
  r     record;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, pg_get_functiondef(p.oid) AS def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND p.proname NOT IN ('fn_01_vasilhames_set_updated_at', 'vasilhame_mutate_composicao')
      AND pg_get_functiondef(p.oid) ~* '\m(public\.)?t_vasilhames\M'
  LOOP
    IF r.proname = 'optimistic_update_row' THEN
      v_new := replace(r.def, '''ind_lista_vasilhames''', '''01_vasilhames''');
      v_new := replace(v_new, '''t_vasilhames''', '''01_vasilhames''');
      v_new := replace(
        v_new,
        'WHEN p_table LIKE ''t_%'' THEN ''updated_at''',
        'WHEN p_table LIKE ''t_%'' OR p_table = ''01_vasilhames'' THEN ''updated_at'''
      );
    ELSE
      v_new := regexp_replace(
        r.def,
        '\m(public\.)?t_vasilhames\M',
        'public."01_vasilhames"',
        'gi'
      );
    END IF;
    EXECUTE v_new;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Publicar no Supabase Realtime e recarregar schema do PostgREST
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
         FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = '01_vasilhames'
     )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public."01_vasilhames";
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
