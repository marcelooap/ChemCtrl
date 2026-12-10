-- =============================================================================
-- 087e_ids_usuario_texto_e_ressincronizacao.sql
--
-- 1) IDs de usuário do ChemCtrl (autenticação customizada) não são UUID
--    (ex.: '6a3d21fbafa37b555490c770'). Converte para text, igual ao padrão de
--    01_vasilhames / 01_lista_producoes:
--      01_transbordos.operador_usuario_id, 01_transbordos.created_by_id,
--      01_expedicao.created_by_id
-- 2) Ressincroniza public."01_transbordos" (origem_modulo = 'TRANSBORDO') com
--    public.t_transbordos: atualiza registros editados em produção após a
--    migração e insere registros novos. Reexecutável (use no dia da virada).
--    Se um código da produção já estiver em uso por registro criado direto em
--    01_transbordos, o da produção mantém o código e o outro é renumerado.
--
-- NÃO altera t_transbordos nem ind_transbordo_ind. NÃO exclui nada.
-- Pré-requisito: 087a (e 087d) aplicados. Depois rode novamente o 087c.
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
  IF to_regclass('public."01_transbordos"') IS NULL
     OR to_regclass('public."01_expedicao"') IS NULL THEN
    RAISE EXCEPTION '087e: tabelas novas não existem. Execute primeiro o 087a.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. IDs de usuário como text (conversão uuid -> text preserva todos os valores)
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_transbordos"
  ALTER COLUMN operador_usuario_id TYPE text USING operador_usuario_id::text,
  ALTER COLUMN created_by_id       TYPE text USING created_by_id::text;

ALTER TABLE public."01_expedicao"
  ALTER COLUMN created_by_id TYPE text USING created_by_id::text;

