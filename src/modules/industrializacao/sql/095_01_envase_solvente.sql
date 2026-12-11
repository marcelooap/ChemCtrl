-- =============================================================================
-- 095_01_envase_solvente.sql
-- Criação da tabela public."01_envase_solvente" para controle individualizado
-- de tanques e vasilhames de destino no recebimento/envase de matérias-primas
-- de origem GRANEL, vinculada à tabela public."01_estoque_produtos".
--
-- Também cria as RPCs transacionais atômicas:
--   1. public.registrar_entrada_granel_envase_solvente(p_entrada jsonb, p_destinos jsonb)
--   2. public.atualizar_envase_solvente_pendente(p_id_entrada bigint, p_destinos jsonb)
--   3. public.excluir_entrada_granel_pendente(p_id_entrada bigint)
--
-- OBSERVAÇÃO DE TIPO DA FK:
--   Em public."01_estoque_produtos", a chave primária `id` é do tipo `bigint`
--   (conforme migration 078_estoque_produtos_reestruturacao.sql e 079_rename_*).
--   Portanto, `01_envase_solvente.id_entrada` foi definida como `bigint` para
--   garantir 100% de compatibilidade referencial com `01_estoque_produtos(id)`.
--
-- NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA. Idempotente e transacional.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Guardas de segurança
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF to_regclass('public."01_estoque_produtos"') IS NULL THEN
    RAISE EXCEPTION '095: tabela public."01_estoque_produtos" não encontrada.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Tabela public."01_envase_solvente" (14 colunas na ordem exata especificada)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public."01_envase_solvente" (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  id_entrada          bigint      NOT NULL,
  lote                text,
  n_placa             text,
  n_barril            text,
  volume              numeric     CHECK (volume IS NULL OR volume >= 0),
  densidade           numeric     CHECK (densidade IS NULL OR densidade > 0),
  densidade_tabelada  boolean     NOT NULL DEFAULT false,
  massa               numeric     CHECK (massa IS NULL OR massa >= 0),
  lacres              text,
  tara                numeric     CHECK (tara IS NULL OR tara >= 0),
  gps                 text,
  menor_teste         text,
  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_01_envase_solvente_id_entrada
    FOREIGN KEY (id_entrada)
    REFERENCES public."01_estoque_produtos"(id)
    ON DELETE RESTRICT
);

COMMENT ON TABLE public."01_envase_solvente" IS
  'Registros individuais dos tanques e vasilhames de destino no envase de matérias-primas de origem GRANEL. Relacionamento 1:N com 01_estoque_produtos.';
COMMENT ON COLUMN public."01_envase_solvente".id IS
  'Identificador único (UUID) de cada registro individual de envase.';
COMMENT ON COLUMN public."01_envase_solvente".id_entrada IS
  'Chave estrangeira (bigint) referenciando public."01_estoque_produtos"(id). Múltiplos tanques compartilham o mesmo id_entrada.';
COMMENT ON COLUMN public."01_envase_solvente".lote IS
  'Lote da matéria-prima recebida correspondente ao tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".n_placa IS
  'Placa do veículo ou identificação do tanque, quando aplicável.';
COMMENT ON COLUMN public."01_envase_solvente".n_barril IS
  'Número ou identificação individual do tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".volume IS
  'Volume (L) armazenado no tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".densidade IS
  'Densidade do produto utilizada no envase, quando informada.';
COMMENT ON COLUMN public."01_envase_solvente".densidade_tabelada IS
  'Indica se a densidade utilizada é tabelada no cadastro do produto.';
COMMENT ON COLUMN public."01_envase_solvente".massa IS
  'Massa (kg) correspondente ao conteúdo do tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".lacres IS
  'Identificação dos lacres do tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".tara IS
  'Tara (kg) do tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".gps IS
  'Identificação ou coordenadas GPS do tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".menor_teste IS
  'Informação referente ao menor teste do tanque/vasilhame.';
COMMENT ON COLUMN public."01_envase_solvente".created_at IS
  'Data e hora de criação do registro.';

-- Índice obrigatório em id_entrada para consultas rápidas 1:N
CREATE INDEX IF NOT EXISTS idx_01_envase_solvente_id_entrada
  ON public."01_envase_solvente" (id_entrada);

