-- =============================================================================
-- 072_rename_01_estoque_ajuste_e_sync_saldos.sql
-- 1) Renomeia public.t_estoque_ajustes_manuais -> public."01_estoque_ajuste"
-- 2) Cria sincronização automática com public."01_estoque_produtos" nas 3 colunas
--    de saldo (saldo_embalado, saldo_tanque, saldo_tanka) + ajuste de saldo_inicial
--    quando necessário para manter chk_estoque_produtos_soma_saldos_inicial.
-- 3) Para ajustes de tanque e tanka, atualiza t_vasilhames (volume, peso_liquido,
--    peso_bruto e composicao de acordo com o lote ajustado).
-- 4) Garante que tanto a RPC t_ajustar_saldo_estoque quanto INSERT direto na
--    tabela "01_estoque_ajuste" reflitam automaticamente nos saldos sem duplicidade.
-- Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Renomear tabela t_estoque_ajustes_manuais -> "01_estoque_ajuste"
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.t_estoque_ajustes_manuais') IS NOT NULL
     AND to_regclass('public."01_estoque_ajuste"') IS NULL THEN
    ALTER TABLE public.t_estoque_ajustes_manuais RENAME TO "01_estoque_ajuste";
  END IF;
END $$;

ALTER TABLE public."01_estoque_ajuste" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chemflow_anon_all_t_estoque_ajustes_manuais
  ON public."01_estoque_ajuste";
DROP POLICY IF EXISTS chemflow_anon_all_01_estoque_ajuste
  ON public."01_estoque_ajuste";

