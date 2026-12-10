-- =============================================================================
-- 083_01_vasilhames_id_registro.sql
-- Reestruturação física de public."01_vasilhames" para posicionar `id_registro`
-- como a 2ª coluna da tabela (logo após `id`) e remover `codigo` e `registration_id`.
--
-- Funciona tanto se a versão anterior da 083 já tiver sido rodada quanto se
-- ainda não tiver sido rodada.
--
-- Estratégia NÃO-DESTRUTIVA (transacional, sem DROP TABLE):
--   1. Cria public."01_vasilhames_new" com as 38 colunas na ordem física alvo
--      (01: id, 02: id_registro, 03: origem, ..., 38: updated_at).
--   2. Copia integralmente todos os registros, preservando id_registro já atribuído
--      (ou gerando sequencialmente 1..N por created_at, id).
--   3. Valida paridade exata de contagem (aborta em caso de divergência).
--   4. Redireciona FKs dependentes para a nova tabela e realiza swap:
--      01_vasilhames -> 01_vasilhames_legacy_083
--      01_vasilhames_new -> 01_vasilhames
--   5. Ajusta sequence, índices, trigger updated_at, RLS, policy e Realtime.
--   6. Notifica PostgREST para recarregar o schema.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NULL THEN
    RAISE EXCEPTION '083: tabela public."01_vasilhames" não encontrada.';
  END IF;

  IF to_regclass('public."01_vasilhames_new"') IS NOT NULL THEN
    RAISE EXCEPTION '083: tabela public."01_vasilhames_new" já existe — revise antes de prosseguir.';
  END IF;

  IF to_regclass('public."01_vasilhames_legacy_083"') IS NOT NULL THEN
    RAISE EXCEPTION '083: tabela public."01_vasilhames_legacy_083" já existe — migração já aplicada.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Sequence sequencial para id_registro
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_01_vasilhames_id_registro
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

-- ---------------------------------------------------------------------------
-- 2. Criar public."01_vasilhames_new" com id_registro na posição 02
-- ---------------------------------------------------------------------------
CREATE TABLE public."01_vasilhames_new" (
  -- BLOCO 1 — IDENTIFICAÇÃO E ORIGEM (01..07)
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_registro          bigint NOT NULL DEFAULT nextval('public.seq_01_vasilhames_id_registro'),
  origem               text NOT NULL
    CONSTRAINT chk_01_vasilhames_origem_083
    CHECK (origem IN ('INDUSTRIALIZACAO', 'TRANSBORDO')),
  tipo_origem_cadastro text,
  numero_op            text,
  production_id        text,
  transbordo_id        uuid REFERENCES public.t_transbordos(id) ON DELETE SET NULL,

  -- BLOCO 2 — IDENTIFICAÇÃO FÍSICA (08..10)
  placa                text,
  barril               text,
  tipo                 text,

  -- BLOCO 3 — PRODUTO E CLIENTE (11..17)
  produto_id           uuid,
  produto_nome         text,
  produto_codigo       text,
  cliente_id           uuid,
  cliente_nome         text,
  lote                 text,
  densidade            text,

  -- BLOCO 4 — QUANTIDADES E PESAGEM (18..22)
  volume               numeric NOT NULL DEFAULT 0,
  capacidade           numeric,
  tara                 numeric,
  peso_liquido         numeric,
  peso_bruto           numeric,

  -- BLOCO 5 — CARACTERÍSTICAS E INSPEÇÃO (23..26)
  lacres               text,
  eslinga              text,
  gps                  text,
  menor_teste          date,

  -- BLOCO 6 — OPERAÇÃO E STATUS (27..31)
  observacao           text,
  status               text NOT NULL DEFAULT 'No Pátio'
    CONSTRAINT chk_01_vasilhames_status_083
    CHECK (status IN ('No Pátio', 'Expedido')),
  data_saida           date,
  responsavel          text,
  fracionado           boolean NOT NULL DEFAULT false,

  -- BLOCO 7 — COMPOSIÇÃO E CONTROLE DE SAÍDAS PARCIAIS (32..35)
  composicao           jsonb NOT NULL DEFAULT '[]'::jsonb,
  destino_index        integer,
  original_package_qty integer,
  package_exits        jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- BLOCO 8 — AUDITORIA (36..38)
  created_by_id        text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- FKs dinâmicas para cadastro de produtos e clientes (respeitando renomeações 01_*)
DO $$
DECLARE
  v_prod_table text;
  v_cli_table  text;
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
      'ALTER TABLE public."01_vasilhames_new"
         ADD CONSTRAINT fk_01_vasilhames_produto_id_083
         FOREIGN KEY (produto_id) REFERENCES %s(id) ON DELETE SET NULL NOT VALID',
      v_prod_table
    );
  END IF;

  IF to_regclass('public."01_clientes"') IS NOT NULL THEN
    v_cli_table := 'public."01_clientes"';
  ELSIF to_regclass('public.t_clientes') IS NOT NULL THEN
    v_cli_table := 'public.t_clientes';
  END IF;

  IF v_cli_table IS NOT NULL THEN
    EXECUTE format(
      'ALTER TABLE public."01_vasilhames_new"
         ADD CONSTRAINT fk_01_vasilhames_cliente_id_083
         FOREIGN KEY (cliente_id) REFERENCES %s(id) ON DELETE SET NULL NOT VALID',
      v_cli_table
    );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Copiar integralmente os dados (preserva id_registro existente ou numera 1..N)