-- Índices parciais para busca rápida do último envase por tanque (placa/barril)
CREATE INDEX IF NOT EXISTS idx_01_envase_solvente_n_placa_created_at
  ON public."01_envase_solvente" (upper(btrim(n_placa)), created_at DESC)
  WHERE n_placa IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_01_envase_solvente_n_barril_created_at
  ON public."01_envase_solvente" (upper(btrim(n_barril)), created_at DESC)
  WHERE n_barril IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Segurança: RLS, políticas e permissões (padrão ChemCtrl 090_seguranca)
-- ---------------------------------------------------------------------------
ALTER TABLE public."01_envase_solvente" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_01_envase_solvente" ON public."01_envase_solvente";
DROP POLICY IF EXISTS "rls_01_envase_solvente_session" ON public."01_envase_solvente";

DO $$
BEGIN
  IF to_regprocedure('public.has_valid_app_session()') IS NOT NULL THEN
    CREATE POLICY "rls_01_envase_solvente_session"
      ON public."01_envase_solvente"
      FOR ALL
      TO anon, authenticated
      USING (public.has_valid_app_session())
      WITH CHECK (public.has_valid_app_session());
  ELSE
    CREATE POLICY "allow_all_01_envase_solvente"
      ON public."01_envase_solvente"
      FOR ALL
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public."01_envase_solvente"
  TO anon, authenticated, service_role;

ALTER TABLE public."01_envase_solvente" REPLICA IDENTITY FULL;