CREATE POLICY chemflow_anon_all_01_estoque_ajuste
  ON public."01_estoque_ajuste"
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 2. Helper: atualizar composição do vasilhame (tanque/tanka) por lote
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._ajustar_composicao_vasilhame_por_lote(
  p_composicao jsonb,
  p_estoque_id text,
  p_lote text,
  p_tipo_ajuste text,
  p_delta_l numeric,
  p_delta_kg numeric,
  p_usuario_nome text DEFAULT NULL,
  p_justificativa text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_comp jsonb;
  v_out jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_elem_est text;
  v_elem_ent text;
  v_elem_lote text;
  v_lote_norm text := lower(btrim(coalesce(p_lote, '')));
  v_est_norm text := btrim(coalesce(p_estoque_id, ''));
  v_matched boolean := false;
  v_rem_l numeric := round(coalesce(p_delta_l, 0)::numeric, 3);
  v_rem_kg numeric := round(coalesce(p_delta_kg, 0)::numeric, 3);
  v_cur_l numeric;
  v_cur_kg numeric;
  v_new_l numeric;
  v_new_kg numeric;
  v_sub_l numeric;
  v_sub_kg numeric;
  v_is_match boolean;
BEGIN
  v_comp := coalesce(p_composicao, '[]'::jsonb);
  IF jsonb_typeof(v_comp) <> 'array' THEN
    v_comp := '[]'::jsonb;
  END IF;

  IF v_rem_l <= 0 THEN
    RETURN v_comp;
  END IF;

  IF p_tipo_ajuste = 'aumentar' THEN
    FOR v_elem IN SELECT value FROM jsonb_array_elements(v_comp)
    LOOP
      v_elem_est := btrim(coalesce(v_elem ->> 'estoque_id', ''));
      v_elem_ent := btrim(coalesce(v_elem ->> 'entrada_id', ''));
      v_elem_lote := lower(btrim(coalesce(v_elem ->> 'lote', '')));

      v_is_match := (
        (v_est_norm <> '' AND (v_elem_est = v_est_norm OR v_elem_ent = v_est_norm))
        OR (v_lote_norm <> '' AND v_elem_lote = v_lote_norm)
      );

      IF NOT v_matched AND v_is_match THEN
        v_cur_l := coalesce((v_elem ->> 'quantidade_l')::numeric, 0);
        v_cur_kg := coalesce((v_elem ->> 'quantidade_kg')::numeric, 0);
        v_new_l := round((v_cur_l + v_rem_l)::numeric, 3);
        v_new_kg := round((v_cur_kg + v_rem_kg)::numeric, 3);
        v_elem := jsonb_set(v_elem, '{quantidade_l}', to_jsonb(v_new_l), true);
        v_elem := jsonb_set(v_elem, '{quantidade_kg}', to_jsonb(v_new_kg), true);
        v_matched := true;
      END IF;

      v_out := v_out || jsonb_build_array(v_elem);
    END LOOP;

    IF NOT v_matched THEN
      v_out := v_out || jsonb_build_array(
        jsonb_build_object(
          'lote', coalesce(nullif(btrim(p_lote), ''), ''),
          'quantidade_l', v_rem_l,
          'quantidade_kg', v_rem_kg,
          'transbordo_codigo', 'AJUSTE-MANUAL',
          'ajuste_manual', true,
          'estoque_id', v_est_norm,
          'entrada_id', v_est_norm,
          'data', to_char(timezone('America/Sao_Paulo', now()), 'YYYY-MM-DD'),
          'usuario_nome', coalesce(nullif(btrim(p_usuario_nome), ''), 'Administrador'),
          'justificativa', left(btrim(coalesce(p_justificativa, '')), 240)
        )
      );
    END IF;

    RETURN v_out;
  ELSE
    -- diminuir: abate das fatias compatíveis com o estoque/lote sem negativar
    FOR v_elem IN SELECT value FROM jsonb_array_elements(v_comp)
    LOOP
      v_elem_est := btrim(coalesce(v_elem ->> 'estoque_id', ''));
      v_elem_ent := btrim(coalesce(v_elem ->> 'entrada_id', ''));
      v_elem_lote := lower(btrim(coalesce(v_elem ->> 'lote', '')));

      v_is_match := (
        (v_est_norm <> '' AND (v_elem_est = v_est_norm OR v_elem_ent = v_est_norm))
        OR (v_lote_norm <> '' AND v_elem_lote = v_lote_norm)
      );

      IF v_rem_l > 0.0005 AND v_is_match THEN
        v_cur_l := greatest(0, coalesce((v_elem ->> 'quantidade_l')::numeric, 0));
        v_cur_kg := greatest(0, coalesce((v_elem ->> 'quantidade_kg')::numeric, 0));

        v_sub_l := least(v_cur_l, v_rem_l);
        v_new_l := round((v_cur_l - v_sub_l)::numeric, 3);

        IF v_cur_l > 0 THEN
          v_sub_kg := least(v_cur_kg, round((v_cur_kg * (v_sub_l / v_cur_l))::numeric, 3));
        ELSE
          v_sub_kg := least(v_cur_kg, v_rem_kg);
        END IF;
        v_new_kg := round(greatest(0, v_cur_kg - v_sub_kg)::numeric, 3);

        v_rem_l := round(greatest(0, v_rem_l - v_sub_l)::numeric, 3);
        v_rem_kg := round(greatest(0, v_rem_kg - v_sub_kg)::numeric, 3);

        IF v_new_l > 0.0005 THEN
          v_elem := jsonb_set(v_elem, '{quantidade_l}', to_jsonb(v_new_l), true);
          v_elem := jsonb_set(v_elem, '{quantidade_kg}', to_jsonb(v_new_kg), true);
          v_out := v_out || jsonb_build_array(v_elem);
        END IF;
      ELSE
        v_out := v_out || jsonb_build_array(v_elem);
      END IF;
    END LOOP;

    RETURN v_out;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Helper único: aplica ajuste em "01_estoque_produtos" e t_vasilhames
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._aplicar_ajuste_estoque_e_vasilhame(
  p_estoque_produtos_id bigint,
  p_estoque_id text,
  p_tipo_local text,
  p_tipo_ajuste text,
  p_quantidade numeric,
  p_volume_l numeric DEFAULT NULL,
  p_vasilhame_id uuid DEFAULT NULL,
  p_lote text DEFAULT NULL,
  p_usuario_nome text DEFAULT NULL,
  p_justificativa text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ep public."01_estoque_produtos"%ROWTYPE;
  v_vas public.t_vasilhames%ROWTYPE;
  v_tipo_local text := lower(trim(coalesce(p_tipo_local, '')));
  v_tipo_ajuste text := lower(trim(coalesce(p_tipo_ajuste, '')));
  v_qtd numeric := round(coalesce(p_quantidade, 0)::numeric, 3);
  v_signed numeric;
  v_dens numeric := 0;
  v_delta_l numeric := NULL;
  v_delta_kg numeric := 0;
  v_emb numeric;
  v_tanque numeric;
  v_tanka numeric;
  v_new_total numeric;
  v_new_inicial numeric;
  v_saldo_est_ant numeric;
  v_saldo_est_pos numeric;
  v_volume_novo numeric;
  v_peso numeric;
  v_comp jsonb;
  v_lote_efetivo text;
BEGIN
  IF v_tipo_local NOT IN ('embalado', 'tanque', 'tanka') THEN
    RAISE EXCEPTION 'Tipo de estoque inválido: %', p_tipo_local USING ERRCODE = '22023';
  END IF;

  IF v_tipo_ajuste NOT IN ('aumentar', 'diminuir') THEN
    RAISE EXCEPTION 'Tipo de ajuste inválido: %', p_tipo_ajuste USING ERRCODE = '22023';
  END IF;

  IF v_qtd <= 0 THEN
    RAISE EXCEPTION 'Quantidade deve ser maior que zero' USING ERRCODE = '22023';
  END IF;

  IF p_estoque_produtos_id IS NOT NULL THEN
    SELECT *
      INTO v_ep
    FROM public."01_estoque_produtos"
    WHERE id = p_estoque_produtos_id
    FOR UPDATE;
  ELSE
    SELECT *
      INTO v_ep
    FROM public."01_estoque_produtos"
    WHERE origem = 'ARMAZENAGEM'
      AND legacy_estoque_id::text = btrim(coalesce(p_estoque_id, ''))
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de estoque não encontrado em 01_estoque_produtos (id=%, estoque_id=%)',
      p_estoque_produtos_id, p_estoque_id
      USING ERRCODE = 'P0002';
  END IF;

  v_signed := CASE WHEN v_tipo_ajuste = 'aumentar' THEN v_qtd ELSE -v_qtd END;
  v_saldo_est_ant := round(coalesce(v_ep.saldo_final, 0)::numeric, 3);

  v_emb := round(coalesce(v_ep.saldo_embalado, 0)::numeric, 3);
  v_tanque := round(coalesce(v_ep.saldo_tanque, 0)::numeric, 3);
  v_tanka := round(coalesce(v_ep.saldo_tanka, 0)::numeric, 3);

  IF v_tipo_local = 'embalado' THEN
    v_emb := round((v_emb + v_signed)::numeric, 3);
    IF v_emb < 0 THEN
      RAISE EXCEPTION 'Ajuste geraria saldo embalado negativo (disponível %, solicitado %)',
        round(coalesce(v_ep.saldo_embalado, 0)::numeric, 3), v_qtd
        USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_tipo_local = 'tanque' THEN
    v_tanque := round((v_tanque + v_signed)::numeric, 3);
    IF v_tanque < 0 THEN
      RAISE EXCEPTION 'Ajuste geraria saldo em tanque negativo (disponível %, solicitado %)',
        round(coalesce(v_ep.saldo_tanque, 0)::numeric, 3), v_qtd
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_tanka := round((v_tanka + v_signed)::numeric, 3);
    IF v_tanka < 0 THEN
      RAISE EXCEPTION 'Ajuste geraria saldo em tanka negativo (disponível %, solicitado %)',
        round(coalesce(v_ep.saldo_tanka, 0)::numeric, 3), v_qtd
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_new_total := round((v_emb + v_tanque + v_tanka)::numeric, 3);
  v_new_inicial := round(greatest(coalesce(v_ep.saldo_inicial, 0), v_new_total)::numeric, 3);
  v_saldo_est_pos := v_new_total;

  -- Densidade (numeric em 01_estoque_produtos)
  v_dens := coalesce(v_ep.densidade, 0);

  -- Atualiza tanque / tanka em t_vasilhames (volume, peso e composição do lote)
  IF v_tipo_local IN ('tanque', 'tanka') AND p_vasilhame_id IS NOT NULL THEN
    SELECT *
      INTO v_vas
    FROM public.t_vasilhames
    WHERE id = p_vasilhame_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Vasilhame/tanka não encontrado: %', p_vasilhame_id USING ERRCODE = 'P0002';
    END IF;

    IF coalesce(v_vas.status, 'No Pátio') <> 'No Pátio'
       OR v_vas.data_saida IS NOT NULL THEN
      RAISE EXCEPTION 'Só é permitido ajustar itens No Pátio' USING ERRCODE = 'P0001';
    END IF;

    IF v_tipo_local = 'tanka' AND coalesce(v_vas.tipo, '') <> 'Tankagem' THEN
      RAISE EXCEPTION 'O item selecionado não é uma Tanka' USING ERRCODE = '22023';
    END IF;

    IF v_tipo_local = 'tanque' AND coalesce(v_vas.tipo, '') = 'Tankagem' THEN
      RAISE EXCEPTION 'Use o tipo Tanka para este contentor' USING ERRCODE = '22023';
    END IF;

    v_delta_l := round(coalesce(nullif(abs(p_volume_l), 0), CASE
      WHEN lower(trim(coalesce(v_ep.unidade_medida, ''))) IN ('l', 'lt', 'litro', 'litros')
        THEN v_qtd
      WHEN v_dens > 0 THEN v_qtd / v_dens
      ELSE v_qtd
    END)::numeric, 3);

    IF v_delta_l <= 0 THEN
      RAISE EXCEPTION 'Volume equivalente inválido para o ajuste' USING ERRCODE = '22023';
    END IF;

    IF v_tipo_ajuste = 'diminuir'
       AND v_delta_l > round(coalesce(v_vas.volume, 0)::numeric, 3) + 0.001 THEN
      RAISE EXCEPTION 'Redução superior ao volume físico do tanque/tanka (disponível % L)',
        round(coalesce(v_vas.volume, 0)::numeric, 3)
        USING ERRCODE = 'P0001';
    END IF;

    v_volume_novo := round(
      (CASE WHEN v_tipo_ajuste = 'aumentar'
        THEN coalesce(v_vas.volume, 0) + v_delta_l
        ELSE coalesce(v_vas.volume, 0) - v_delta_l
      END)::numeric,
      3
    );

    IF v_volume_novo < 0 THEN
      RAISE EXCEPTION 'Ajuste geraria volume negativo no tanque/tanka' USING ERRCODE = 'P0001';
    END IF;

    v_delta_kg := CASE
      WHEN v_dens > 0 THEN round((v_delta_l * v_dens)::numeric, 3)
      ELSE v_qtd
    END;

    v_peso := CASE
      WHEN v_dens > 0 THEN round((v_volume_novo * v_dens)::numeric, 3)
      ELSE round(
        greatest(
          0,
          coalesce(v_vas.peso_liquido, 0) + CASE WHEN v_tipo_ajuste = 'aumentar' THEN v_delta_kg ELSE -v_delta_kg END
        )::numeric,
        3
      )
    END;

    v_lote_efetivo := coalesce(nullif(btrim(p_lote), ''), nullif(btrim(v_ep.lote), ''), nullif(btrim(v_vas.lote), ''), '');

    v_comp := public._ajustar_composicao_vasilhame_por_lote(
      v_vas.composicao,
      coalesce(nullif(btrim(p_estoque_id), ''), v_ep.legacy_estoque_id::text, ''),
      v_lote_efetivo,
      v_tipo_ajuste,
      v_delta_l,
      v_delta_kg,
      p_usuario_nome,
      p_justificativa
    );

    UPDATE public.t_vasilhames
    SET
      volume = v_volume_novo,
      peso_liquido = v_peso,
      peso_bruto = round((coalesce(tara, 0) + v_peso)::numeric, 3),
      composicao = v_comp,
      updated_at = now()
    WHERE id = v_vas.id;
  END IF;

  -- Atualiza 01_estoque_produtos na coluna correta (saldo_final e saldo_baixado são GENERATED)
  UPDATE public."01_estoque_produtos"
  SET
    saldo_inicial = v_new_inicial,
    saldo_embalado = v_emb,
    saldo_tanque = v_tanque,
    saldo_tanka = v_tanka,
    updated_at = now()
  WHERE id = v_ep.id;

  RETURN jsonb_build_object(
    'estoque_produtos_id', v_ep.id,
    'saldo_estoque_anterior', v_saldo_est_ant,
    'saldo_estoque_posterior', v_saldo_est_pos,
    'saldo_embalado', v_emb,
    'saldo_tanque', v_tanque,
    'saldo_tanka', v_tanka,
    'volume_l', v_delta_l,
    'vasilhame_placa', v_vas.placa,
    'produto_codigo', v_ep.produto_codigo,
    'produto_nome', v_ep.produto_nome,
    'cliente_nome', v_ep.cliente_nome,
    'lote', v_ep.lote,
    'unidade_medida', v_ep.unidade_medida
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Trigger AFTER INSERT em "01_estoque_ajuste" (garante sync automático)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_01_estoque_ajuste_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Quando inserido pela RPC t_ajustar_saldo_estoque, os saldos já foram aplicados na mesma transação
  IF current_setting('chemctrl.skip_ajuste_trigger', true) = '1' THEN
    RETURN NEW;
  END IF;

  PERFORM public._aplicar_ajuste_estoque_e_vasilhame(
    NEW.estoque_produtos_id,
    NEW.estoque_id::text,
    NEW.tipo_local,
    NEW.tipo_ajuste,
    NEW.quantidade,
    NEW.volume_l,
    NEW.vasilhame_id,
    NEW.lote,
    NEW.usuario_nome,
    NEW.justificativa
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_estoque_ajuste_sync_saldos ON public."01_estoque_ajuste";
CREATE TRIGGER trg_01_estoque_ajuste_sync_saldos
  AFTER INSERT ON public."01_estoque_ajuste"
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_01_estoque_ajuste_after_insert();

-- ---------------------------------------------------------------------------
-- 5. Recriar RPC t_ajustar_saldo_estoque apontando para "01_estoque_ajuste"
--    e atualizando "01_estoque_produtos" + t_vasilhames de forma atômica
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.t_ajustar_saldo_estoque(
  p_estoque_id text,
  p_tipo_local text,
  p_tipo_ajuste text,
  p_quantidade numeric,
  p_justificativa text,
  p_vasilhame_id uuid DEFAULT NULL,
  p_tanka_id uuid DEFAULT NULL,
  p_tanka_codigo text DEFAULT NULL,
  p_volume_l numeric DEFAULT NULL,
  p_saldo_local_atual numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session jsonb;
  v_user_id text;
  v_user_nome text;
  v_tipo_local text;
  v_tipo_ajuste text;
  v_qtd numeric;
  v_signed numeric;
  v_saldo_local_ant numeric;
  v_saldo_local_pos numeric;
  v_res jsonb;
  v_delta_l numeric;
  v_ajuste_id uuid;
BEGIN
  PERFORM _require_admin_ajuste_saldo();

  v_session := get_current_session();
  v_user_id := coalesce(
    v_session ->> 'id',
    v_session ->> 'user_id',
    v_session ->> 'usuario_id',
    ''
  );
  v_user_nome := coalesce(
    nullif(trim(v_session ->> 'nome_completo'), ''),
    nullif(trim(v_session ->> 'nome'), ''),
    nullif(trim(v_session ->> 'name'), ''),
    nullif(trim(v_session ->> 'email'), ''),
    'Administrador'
  );

  v_tipo_local := lower(trim(coalesce(p_tipo_local, '')));
  v_tipo_ajuste := lower(trim(coalesce(p_tipo_ajuste, '')));

  IF v_tipo_local NOT IN ('embalado', 'tanque', 'tanka') THEN
    RAISE EXCEPTION 'Tipo de estoque inválido' USING ERRCODE = '22023';
  END IF;
  IF v_tipo_ajuste NOT IN ('aumentar', 'diminuir') THEN
    RAISE EXCEPTION 'Tipo de ajuste inválido' USING ERRCODE = '22023';
  END IF;

  v_qtd := round(coalesce(p_quantidade, 0)::numeric, 3);
  IF v_qtd IS NULL OR v_qtd <= 0 THEN
    RAISE EXCEPTION 'Quantidade deve ser maior que zero' USING ERRCODE = '22023';
  END IF;

  IF p_justificativa IS NULL OR length(btrim(p_justificativa)) = 0 THEN
    RAISE EXCEPTION 'Justificativa obrigatória' USING ERRCODE = '22023';
  END IF;

  IF p_estoque_id IS NULL OR btrim(p_estoque_id) = '' THEN
    RAISE EXCEPTION 'estoque_id obrigatório' USING ERRCODE = '22023';
  END IF;

  IF v_tipo_local IN ('tanque', 'tanka') AND p_vasilhame_id IS NULL THEN
    RAISE EXCEPTION 'Selecione o tanque/tanka para o ajuste' USING ERRCODE = '22023';
  END IF;

  -- Serializa ajustes no mesmo item
  PERFORM pg_advisory_xact_lock(67067, hashtext(btrim(p_estoque_id)));

  v_signed := CASE WHEN v_tipo_ajuste = 'aumentar' THEN v_qtd ELSE -v_qtd END;

  v_res := public._aplicar_ajuste_estoque_e_vasilhame(
    NULL,
    btrim(p_estoque_id),
    v_tipo_local,
    v_tipo_ajuste,
    v_qtd,
    p_volume_l,
    p_vasilhame_id,
    NULL,
    v_user_nome,
    p_justificativa
  );

  v_delta_l := (v_res ->> 'volume_l')::numeric;

  v_saldo_local_ant := round(coalesce(
    p_saldo_local_atual,
    CASE
      WHEN v_tipo_local = 'embalado' THEN (v_res ->> 'saldo_embalado')::numeric - v_signed
      WHEN v_tipo_local = 'tanque' THEN (v_res ->> 'saldo_tanque')::numeric - v_signed
      ELSE (v_res ->> 'saldo_tanka')::numeric - v_signed
    END,
    0
  )::numeric, 3);

  v_saldo_local_pos := round((v_saldo_local_ant + v_signed)::numeric, 3);

  -- Evita dupla aplicação pelo trigger AFTER INSERT nesta mesma transação
  PERFORM set_config('chemctrl.skip_ajuste_trigger', '1', true);

  INSERT INTO public."01_estoque_ajuste" (
    estoque_id,
    estoque_produtos_id,
    tipo_local,
    tipo_ajuste,
    quantidade,
    quantidade_signed,
    volume_l,
    saldo_anterior,
    saldo_posterior,
    saldo_estoque_anterior,
    saldo_estoque_posterior,
    unidade_medida,
    vasilhame_id,
    tanka_id,
    tanka_codigo,
    vasilhame_placa,
    produto_codigo,
    produto_nome,
    cliente_nome,
    lote,
    justificativa,
    usuario_id,
    usuario_nome
  ) VALUES (
    btrim(p_estoque_id)::uuid,
    (v_res ->> 'estoque_produtos_id')::bigint,
    v_tipo_local,
    v_tipo_ajuste,
    v_qtd,
    v_signed,
    CASE WHEN v_tipo_local = 'embalado' THEN NULL
         WHEN v_tipo_ajuste = 'aumentar' THEN v_delta_l
         ELSE -v_delta_l
    END,
    v_saldo_local_ant,
    v_saldo_local_pos,
    (v_res ->> 'saldo_estoque_anterior')::numeric,
    (v_res ->> 'saldo_estoque_posterior')::numeric,
    v_res ->> 'unidade_medida',
    CASE WHEN v_tipo_local = 'embalado' THEN NULL ELSE p_vasilhame_id END,
    CASE WHEN v_tipo_local = 'tanka' THEN p_tanka_id ELSE NULL END,
    CASE WHEN v_tipo_local = 'tanka' THEN coalesce(
      nullif(trim(p_tanka_codigo), ''),
      nullif(trim(v_res ->> 'vasilhame_placa'), '')
    ) ELSE NULL END,
    CASE WHEN v_tipo_local = 'embalado' THEN NULL ELSE v_res ->> 'vasilhame_placa' END,
    v_res ->> 'produto_codigo',
    v_res ->> 'produto_nome',
    v_res ->> 'cliente_nome',
    v_res ->> 'lote',
    btrim(p_justificativa),
    nullif(v_user_id, ''),
    v_user_nome
  )
  RETURNING id INTO v_ajuste_id;

  PERFORM set_config('chemctrl.skip_ajuste_trigger', '0', true);

  RETURN jsonb_build_object(
    'id', v_ajuste_id,
    'estoque_id', btrim(p_estoque_id),
    'tipo_local', v_tipo_local,
    'tipo_ajuste', v_tipo_ajuste,
    'quantidade', v_qtd,
    'quantidade_signed', v_signed,
    'volume_l', v_delta_l,
    'saldo_anterior', v_saldo_local_ant,
    'saldo_posterior', v_saldo_local_pos,
    'saldo_estoque_anterior', (v_res ->> 'saldo_estoque_anterior')::numeric,
    'saldo_estoque_posterior', (v_res ->> 'saldo_estoque_posterior')::numeric,
    'saldo_embalado', (v_res ->> 'saldo_embalado')::numeric,
    'saldo_tanque', (v_res ->> 'saldo_tanque')::numeric,
    'saldo_tanka', (v_res ->> 'saldo_tanka')::numeric,
    'vasilhame_id', p_vasilhame_id,
    'usuario_id', nullif(v_user_id, ''),
    'usuario_nome', v_user_nome
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.t_ajustar_saldo_estoque(
  text, text, text, numeric, text, uuid, uuid, text, numeric, numeric
) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Garantir publicação no Realtime e recarregar schema do PostgREST
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_estoque_ajuste";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