-- ---------------------------------------------------------------------------
INSERT INTO public."01_vasilhames_new" (
  id,
  id_registro,
  origem,
  tipo_origem_cadastro,
  numero_op,
  production_id,
  transbordo_id,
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
  v.id,
  COALESCE(
    NULLIF(to_jsonb(v) ->> 'id_registro', '')::bigint,
    ROW_NUMBER() OVER (ORDER BY v.created_at ASC, v.id ASC)
  ) AS id_registro,
  v.origem,
  v.tipo_origem_cadastro,
  COALESCE(
    NULLIF(btrim(v.numero_op), ''),
    NULLIF(btrim(to_jsonb(v) ->> 'codigo'), '')
  ) AS numero_op,
  v.production_id,
  v.transbordo_id,
  v.placa,
  v.barril,
  v.tipo,
  v.produto_id,
  v.produto_nome,
  v.produto_codigo,
  v.cliente_id,
  v.cliente_nome,
  v.lote,
  v.densidade,
  v.volume,
  v.capacidade,
  v.tara,
  v.peso_liquido,
  v.peso_bruto,
  v.lacres,
  v.eslinga,
  v.gps,
  v.menor_teste,
  v.observacao,
  v.status,
  v.data_saida,
  v.responsavel,
  v.fracionado,
  v.composicao,
  v.destino_index,
  v.original_package_qty,
  v.package_exits,
  v.created_by_id,
  v.created_at,
  v.updated_at
FROM public."01_vasilhames" v;

-- ---------------------------------------------------------------------------
-- 4. Validar paridade exata antes do swap
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_old bigint;
  v_new bigint;
BEGIN
  SELECT COUNT(*) INTO v_old FROM public."01_vasilhames";
  SELECT COUNT(*) INTO v_new FROM public."01_vasilhames_new";
  IF v_old <> v_new THEN
    RAISE EXCEPTION '083: divergência de contagem antes do swap (antiga %, nova %).', v_old, v_new;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Remover 01_vasilhames antiga da publicação Realtime, redirecionar FKs e swap
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = '01_vasilhames'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public."01_vasilhames";
  END IF;
END $$;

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
      AND con.confrelid = 'public."01_vasilhames"'::regclass
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s',
      r.tbl,
      r.conname,
      regexp_replace(r.def, 'REFERENCES\s+(public\.)?"01_vasilhames"', 'REFERENCES public."01_vasilhames_new"', 'i')
    );
  END LOOP;
END $$;

ALTER TABLE public."01_vasilhames" RENAME TO "01_vasilhames_legacy_083";
ALTER TABLE public."01_vasilhames_new" RENAME TO "01_vasilhames";

-- ---------------------------------------------------------------------------
-- 6. Sincronizar sequence, recriar índices, trigger, RLS, policy e Realtime
-- ---------------------------------------------------------------------------
SELECT setval(
  'public.seq_01_vasilhames_id_registro',
  COALESCE((SELECT MAX(id_registro) FROM public."01_vasilhames"), 0),
  true
);

ALTER SEQUENCE public.seq_01_vasilhames_id_registro
  OWNED BY public."01_vasilhames".id_registro;

CREATE UNIQUE INDEX uq_01_vasilhames_id_registro_083
  ON public."01_vasilhames" (id_registro);

CREATE INDEX idx_01_vasilhames_origem_created_at_083
  ON public."01_vasilhames" (origem, created_at DESC, id DESC);

CREATE INDEX idx_01_vasilhames_origem_status_083
  ON public."01_vasilhames" (origem, status);

CREATE INDEX idx_01_vasilhames_transbordo_id_083
  ON public."01_vasilhames" (transbordo_id)
  WHERE transbordo_id IS NOT NULL;

CREATE INDEX idx_01_vasilhames_production_id_083
  ON public."01_vasilhames" (production_id)
  WHERE production_id IS NOT NULL;

CREATE INDEX idx_01_vasilhames_numero_op_083
  ON public."01_vasilhames" (numero_op)
  WHERE numero_op IS NOT NULL;

CREATE INDEX idx_01_vasilhames_placa_083
  ON public."01_vasilhames" (placa)
  WHERE placa IS NOT NULL;

CREATE INDEX idx_01_vasilhames_produto_id_083
  ON public."01_vasilhames" (produto_id)
  WHERE produto_id IS NOT NULL;

CREATE INDEX idx_01_vasilhames_cliente_id_083
  ON public."01_vasilhames" (cliente_id)
  WHERE cliente_id IS NOT NULL;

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

COMMENT ON TABLE public."01_vasilhames" IS
  'Tabela unificada de vasilhames/contentores (Industrialização + Transbordo) com id_registro sequencial na posição 02.';
COMMENT ON COLUMN public."01_vasilhames".id_registro IS
  'Número sequencial único (1, 2, 3, ...) por registro de vasilhame. Substitui codigo e registration_id.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public."01_vasilhames";
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