-- ---------------------------------------------------------------------------
-- 3. RPC atômica: grava entrada principal em 01_estoque_produtos + N destinos
--    em 01_envase_solvente dentro da MESMA transação PostgreSQL.
--    Qualquer erro em qualquer destino desfaz 100% da operação (rollback).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_entrada_granel_envase_solvente(
  p_entrada  jsonb,
  p_destinos jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_origem          text;
  v_tipo_rec        text;
  v_validacao       text;
  v_id_entrada_code text;
  v_legacy_ent_id   uuid;
  v_legacy_mp_id    text;
  v_produto_id      uuid;
  v_cliente_id      uuid;
  v_saldo_inicial   numeric;
  v_saldo_embalado  numeric;
  v_saldo_tanque    numeric;
  v_saldo_tanka     numeric;
  v_qtd_nota        numeric;
  v_entrada_row     public."01_estoque_produtos"%ROWTYPE;
  v_dest            jsonb;
  v_envase_row      public."01_envase_solvente"%ROWTYPE;
  v_envases         jsonb := '[]'::jsonb;
BEGIN
  -- Validação de sessão customizada do ChemCtrl (quando ativa)
  IF to_regprocedure('public.has_valid_app_session()') IS NOT NULL
     AND NOT public.has_valid_app_session() THEN
    RAISE EXCEPTION 'FORBIDDEN: sessão inválida ou expirada.';
  END IF;

  IF p_entrada IS NULL OR jsonb_typeof(p_entrada) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD: dados gerais da entrada são obrigatórios.';
  END IF;

  IF p_destinos IS NULL OR jsonb_typeof(p_destinos) <> 'array' OR jsonb_array_length(p_destinos) = 0 THEN
    RAISE EXCEPTION 'INVALID_DESTINOS: informe ao menos um tanque/vasilhame de destino.';
  END IF;

  v_origem := upper(btrim(coalesce(p_entrada->>'origem', '')));
  IF v_origem <> 'MATERIA_PRIMA' THEN
    RAISE EXCEPTION 'INVALID_ORIGEM: 01_envase_solvente aplica-se exclusivamente a MATERIA_PRIMA.';
  END IF;

  v_tipo_rec := upper(btrim(coalesce(p_entrada->>'tipo_recebimento', '')));
  IF v_tipo_rec <> 'GRANEL' THEN
    RAISE EXCEPTION 'INVALID_TIPO_RECEBIMENTO: 01_envase_solvente aplica-se exclusivamente à origem GRANEL.';
  END IF;

  IF NULLIF(btrim(coalesce(p_entrada->>'produto_nome', '')), '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_PRODUTO: produto_nome é obrigatório.';
  END IF;

  v_validacao := CASE
    WHEN upper(btrim(coalesce(p_entrada->>'validacao', 'PENDENTE'))) = 'VALIDADO' THEN 'VALIDADO'
    ELSE 'PENDENTE'
  END;

  v_id_entrada_code := NULLIF(btrim(coalesce(p_entrada->>'id_entrada', '')), '');
  IF v_id_entrada_code IS NULL THEN
    IF to_regprocedure('public.next_entrada_id()') IS NOT NULL THEN
      v_id_entrada_code := public.next_entrada_id();
    ELSE
      v_id_entrada_code := 'E' || floor(extract(epoch FROM clock_timestamp()))::text;
    END IF;
  END IF;

  v_legacy_ent_id := CASE
    WHEN NULLIF(btrim(coalesce(p_entrada->>'legacy_entrada_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (p_entrada->>'legacy_entrada_id')::uuid
    ELSE gen_random_uuid()
  END;

  v_legacy_mp_id := COALESCE(
    NULLIF(btrim(coalesce(p_entrada->>'legacy_mp_id_text', '')), ''),
    'mp-' || replace(gen_random_uuid()::text, '-', '')
  );

  v_produto_id := CASE
    WHEN NULLIF(btrim(coalesce(p_entrada->>'produto_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (p_entrada->>'produto_id')::uuid
    ELSE NULL
  END;

  v_cliente_id := CASE
    WHEN NULLIF(btrim(coalesce(p_entrada->>'cliente_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (p_entrada->>'cliente_id')::uuid
    ELSE NULL
  END;

  v_saldo_inicial  := GREATEST(0, COALESCE((p_entrada->>'saldo_inicial')::numeric, 0));
  v_qtd_nota       := GREATEST(0, COALESCE((p_entrada->>'qtd_nota')::numeric, v_saldo_inicial));
  v_saldo_embalado := GREATEST(0, COALESCE((p_entrada->>'saldo_embalado')::numeric, v_saldo_inicial));
  v_saldo_tanque   := GREATEST(0, COALESCE((p_entrada->>'saldo_tanque')::numeric, 0));
  v_saldo_tanka    := GREATEST(0, COALESCE((p_entrada->>'saldo_tanka')::numeric, 0));

  -- 1. Insere registro principal da entrada em 01_estoque_produtos
  INSERT INTO public."01_estoque_produtos" (
    id_entrada,
    origem,
    produto_codigo,
    produto_nome,
    cliente_nome,
    fornecedor,
    data,
    nota_fiscal,
    qtd_nota,
    unidade_medida,
    lote,
    data_fabricacao,
    data_validade,
    validade_indeterminada,
    densidade,
    preco_unitario,
    custo_total,
    tipo_recebimento,
    status_wms,
    granel_pesagem,
    granel_ticket,
    granel_peso_bruto,
    granel_validacao_bruto,
    granel_peso_liquido,
    granel_validacao_liquido,
    granel_erro_admissivel,
    granel_peso_minimo,
    granel_peso_maximo,
    granel_margem,
    saldo_inicial,
    saldo_embalado,
    saldo_tanque,
    saldo_tanka,
    observations,
    tank_storage,
    tanque_mp,
    produto_id,
    cliente_id,
    created_by_id,
    criado_por_nome,
    numero_op,
    production_id,
    validacao,
    validacao_meta,
    legacy_entrada_id,
    legacy_mp_id_text,
    legacy_mp_entry_id
  )
  VALUES (
    v_id_entrada_code,
    'MATERIA_PRIMA',
    NULLIF(btrim(coalesce(p_entrada->>'produto_codigo', '')), ''),
    btrim(p_entrada->>'produto_nome'),
    NULLIF(btrim(coalesce(p_entrada->>'cliente_nome', '')), ''),
    NULLIF(btrim(coalesce(p_entrada->>'fornecedor', '')), ''),
    COALESCE(NULLIF(btrim(coalesce(p_entrada->>'data', '')), '')::date, current_date),
    NULLIF(btrim(coalesce(p_entrada->>'nota_fiscal', '')), ''),
    v_qtd_nota,
    COALESCE(NULLIF(btrim(coalesce(p_entrada->>'unidade_medida', '')), ''), 'kg'),
    NULLIF(btrim(coalesce(p_entrada->>'lote', '')), ''),
    NULLIF(btrim(coalesce(p_entrada->>'data_fabricacao', '')), '')::date,
    NULLIF(btrim(coalesce(p_entrada->>'data_validade', '')), '')::date,
    COALESCE((p_entrada->>'validade_indeterminada')::boolean, false),
    NULLIF(btrim(coalesce(p_entrada->>'densidade', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'preco_unitario', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'custo_total', '')), '')::numeric,
    'GRANEL',
    COALESCE((p_entrada->>'status_wms')::boolean, false),
    COALESCE((p_entrada->>'granel_pesagem')::boolean, true),
    NULLIF(btrim(coalesce(p_entrada->>'granel_ticket', '')), ''),
    NULLIF(btrim(coalesce(p_entrada->>'granel_peso_bruto', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'granel_validacao_bruto', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'granel_peso_liquido', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'granel_validacao_liquido', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'granel_erro_admissivel', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'granel_peso_minimo', '')), '')::numeric,
    NULLIF(btrim(coalesce(p_entrada->>'granel_peso_maximo', '')), '')::numeric,
    CASE
      WHEN lower(btrim(coalesce(p_entrada->>'granel_margem', ''))) IN ('dentro', 'fora')
        THEN lower(btrim(p_entrada->>'granel_margem'))
      ELSE NULL
    END,
    v_saldo_inicial,
    v_saldo_embalado,
    v_saldo_tanque,
    v_saldo_tanka,
    NULLIF(btrim(coalesce(p_entrada->>'observations', '')), ''),
    COALESCE((p_entrada->>'tank_storage')::boolean, false),
    p_entrada->'tanque_mp',
    v_produto_id,
    v_cliente_id,
    NULLIF(btrim(coalesce(p_entrada->>'created_by_id', '')), ''),
    NULLIF(btrim(coalesce(p_entrada->>'criado_por_nome', '')), ''),
    NULLIF(btrim(coalesce(p_entrada->>'numero_op', '')), ''),
    NULLIF(btrim(coalesce(p_entrada->>'production_id', '')), ''),
    v_validacao,
    p_entrada->'validacao_meta',
    v_legacy_ent_id,
    v_legacy_mp_id,
    v_id_entrada_code
  )
  RETURNING * INTO v_entrada_row;

  -- 2. Insere cada tanque/vasilhame de destino individualmente em 01_envase_solvente
  --    vinculado ao MESMO id_entrada (= v_entrada_row.id)
  FOR v_dest IN SELECT value FROM jsonb_array_elements(p_destinos)
  LOOP
    INSERT INTO public."01_envase_solvente" (
      id_entrada,
      lote,
      n_placa,
      n_barril,
      volume,
      densidade,
      densidade_tabelada,
      massa,
      lacres,
      tara,
      gps,
      menor_teste
    )
    VALUES (
      v_entrada_row.id,
      NULLIF(btrim(coalesce(v_dest->>'lote', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'n_placa', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'n_barril', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'volume', '')), '')::numeric,
      NULLIF(btrim(coalesce(v_dest->>'densidade', '')), '')::numeric,
      COALESCE((v_dest->>'densidade_tabelada')::boolean, false),
      NULLIF(btrim(coalesce(v_dest->>'massa', '')), '')::numeric,
      NULLIF(btrim(coalesce(v_dest->>'lacres', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'tara', '')), '')::numeric,
      NULLIF(btrim(coalesce(v_dest->>'gps', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'menor_teste', '')), '')
    )
    RETURNING * INTO v_envase_row;

    v_envases := v_envases || jsonb_build_array(to_jsonb(v_envase_row));
  END LOOP;

  RETURN jsonb_build_object(
    'entrada', to_jsonb(v_entrada_row),
    'envases', v_envases
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.registrar_entrada_granel_envase_solvente(jsonb, jsonb)
  TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. RPC atômica: atualiza destinos de uma entrada PENDENTE em 01_envase_solvente
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.atualizar_envase_solvente_pendente(
  p_id_entrada bigint,
  p_destinos   jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_validacao  text;
  v_dest       jsonb;
  v_envase_row public."01_envase_solvente"%ROWTYPE;
  v_envases    jsonb := '[]'::jsonb;
BEGIN
  IF to_regprocedure('public.has_valid_app_session()') IS NOT NULL
     AND NOT public.has_valid_app_session() THEN
    RAISE EXCEPTION 'FORBIDDEN: sessão inválida ou expirada.';
  END IF;

  IF p_id_entrada IS NULL THEN
    RAISE EXCEPTION 'INVALID_ID: id_entrada é obrigatório.';
  END IF;

  IF p_destinos IS NULL OR jsonb_typeof(p_destinos) <> 'array' OR jsonb_array_length(p_destinos) = 0 THEN
    RAISE EXCEPTION 'INVALID_DESTINOS: informe ao menos um tanque/vasilhame de destino.';
  END IF;

  SELECT validacao
    INTO v_validacao
    FROM public."01_estoque_produtos"
   WHERE id = p_id_entrada
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: entrada % não encontrada.', p_id_entrada;
  END IF;

  IF upper(coalesce(v_validacao, '')) <> 'PENDENTE' THEN
    RAISE EXCEPTION 'ALREADY_VALIDATED: não é possível alterar os tanques de uma entrada já validada.';
  END IF;

  DELETE FROM public."01_envase_solvente"
   WHERE id_entrada = p_id_entrada;

  FOR v_dest IN SELECT value FROM jsonb_array_elements(p_destinos)
  LOOP
    INSERT INTO public."01_envase_solvente" (
      id_entrada,
      lote,
      n_placa,
      n_barril,
      volume,
      densidade,
      densidade_tabelada,
      massa,
      lacres,
      tara,
      gps,
      menor_teste
    )
    VALUES (
      p_id_entrada,
      NULLIF(btrim(coalesce(v_dest->>'lote', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'n_placa', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'n_barril', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'volume', '')), '')::numeric,
      NULLIF(btrim(coalesce(v_dest->>'densidade', '')), '')::numeric,
      COALESCE((v_dest->>'densidade_tabelada')::boolean, false),
      NULLIF(btrim(coalesce(v_dest->>'massa', '')), '')::numeric,
      NULLIF(btrim(coalesce(v_dest->>'lacres', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'tara', '')), '')::numeric,
      NULLIF(btrim(coalesce(v_dest->>'gps', '')), ''),
      NULLIF(btrim(coalesce(v_dest->>'menor_teste', '')), '')
    )
    RETURNING * INTO v_envase_row;

    v_envases := v_envases || jsonb_build_array(to_jsonb(v_envase_row));
  END LOOP;

  RETURN v_envases;
END;
$$;

GRANT EXECUTE ON FUNCTION public.atualizar_envase_solvente_pendente(bigint, jsonb)
  TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. RPC atômica: exclui entrada PENDENTE + seus registros em 01_envase_solvente
--    Entradas VALIDADAS permanecem protegidas pela FK ON DELETE RESTRICT.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.excluir_entrada_granel_pendente(
  p_id_entrada bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_validacao text;
BEGIN
  IF to_regprocedure('public.has_valid_app_session()') IS NOT NULL
     AND NOT public.has_valid_app_session() THEN
    RAISE EXCEPTION 'FORBIDDEN: sessão inválida ou expirada.';
  END IF;

  SELECT validacao
    INTO v_validacao
    FROM public."01_estoque_produtos"
   WHERE id = p_id_entrada
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN true;
  END IF;

  IF upper(coalesce(v_validacao, '')) <> 'PENDENTE' THEN
    RAISE EXCEPTION 'ALREADY_VALIDATED: apenas entradas pendentes podem ser excluídas.';
  END IF;

  DELETE FROM public."01_envase_solvente"
   WHERE id_entrada = p_id_entrada;

  DELETE FROM public."01_estoque_produtos"
   WHERE id = p_id_entrada
     AND validacao = 'PENDENTE';

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.excluir_entrada_granel_pendente(bigint)
  TO anon, authenticated, service_role;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