-- ---------------------------------------------------------------------------
-- 2. Helpers de conversão (mesmos do 087a)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.safe_jsonb_array(p_val text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_parsed jsonb;
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN '[]'::jsonb;
  END IF;
  v_parsed := p_val::jsonb;
  FOR i IN 1..2 LOOP
    EXIT WHEN jsonb_typeof(v_parsed) <> 'string';
    v_parsed := (v_parsed #>> '{}')::jsonb;
  END LOOP;
  IF jsonb_typeof(v_parsed) = 'array' THEN
    RETURN v_parsed;
  END IF;
  RETURN '[]'::jsonb;
EXCEPTION WHEN OTHERS THEN
  RETURN '[]'::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_numeric(p_val text)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text;
BEGIN
  IF p_val IS NULL THEN
    RETURN NULL;
  END IF;
  v_clean := replace(btrim(p_val), ',', '.');
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;
  RETURN v_clean::numeric;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_date(p_val text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN left(btrim(p_val), 10)::date;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_uuid(p_val text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  IF btrim(p_val) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN btrim(p_val)::uuid;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.safe_timestamptz(p_val text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN btrim(p_val)::timestamptz;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Foto atual de t_transbordos já convertida para o formato novo
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _tmp_tb_legado ON COMMIT DROP AS
SELECT
  t.id::text::uuid AS id,
  btrim(t.codigo_transbordo::text) AS codigo_transbordo,
  COALESCE(
    pg_temp.safe_date(t.data::text),
    pg_temp.safe_timestamptz(t.created_at::text)::date,
    current_date
  ) AS data,
  COALESCE(
    (
      SELECT c.id
        FROM public."01_clientes" c
       WHERE c.id::text = pg_temp.safe_uuid(t.cliente_id::text)::text
    ),
    (
      SELECT CASE WHEN COUNT(*) = 1 THEN MIN(c.id::text)::uuid ELSE NULL END
        FROM public."01_clientes" c
       WHERE lower(btrim(c.nome::text)) = lower(btrim(COALESCE(t.cliente_nome::text, '')))
    )
  ) AS cliente_id,
  NULLIF(btrim(t.cliente_nome::text), '') AS cliente_nome,
  (
    SELECT p.id
      FROM public."01_cadastro_produtos" p
     WHERE p.id::text = pg_temp.safe_uuid(t.produto_id::text)::text
  ) AS produto_id,
  NULLIF(btrim(t.produto_nome::text), '') AS produto_nome,
  NULLIF(btrim(t.produto_codigo::text), '') AS produto_codigo,
  pg_temp.safe_numeric(t.densidade::text) AS densidade,
  COALESCE(pg_temp.safe_numeric(t.volume_total::text), 0) AS volume_total,
  COALESCE(pg_temp.safe_numeric(t.massa_total::text), 0) AS massa_total,
  pg_temp.safe_jsonb_array(t.operadores::text) AS operadores,
  NULLIF(btrim(t.operador_usuario_id::text), '') AS operador_usuario_id,
  NULLIF(t.observacoes::text, '') AS observacoes,
  pg_temp.safe_jsonb_array(t.origens::text) AS origens,
  pg_temp.safe_jsonb_array(t.destinos::text) AS destinos,
  COALESCE(pg_temp.safe_timestamptz(t.created_at::text), now()) AS created_at,
  COALESCE(
    pg_temp.safe_timestamptz(t.updated_at::text),
    pg_temp.safe_timestamptz(t.created_at::text),
    now()
  ) AS updated_at
FROM public.t_transbordos t;

CREATE TEMP TABLE IF NOT EXISTS _tmp_resync_result (acao text, qtd integer);
TRUNCATE _tmp_resync_result;

-- ---------------------------------------------------------------------------
-- 4. Conflito de código: o registro da produção (legado) mantém o código e o
--    registro criado direto em 01_transbordos recebe o próximo T### livre.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_max_t integer;
  r       record;
  v_novo  text;
  v_qtd   integer := 0;
BEGIN
  SELECT COALESCE(MAX((regexp_match(upper(c), '^T([0-9]+)$'))[1]::integer), 0)
    INTO v_max_t
    FROM (
      SELECT codigo_transbordo AS c FROM public."01_transbordos"
      UNION ALL
      SELECT codigo_transbordo FROM _tmp_tb_legado
    ) codigos
   WHERE c ~* '^T[0-9]+$';

  IF v_max_t > 0 AND v_max_t > (SELECT last_value FROM public.seq_01_transbordos_codigo) THEN
    PERFORM setval('public.seq_01_transbordos_codigo', v_max_t, true);
  END IF;

  FOR r IN
    SELECT n.id, n.codigo_transbordo
      FROM public."01_transbordos" n
      JOIN _tmp_tb_legado l ON l.codigo_transbordo = n.codigo_transbordo AND l.id <> n.id
     WHERE NOT EXISTS (SELECT 1 FROM _tmp_tb_legado x WHERE x.id = n.id)
     ORDER BY n.created_at
  LOOP
    v_novo := public.allocate_transbordo_codigo();

    UPDATE public."01_transbordos" SET codigo_transbordo = v_novo WHERE id = r.id;

    UPDATE public."01_vasilhames"
       SET numero_op = v_novo
     WHERE transbordo_id::text = r.id::text
       AND numero_op = r.codigo_transbordo;

    RAISE NOTICE '087e: % (criado no sistema novo) renumerado para %', r.codigo_transbordo, v_novo;
    INSERT INTO _tmp_resync_result VALUES ('renumerado ' || r.codigo_transbordo || ' -> ' || v_novo, 1);
    v_qtd := v_qtd + 1;
  END LOOP;

  INSERT INTO _tmp_resync_result VALUES ('renumerados', v_qtd);
END $$;

-- ---------------------------------------------------------------------------
-- 5. Atualiza registros alterados e insere registros novos
-- ---------------------------------------------------------------------------

WITH upd AS (
  UPDATE public."01_transbordos" n
     SET codigo_transbordo   = l.codigo_transbordo,
         data                = l.data,
         cliente_id          = l.cliente_id,
         cliente_nome        = l.cliente_nome,
         produto_id          = l.produto_id,
         produto_nome        = l.produto_nome,
         produto_codigo      = l.produto_codigo,
         densidade           = l.densidade,
         volume_total        = l.volume_total,
         massa_total         = l.massa_total,
         operadores          = l.operadores,
         operador_usuario_id = l.operador_usuario_id,
         observacoes         = l.observacoes,
         origens             = l.origens,
         destinos            = l.destinos,
         created_by_id       = COALESCE(n.created_by_id, l.operador_usuario_id)
    FROM _tmp_tb_legado l
   WHERE n.id = l.id
     AND n.origem_modulo = 'TRANSBORDO'
     AND (
       n.codigo_transbordo, n.data, n.cliente_id, n.cliente_nome, n.produto_id,
       n.produto_nome, n.produto_codigo, n.densidade, n.volume_total, n.massa_total,
       n.operadores, n.operador_usuario_id, n.observacoes, n.origens, n.destinos
     ) IS DISTINCT FROM (
       l.codigo_transbordo, l.data, l.cliente_id, l.cliente_nome, l.produto_id,
       l.produto_nome, l.produto_codigo, l.densidade, l.volume_total, l.massa_total,
       l.operadores, l.operador_usuario_id, l.observacoes, l.origens, l.destinos
     )
  RETURNING 1
)
INSERT INTO _tmp_resync_result SELECT 'atualizados', count(*) FROM upd;

WITH ins AS (
  INSERT INTO public."01_transbordos" (
    id, codigo_transbordo, origem_modulo, data,
    cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo, densidade,
    volume_total, massa_total, operadores, operador_usuario_id, observacoes,
    origens, destinos, validacao, created_by_id, created_at, updated_at
  )
  SELECT
    l.id, l.codigo_transbordo, 'TRANSBORDO', l.data,
    l.cliente_id, l.cliente_nome, l.produto_id, l.produto_nome, l.produto_codigo, l.densidade,
    l.volume_total, l.massa_total, l.operadores, l.operador_usuario_id, l.observacoes,
    l.origens, l.destinos, 'VALIDADO', l.operador_usuario_id, l.created_at, l.updated_at
  FROM _tmp_tb_legado l
  WHERE NOT EXISTS (SELECT 1 FROM public."01_transbordos" n WHERE n.id = l.id)
  RETURNING 1
)
INSERT INTO _tmp_resync_result SELECT 'inseridos', count(*) FROM ins;

INSERT INTO _tmp_resync_result
SELECT 'somente_no_novo (excluídos na produção — NÃO removidos)', count(*)
  FROM public."01_transbordos" n
 WHERE n.origem_modulo = 'TRANSBORDO'
   AND NOT EXISTS (SELECT 1 FROM _tmp_tb_legado l WHERE l.id = n.id);

-- Sequência de códigos acompanha o maior T### existente
DO $$
DECLARE
  v_max_t integer;
BEGIN
  SELECT COALESCE(MAX((regexp_match(upper(codigo_transbordo), '^T([0-9]+)$'))[1]::integer), 0)
    INTO v_max_t
    FROM public."01_transbordos"
   WHERE codigo_transbordo ~* '^T[0-9]+$';

  IF v_max_t > (SELECT last_value FROM public.seq_01_transbordos_codigo) THEN
    PERFORM setval('public.seq_01_transbordos_codigo', v_max_t, true);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Conferência antes do COMMIT (aborta tudo se não bater)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_massa_legado numeric;
  v_massa_novo   numeric;
  v_op_legado    integer;
  v_op_novo      integer;
BEGIN
  SELECT sum(massa_total), count(operador_usuario_id)
    INTO v_massa_legado, v_op_legado
    FROM _tmp_tb_legado;

  SELECT sum(n.massa_total), count(n.operador_usuario_id)
    INTO v_massa_novo, v_op_novo
    FROM public."01_transbordos" n
   WHERE n.origem_modulo = 'TRANSBORDO'
     AND EXISTS (SELECT 1 FROM _tmp_tb_legado l WHERE l.id = n.id);

  IF v_massa_legado IS DISTINCT FROM v_massa_novo THEN
    RAISE EXCEPTION '087e: massa divergente após ressincronização (legado %, novo %).', v_massa_legado, v_massa_novo;
  END IF;

  IF v_op_legado <> v_op_novo THEN
    RAISE EXCEPTION '087e: operador_usuario_id divergente (legado %, novo %).', v_op_legado, v_op_novo;
  END IF;
END $$;

COMMIT;

SELECT acao, qtd FROM _tmp_resync_result ORDER BY acao;
