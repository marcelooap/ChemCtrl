  -- =============================================================================
  -- 087c_01_transbordos_rpcs.sql
  -- PARTE 3 de 3 — Atualização das RPCs do sistema para public."01_transbordos"
  -- e public."01_expedicao" (zero lock de tabela, executa em < 1s).
  --
  -- Pré-requisito: 087a_01_transbordos_e_01_expedicao_tabelas_e_dados.sql e
  -- 087e_ids_usuario_texto_e_ressincronizacao.sql (IDs de usuário em text) já aplicados.
  -- Idempotente: pode ser reexecutado com segurança.
  -- =============================================================================

  -- 1. aprovar_registro_validacao (adiciona 01_expedicao e 01_transbordos)
  CREATE OR REPLACE FUNCTION public.aprovar_registro_validacao(
    p_tabela            text,
    p_id                text,
    p_modulo            text,
    p_validado_por_id   text DEFAULT NULL,
    p_validado_por_nome text DEFAULT NULL
  )
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $$
  DECLARE
    v_perm_recurso text;
    v_has_perm     boolean := false;
    v_user_perfil  text;
    v_user_ativo   boolean;
    v_now          timestamptz := now();
    v_current      text;
    v_updated_id   text;
  BEGIN
    IF p_tabela NOT IN ('01_estoque_produtos', '01_vasilhames', '01_expedicao', '01_transbordos') THEN
      RAISE EXCEPTION 'INVALID_TABLE: tabela % não suportada para validação.', p_tabela;
    END IF;

    IF p_id IS NULL OR btrim(p_id) = '' THEN
      RAISE EXCEPTION 'INVALID_ID: identificador do registro obrigatório.';
    END IF;

    v_perm_recurso := CASE upper(coalesce(p_modulo, ''))
      WHEN 'INDUSTRIALIZACAO' THEN 'ind_validacao'
      WHEN 'TRANSBORDO'       THEN 'tb_validacao'
      ELSE NULL
    END;

    IF v_perm_recurso IS NULL THEN
      RAISE EXCEPTION 'INVALID_MODULE: módulo % inválido (use INDUSTRIALIZACAO ou TRANSBORDO).', p_modulo;
    END IF;

    IF p_validado_por_id IS NOT NULL AND btrim(p_validado_por_id) <> '' THEN
      IF to_regclass('public.usuarios') IS NOT NULL THEN
        SELECT u.perfil, coalesce(u.ativo, true)
          INTO v_user_perfil, v_user_ativo
          FROM public.usuarios u
        WHERE u.id::text = p_validado_por_id
        LIMIT 1;

        IF NOT FOUND OR NOT v_user_ativo THEN
          RAISE EXCEPTION 'FORBIDDEN: usuário não encontrado ou inativo.';
        END IF;

        IF lower(coalesce(v_user_perfil, '')) IN ('admin', 'administrador', 'superadmin') THEN
          v_has_perm := true;
        ELSIF to_regclass('public.perfil_permissoes') IS NOT NULL THEN
          SELECT EXISTS (
            SELECT 1
              FROM public.perfil_permissoes pp
            WHERE lower(pp.perfil) = lower(v_user_perfil)
              AND pp.recurso = v_perm_recurso
              AND coalesce(pp.pode_editar, false) = true
          ) INTO v_has_perm;
        ELSE
          v_has_perm := true;
        END IF;

        IF NOT v_has_perm THEN
          RAISE EXCEPTION 'FORBIDDEN: usuário sem permissão (%) para validar.', v_perm_recurso;
        END IF;
      END IF;
    END IF;

    IF p_tabela = '01_estoque_produtos' THEN
      UPDATE public."01_estoque_produtos"
        SET validacao = 'VALIDADO',
            validado_por_id = p_validado_por_id,
            validado_por_nome = p_validado_por_nome,
            validado_em = v_now,
            updated_at = v_now
      WHERE id::text = p_id
        AND validacao = 'PENDENTE'
      RETURNING id::text INTO v_updated_id;

      IF v_updated_id IS NULL THEN
        SELECT validacao INTO v_current FROM public."01_estoque_produtos" WHERE id::text = p_id;
      END IF;

    ELSIF p_tabela = '01_vasilhames' THEN
      UPDATE public."01_vasilhames"
        SET validacao = 'VALIDADO',
            validado_por_id = p_validado_por_id,
            validado_por_nome = p_validado_por_nome,
            validado_em = v_now,
            updated_at = v_now
      WHERE id::text = p_id
        AND validacao = 'PENDENTE'
      RETURNING id::text INTO v_updated_id;

      IF v_updated_id IS NULL THEN
        SELECT validacao INTO v_current FROM public."01_vasilhames" WHERE id::text = p_id;
      END IF;

    ELSIF p_tabela = '01_expedicao' THEN
      UPDATE public."01_expedicao"
        SET validacao = 'VALIDADO',
            validado_por_id = p_validado_por_id,
            validado_por_nome = p_validado_por_nome,
            validado_em = v_now,
            updated_at = v_now
      WHERE id::text = p_id
        AND validacao = 'PENDENTE'
      RETURNING id::text INTO v_updated_id;

      IF v_updated_id IS NULL THEN
        SELECT validacao INTO v_current FROM public."01_expedicao" WHERE id::text = p_id;
      END IF;

    ELSIF p_tabela = '01_transbordos' THEN
      UPDATE public."01_transbordos"
        SET validacao = 'VALIDADO',
            validado_por_id = p_validado_por_id,
            validado_por_nome = p_validado_por_nome,
            validado_em = v_now,
            updated_at = v_now
      WHERE id::text = p_id
        AND validacao = 'PENDENTE'
      RETURNING id::text INTO v_updated_id;

      IF v_updated_id IS NULL THEN
        SELECT validacao INTO v_current FROM public."01_transbordos" WHERE id::text = p_id;
      END IF;
    END IF;

    IF v_updated_id IS NULL THEN
      IF v_current IS NULL THEN
        RAISE EXCEPTION 'NOT_FOUND: registro % não encontrado em %.', p_id, p_tabela;
      ELSIF v_current = 'VALIDADO' THEN
        RAISE EXCEPTION 'ALREADY_VALIDATED: registro % já foi validado anteriormente.', p_id;
      ELSE
        RAISE EXCEPTION 'CONFLICT: registro % em estado inválido (%).', p_id, v_current;
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'tabela', p_tabela,
      'id', v_updated_id,
      'validacao', 'VALIDADO',
      'validado_por_id', p_validado_por_id,
      'validado_por_nome', p_validado_por_nome,
      'validado_em', v_now
    );
  END;
  $$;

  GRANT EXECUTE ON FUNCTION public.aprovar_registro_validacao(text, text, text, text, text) TO anon, authenticated;

  -- 2. persist_transbordo_create -> public."01_transbordos"
  CREATE OR REPLACE FUNCTION public.persist_transbordo_create(p_payload jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $$
  DECLARE
    v_codigo text;
    v_origem text;
    v_row    public."01_transbordos"%ROWTYPE;
  BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
      RAISE EXCEPTION 'payload inválido' USING ERRCODE = '22023';
    END IF;

    v_codigo := NULLIF(btrim(p_payload ->> 'codigo_transbordo'), '');
    IF v_codigo IS NULL THEN
      v_codigo := public.allocate_transbordo_codigo();
    END IF;

    v_origem := upper(COALESCE(NULLIF(btrim(p_payload ->> 'origem_modulo'), ''), 'TRANSBORDO'));
    IF v_origem NOT IN ('INDUSTRIALIZACAO', 'TRANSBORDO') THEN
      v_origem := 'TRANSBORDO';
    END IF;

    INSERT INTO public."01_transbordos" (
      codigo_transbordo, origem_modulo, data,
      cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo, densidade,
      volume_total, massa_total, operadores, operador_usuario_id, observacoes,
      origens, destinos, validacao, created_by_id, criado_por_nome
    )
    VALUES (
      v_codigo,
      v_origem,
      COALESCE((p_payload ->> 'data')::date, current_date),
      NULLIF(p_payload ->> 'cliente_id', '')::uuid,
      NULLIF(btrim(p_payload ->> 'cliente_nome'), ''),
      NULLIF(p_payload ->> 'produto_id', '')::uuid,
      NULLIF(btrim(p_payload ->> 'produto_nome'), ''),
      NULLIF(btrim(p_payload ->> 'produto_codigo'), ''),
      NULLIF(replace(btrim(COALESCE(p_payload ->> 'densidade', '')), ',', '.'), '')::numeric,
      COALESCE((p_payload ->> 'volume_total')::numeric, 0),
      COALESCE((p_payload ->> 'massa_total')::numeric, 0),
      COALESCE(p_payload -> 'operadores', '[]'::jsonb),
      NULLIF(btrim(p_payload ->> 'operador_usuario_id'), ''),
      NULLIF(p_payload ->> 'observacoes', ''),
      COALESCE(p_payload -> 'origens', '[]'::jsonb),
      COALESCE(p_payload -> 'destinos', '[]'::jsonb),
      CASE WHEN upper(COALESCE(p_payload ->> 'validacao', 'VALIDADO')) = 'PENDENTE' THEN 'PENDENTE' ELSE 'VALIDADO' END,
      NULLIF(btrim(p_payload ->> 'created_by_id'), ''),
      NULLIF(btrim(p_payload ->> 'criado_por_nome'), '')
    )
    RETURNING * INTO v_row;

    RETURN to_jsonb(v_row);
  END;
  $$;

  GRANT EXECUTE ON FUNCTION public.persist_transbordo_create(jsonb) TO anon, authenticated;

  -- 3. painel_dashboard_transbordo -> public."01_transbordos" (origem_modulo = 'TRANSBORDO')
  CREATE OR REPLACE FUNCTION public.painel_dashboard_transbordo(p_year integer DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $$
  DECLARE
    v_year integer := COALESCE(p_year, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
    v_from date := make_date(v_year, 1, 1);
    v_to date := make_date(v_year, 12, 31);
    v_from_ts timestamptz := v_from::timestamptz;
    v_to_ts timestamptz := (v_to + 1)::timestamptz - interval '1 millisecond';
    v_convencional numeric := 0;
    v_filtrado numeric := 0;
    v_industrializado numeric := 0;
    v_monthly jsonb;
    v_operators jsonb;
  BEGIN
    WITH dest AS (
      SELECT
        t.id AS transbordo_id,
        t.data,
        EXTRACT(MONTH FROM t.data)::int AS month_num,
        t.operadores,
        COALESCE(p.filtrado, false) AS produto_filtrado,
        COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') AS tipo_embalagem,
        CASE
          WHEN EXISTS (
            SELECT 1
            FROM jsonb_array_elements(COALESCE(t.origens, '[]'::jsonb)) o(elem)
            WHERE o.elem->>'_uid' IS NOT NULL
              AND o.elem->>'_uid' = d.elem->>'origem_uid'
              AND (
                o.elem->>'tipo_origem' = 'embalado'
                OR COALESCE((o.elem->>'embalado')::boolean, false)
              )
              AND lower(COALESCE(o.elem->>'unidade_medida', 'kg')) IN ('kg', 'lb')
          ) AND t.densidade IS NOT NULL AND t.densidade > 0
          THEN ROUND(
            (
              CASE
                WHEN lower(COALESCE((
                  SELECT o.elem->>'unidade_medida'
                  FROM jsonb_array_elements(COALESCE(t.origens, '[]'::jsonb)) o(elem)
                  WHERE o.elem->>'_uid' = d.elem->>'origem_uid'
                  LIMIT 1
                ), 'kg')) = 'lb'
                THEN COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0) * 0.453592
                ELSE COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0)
              END
            ) / NULLIF(t.densidade, 0),
            3
          )
          ELSE ROUND(COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0), 3)
        END AS volume_l,
        CASE
          WHEN COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Tankagem' THEN 'convencional'
          WHEN COALESCE(p.filtrado, false)
            AND COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Vasilhame'
            THEN 'filtrado'
          ELSE 'convencional'
        END AS categoria
      FROM public."01_transbordos" t
      LEFT JOIN public."01_cadastro_produtos" p ON p.id = t.produto_id
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.destinos, '[]'::jsonb)) AS d(elem)
      WHERE t.origem_modulo = 'TRANSBORDO'
        AND t.validacao = 'VALIDADO'
        AND t.data BETWEEN v_from AND v_to
    ),
    dest_ok AS (
      SELECT * FROM dest WHERE volume_l > 0
    )
    SELECT
      COALESCE(SUM(volume_l) FILTER (WHERE categoria = 'convencional'), 0),
      COALESCE(SUM(volume_l) FILTER (WHERE categoria = 'filtrado'), 0)
    INTO v_convencional, v_filtrado
    FROM dest_ok;

    SELECT COALESCE(SUM(ROUND(COALESCE(volume, 0), 3)), 0)
      INTO v_industrializado
      FROM public."01_lista_producoes"
    WHERE status = 'Finalizado'
      AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
      AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
      AND COALESCE(volume, 0) > 0;

    WITH months AS (
      SELECT generate_series(1, 12) AS month_num
    ),
    dest AS (
      SELECT
        EXTRACT(MONTH FROM t.data)::int AS month_num,
        ROUND(COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0), 3) AS volume_l,
        CASE
          WHEN COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Tankagem' THEN 'convencional'
          WHEN COALESCE(p.filtrado, false)
            AND COALESCE(NULLIF(d.elem->>'tipo_embalagem', ''), '') = 'Vasilhame'
            THEN 'filtrado'
          ELSE 'convencional'
        END AS categoria
      FROM public."01_transbordos" t
      LEFT JOIN public."01_cadastro_produtos" p ON p.id = t.produto_id
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.destinos, '[]'::jsonb)) AS d(elem)
      WHERE t.origem_modulo = 'TRANSBORDO'
        AND t.validacao = 'VALIDADO'
        AND t.data BETWEEN v_from AND v_to
    ),
    prod AS (
      SELECT
        EXTRACT(MONTH FROM COALESCE(end_time, updated_date))::int AS month_num,
        ROUND(COALESCE(volume, 0), 3) AS volume_l
      FROM public."01_lista_producoes"
      WHERE status = 'Finalizado'
        AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
        AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
        AND COALESCE(volume, 0) > 0
    )
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'month', m.month_num,
        'convencional', COALESCE((SELECT SUM(volume_l) FROM dest WHERE month_num = m.month_num AND categoria = 'convencional'), 0),
        'filtrado', COALESCE((SELECT SUM(volume_l) FROM dest WHERE month_num = m.month_num AND categoria = 'filtrado'), 0),
        'industrializado', COALESCE((SELECT SUM(volume_l) FROM prod WHERE month_num = m.month_num), 0)
      ) ORDER BY m.month_num
    ), '[]'::jsonb)
    INTO v_monthly
    FROM months m;

    WITH op_tb AS (
      SELECT
        btrim(op_name) AS operator_name,
        ROUND(COALESCE((d.elem->>'volume_total')::numeric, (d.elem->>'volume')::numeric, 0), 3) /
          GREATEST(jsonb_array_length(COALESCE(t.operadores, '[]'::jsonb)), 1) AS vol_l
      FROM public."01_transbordos" t
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.destinos, '[]'::jsonb)) AS d(elem)
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(t.operadores, '[]'::jsonb)) AS op_name
      WHERE t.origem_modulo = 'TRANSBORDO'
        AND t.validacao = 'VALIDADO'
        AND t.data BETWEEN v_from AND v_to
        AND btrim(op_name) <> ''
    ),
    op_prod AS (
      SELECT
        btrim(operator) AS operator_name,
        ROUND(COALESCE(volume, 0), 3) AS vol_l
      FROM public."01_lista_producoes"
      WHERE status = 'Finalizado'
        AND (op_number IS NULL OR op_number NOT LIKE 'TB%')
        AND COALESCE(end_time, updated_date) BETWEEN v_from_ts AND v_to_ts
        AND btrim(COALESCE(operator, '')) <> ''
    ),
    all_ops AS (
      SELECT operator_name, vol_l FROM op_tb
      UNION ALL
      SELECT operator_name, vol_l FROM op_prod
    )
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object('operator', operator_name, 'volume', ROUND(SUM(vol_l), 3))
      ORDER BY SUM(vol_l) DESC
    ), '[]'::jsonb)
    INTO v_operators
    FROM (
      SELECT operator_name, SUM(vol_l) AS vol_l
      FROM all_ops
      GROUP BY operator_name
    ) s;

    RETURN jsonb_build_object(
      'year', v_year,
      'totals', jsonb_build_object(
        'convencional', ROUND(v_convencional, 3),
        'filtrado', ROUND(v_filtrado, 3),
        'industrializado', ROUND(v_industrializado, 3),
        'total', ROUND(v_convencional + v_filtrado + v_industrializado, 3)
      ),
      'monthly', v_monthly,
      'operators', v_operators
    );
  END;
  $$;

  GRANT EXECUTE ON FUNCTION public.painel_dashboard_transbordo(integer) TO anon, authenticated;

  -- 4. painel_quitacao_ot_list -> public."01_transbordos" + public."01_expedicao" + public."01_lista_producoes"
  CREATE OR REPLACE FUNCTION public.painel_quitacao_ot_list(
    p_search text DEFAULT NULL,
    p_cliente text DEFAULT NULL,
    p_date_from date DEFAULT NULL,
    p_date_to date DEFAULT NULL,
    p_page integer DEFAULT 1,
    p_page_size integer DEFAULT 50,
    p_sort_dir text DEFAULT 'desc',
    p_operacao text DEFAULT NULL
  )
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $$
  DECLARE
    v_search text := NULLIF(btrim(COALESCE(p_search, '')), '');
    v_cliente text := NULLIF(btrim(COALESCE(p_cliente, '')), '');
    v_operacao text := lower(NULLIF(btrim(COALESCE(p_operacao, '')), ''));
    v_page integer := GREATEST(1, COALESCE(p_page, 1));
    v_size integer := LEAST(200, GREATEST(1, COALESCE(p_page_size, 50)));
    v_offset integer;
    v_asc boolean := lower(COALESCE(p_sort_dir, 'desc')) = 'asc';
    v_from_ts timestamptz := CASE WHEN p_date_from IS NULL THEN NULL ELSE p_date_from::timestamptz END;
    v_to_ts timestamptz := CASE WHEN p_date_to IS NULL THEN NULL ELSE ((p_date_to + 1)::timestamptz - interval '1 millisecond') END;
    v_total bigint := 0;
    v_rows jsonb := '[]'::jsonb;
    v_totals jsonb := jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0);
  BEGIN
    IF v_operacao IS NOT NULL
      AND v_operacao NOT IN ('industrializacao', 'filtracao', 'convencional') THEN
      v_operacao := NULL;
    END IF;

    v_offset := (v_page - 1) * v_size;

    WITH raw AS (
      SELECT
        CASE
          WHEN t.origem_modulo = 'INDUSTRIALIZACAO' THEN 'transbordo_ind'::text
          ELSE 'transbordo'::text
        END AS origem_fluxo,
        t.id::text AS record_id,
        COALESCE(NULLIF(btrim(t.codigo_transbordo), ''), t.id::text) AS id_exibido,
        (t.data::timestamptz) AS operation_at,
        COALESCE(NULLIF(btrim(t.produto_codigo), ''), NULLIF(btrim(rr.code), ''), '') AS produto_codigo,
        COALESCE(NULLIF(btrim(t.produto_nome), ''), '') AS produto_nome,
        COALESCE(NULLIF(btrim(t.cliente_nome), ''), '') AS cliente,
        CASE
          WHEN t.origem_modulo = 'TRANSBORDO' THEN
            painel_quitacao_ot_volume_litros(t.volume_total, t.massa_total, t.densidade::text, t.origens)
          ELSE COALESCE(t.volume_total, 0)::numeric
        END AS volume,
        COALESCE(t.volume_total, 0)::numeric AS volume_total,
        t.massa_total::numeric AS massa_total,
        NULLIF(btrim(COALESCE(t.densidade::text, '')), '') AS densidade,
        painel_quitacao_ot_as_array(t.operadores) AS operadores,
        painel_quitacao_ot_as_array(t.origens) AS origens_json,
        painel_quitacao_ot_as_array(t.destinos) AS destinos_json,
        COALESCE(
          (
            SELECT string_agg(DISTINCT NULLIF(btrim(COALESCE(o.elem->>'lote', o.elem->>'lot')), ''), ' ')
            FROM jsonb_array_elements(painel_quitacao_ot_as_array(t.origens)) o(elem)
          ),
          ''
        ) AS lote_text,
        COALESCE(
          (
            SELECT string_agg(
              DISTINCT NULLIF(btrim(COALESCE(
                o.elem->>'tanka_codigo',
                o.elem->>'container_number',
                o.elem->>'placa',
                o.elem->>'barril',
                o.elem->>'barril_number'
              )), ''),
              ' '
            )
            FROM jsonb_array_elements(painel_quitacao_ot_as_array(t.origens)) o(elem)
          ),
          ''
        ) AS tanque_origem_text,
        COALESCE(
          (
            SELECT string_agg(
              DISTINCT NULLIF(btrim(COALESCE(d.elem->>'placa', d.elem->>'tanka_codigo', d.elem->>'barril')), ''),
              ' '
            )
            FROM jsonb_array_elements(painel_quitacao_ot_as_array(t.destinos)) d(elem)
          ),
          ''
        ) AS tanque_destino_text,
        NULL::text AS packaging_type,
        NULL::text AS packaging_info,
        NULL::text AS status_text,
        NULL::jsonb AS raw_materials_used,
        false AS fractional_supply,
        NULL::text AS complement_status,
        NULL::numeric AS volume_apontado,
        NULL::numeric AS volume_pendente,
        COALESCE(cp.filtrado, false) AS produto_filtrado
      FROM public."01_transbordos" t
      LEFT JOIN public."01_cadastro_produtos" cp ON cp.id = t.produto_id
      LEFT JOIN LATERAL (
        SELECT r.code
        FROM public."01_receitas" r
        WHERE t.origem_modulo = 'INDUSTRIALIZACAO'
          AND lower(btrim(r.product_name)) = lower(btrim(COALESCE(t.produto_nome, '')))
        ORDER BY r.revision_number DESC NULLS LAST, r.created_date DESC NULLS LAST
        LIMIT 1
      ) rr ON true
      WHERE t.validacao = 'VALIDADO'
        AND (v_from_ts IS NULL OR t.data >= p_date_from)
        AND (v_to_ts IS NULL OR t.data <= p_date_to)

      UNION ALL

      SELECT
        'expedicao'::text AS origem_fluxo,
        ex.id::text AS record_id,
        COALESCE(NULLIF(btrim(ex.codigo_expedicao), ''), ex.id::text) AS id_exibido,
        (ex.data::timestamptz) AS operation_at,
        COALESCE(NULLIF(btrim(ex.produto_codigo), ''), NULLIF(btrim(rr.code), ''), '') AS produto_codigo,
        COALESCE(NULLIF(btrim(ex.produto_nome), ''), '') AS produto_nome,
        COALESCE(NULLIF(btrim(ex.cliente_nome), ''), '') AS cliente,
        COALESCE(ex.volume_total, 0)::numeric AS volume,
        COALESCE(ex.volume_total, 0)::numeric AS volume_total,
        ex.massa_total::numeric AS massa_total,
        NULLIF(btrim(COALESCE(ex.densidade::text, '')), '') AS densidade,
        painel_quitacao_ot_as_array(ex.operadores) AS operadores,
        painel_quitacao_ot_as_array(ex.origens) AS origens_json,
        painel_quitacao_ot_as_array(ex.destinos) AS destinos_json,
        COALESCE(NULLIF(btrim(ex.lote), ''), '') AS lote_text,
        COALESCE(
          (
            SELECT string_agg(
              DISTINCT NULLIF(btrim(COALESCE(o.elem->>'container_number', o.elem->>'barril_number')), ''),
              ' '
            )
            FROM jsonb_array_elements(painel_quitacao_ot_as_array(ex.origens)) o(elem)
          ),
          ''
        ) AS tanque_origem_text,
        COALESCE(NULLIF(btrim(ex.placa), ''), NULLIF(btrim(ex.barril), ''), '') AS tanque_destino_text,
        NULLIF(btrim(ex.tipo_embalagem), '') AS packaging_type,
        NULL::text AS packaging_info,
        NULL::text AS status_text,
        NULL::jsonb AS raw_materials_used,
        false AS fractional_supply,
        NULL::text AS complement_status,
        NULL::numeric AS volume_apontado,
        NULL::numeric AS volume_pendente,
        false AS produto_filtrado
      FROM public."01_expedicao" ex
      LEFT JOIN LATERAL (
        SELECT r.code
        FROM public."01_receitas" r
        WHERE lower(btrim(r.product_name)) = lower(btrim(COALESCE(ex.produto_nome, '')))
        ORDER BY r.revision_number DESC NULLS LAST, r.created_date DESC NULLS LAST
        LIMIT 1
      ) rr ON true
      WHERE ex.validacao = 'VALIDADO'
        AND (v_from_ts IS NULL OR ex.data >= p_date_from)
        AND (v_to_ts IS NULL OR ex.data <= p_date_to)

      UNION ALL

      SELECT
        'producao'::text AS origem_fluxo,
        p.id::text AS record_id,
        COALESCE(NULLIF(btrim(p.op_number), ''), p.id::text) AS id_exibido,
        COALESCE(p.end_time, p.date, p.updated_date, p.created_date) AS operation_at,
        COALESCE(NULLIF(btrim(r.code), ''), '') AS produto_codigo,
        COALESCE(NULLIF(btrim(p.product), ''), '') AS produto_nome,
        COALESCE(NULLIF(btrim(p.client), ''), '') AS cliente,
        CASE
          WHEN COALESCE(p.fractional_supply, false)
            AND COALESCE(p.complement_status, '') = 'Pendente'
            AND COALESCE(p.volume_pendente, 0) > 0.001
            AND COALESCE(p.volume_apontado, 0) > 0
          THEN p.volume_apontado::numeric
          ELSE COALESCE(p.volume, 0)::numeric
        END AS volume,
        NULL::numeric AS volume_total,
        NULL::numeric AS massa_total,
        NULL::text AS densidade,
        CASE
          WHEN NULLIF(btrim(p.operator), '') IS NULL THEN '[]'::jsonb
          ELSE jsonb_build_array(btrim(p.operator))
        END AS operadores,
        '[]'::jsonb AS origens_json,
        '[]'::jsonb AS destinos_json,
        COALESCE(NULLIF(btrim(p.lot), ''), '') AS lote_text,
        COALESCE(
          (
            SELECT string_agg(DISTINCT NULLIF(btrim(COALESCE(c.placa, c.barril)), ''), ' ')
            FROM public."01_vasilhames" c
            WHERE c.production_id = p.id::text
              OR (p.op_number IS NOT NULL AND c.numero_op = p.op_number)
          ),
          ''
        ) AS tanque_origem_text,
        ''::text AS tanque_destino_text,
        NULLIF(btrim(p.packaging_type), '') AS packaging_type,
        NULLIF(btrim(p.packaging_info), '') AS packaging_info,
        p.status AS status_text,
        CASE
          WHEN jsonb_array_length(painel_quitacao_ot_as_array(p.raw_materials_used)) > 0
          THEN '[{"present":true}]'::jsonb
          ELSE '[]'::jsonb
        END AS raw_materials_used,
        COALESCE(p.fractional_supply, false) AS fractional_supply,
        NULLIF(btrim(p.complement_status), '') AS complement_status,
        p.volume_apontado::numeric AS volume_apontado,
        p.volume_pendente::numeric AS volume_pendente,
        false AS produto_filtrado
      FROM public."01_lista_producoes" p
      LEFT JOIN public."01_receitas" r ON r.id = p.recipe_id
      WHERE p.status = 'Finalizado'
        AND (p.op_number IS NULL OR p.op_number NOT LIKE 'TB%')
        AND (v_from_ts IS NULL OR COALESCE(p.end_time, p.date, p.updated_date, p.created_date) >= v_from_ts)
        AND (v_to_ts IS NULL OR COALESCE(p.end_time, p.date, p.updated_date, p.created_date) <= v_to_ts)
    ),
    filtered AS (
      SELECT *
      FROM raw
      WHERE (v_cliente IS NULL OR lower(cliente) = lower(v_cliente))
        AND (
          v_search IS NULL
          OR produto_codigo ILIKE '%' || v_search || '%'
          OR produto_nome ILIKE '%' || v_search || '%'
          OR lote_text ILIKE '%' || v_search || '%'
          OR tanque_origem_text ILIKE '%' || v_search || '%'
          OR tanque_destino_text ILIKE '%' || v_search || '%'
          OR id_exibido ILIKE '%' || v_search || '%'
        )
    ),
    classified AS (
      SELECT
        f.*,
        CASE
          WHEN f.origem_fluxo = 'producao' THEN 'industrializacao'
          WHEN f.origem_fluxo IN ('transbordo_ind', 'expedicao') THEN 'convencional'
          WHEN EXISTS (
            SELECT 1
            FROM jsonb_array_elements(f.origens_json) o(elem)
            WHERE lower(NULLIF(btrim(COALESCE(o.elem->>'tipo_origem', o.elem->>'tipo')), ''))
                  IN ('entrada', 'granel')
              OR NULLIF(btrim(COALESCE(o.elem->>'tipo_origem', o.elem->>'tipo')), '') IS NULL
          )
            AND jsonb_array_length(f.origens_json) > 0
            THEN 'convencional'
          WHEN COALESCE(f.produto_filtrado, false)
            AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements(f.origens_json) o(elem)
              WHERE lower(COALESCE(o.elem->>'tipo_origem', '')) = 'tanka'
            )
            THEN 'filtracao'
          ELSE 'convencional'
        END AS operacao
      FROM filtered f
    ),
    scoped AS (
      SELECT * FROM classified WHERE v_operacao IS NULL OR operacao = v_operacao
    ),
    counted AS (
      SELECT count(*)::bigint AS total FROM scoped
    ),
    totals AS (
      SELECT jsonb_build_object(
        'industrializacao', COALESCE(SUM(volume) FILTER (WHERE operacao = 'industrializacao'), 0),
        'filtracao', COALESCE(SUM(volume) FILTER (WHERE operacao = 'filtracao'), 0),
        'convencional', COALESCE(SUM(volume) FILTER (WHERE operacao = 'convencional'), 0)
      ) AS payload
      FROM classified
    ),
    page AS (
      SELECT s.*
      FROM scoped s
      ORDER BY
        CASE WHEN v_asc THEN s.operation_at END ASC NULLS LAST,
        CASE WHEN NOT v_asc THEN s.operation_at END DESC NULLS LAST,
        s.id_exibido DESC
      OFFSET v_offset
      LIMIT v_size
    )
    SELECT
      (SELECT total FROM counted),
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'origem_fluxo', p.origem_fluxo,
              'record_id', p.record_id,
              'id_exibido', p.id_exibido,
              'operation_at', p.operation_at,
              'produto_codigo', p.produto_codigo,
              'produto_nome', p.produto_nome,
              'cliente', p.cliente,
              'volume', p.volume,
              'volume_total', p.volume_total,
              'massa_total', p.massa_total,
              'densidade', p.densidade,
              'operadores', p.operadores,
              'lote', p.lote_text,
              'origens', p.origens_json,
              'destinos', p.destinos_json,
              'packaging_type', p.packaging_type,
              'packaging_info', p.packaging_info,
              'status', p.status_text,
              'raw_materials_used', p.raw_materials_used,
              'fractional_supply', p.fractional_supply,
              'complement_status', p.complement_status,
              'volume_apontado', p.volume_apontado,
              'volume_pendente', p.volume_pendente,
              'produto_filtrado', p.produto_filtrado
            )
            ORDER BY
              CASE WHEN v_asc THEN p.operation_at END ASC NULLS LAST,
              CASE WHEN NOT v_asc THEN p.operation_at END DESC NULLS LAST,
              p.id_exibido DESC
          )
          FROM page p
        ),
        '[]'::jsonb
      ),
      COALESCE(
        (SELECT payload FROM totals),
        jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0)
      )
    INTO v_total, v_rows, v_totals;

    RETURN jsonb_build_object(
      'rows', v_rows,
      'total', v_total,
      'page', v_page,
      'page_size', v_size,
      'totals', COALESCE(v_totals, jsonb_build_object('industrializacao', 0, 'filtracao', 0, 'convencional', 0))
    );
  END;
  $$;

  GRANT EXECUTE ON FUNCTION public.painel_quitacao_ot_list(text, text, date, date, integer, integer, text, text) TO anon, authenticated;

  SELECT pg_notify('pgrst', 'reload schema');
