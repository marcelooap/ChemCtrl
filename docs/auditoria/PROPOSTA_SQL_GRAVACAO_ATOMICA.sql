-- =============================================================================
-- PROPOSTA PARA REVISÃO. NÃO FOI EXECUTADA NEM TESTADA EM NENHUM BANCO.
-- =============================================================================
-- Problema: envase, transferência, transbordo, saída e OP gravam em várias
-- tabelas com chamadas separadas. O navegador hoje desfaz as etapas quando uma
-- falha, mas não consegue desfazer se a página fechar ou a internet cair.
--
-- Proposta: uma função que recebe todas as gravações da operação e aplica em uma
-- transação só. Se qualquer uma falhar, o Postgres desfaz todas.
--
-- Decisões:
--  * SECURITY INVOKER: valem as permissões e políticas RLS de quem chama.
--  * Lista fechada de tabelas; nome de tabela e coluna nunca vêm sem conferência.
--  * `updated_at` esperado: recusa se outra pessoa alterou a linha no intervalo.
--  * Toda alteração ou exclusão precisa atingir exatamente uma linha.
--
-- Antes de aplicar: testar em uma cópia do banco, conferir se todas as tabelas da
-- lista têm `id` e `updated_at`, e medir com o volume real.
--
-- Formato de cada item de p_gravacoes:
--   {"tabela":"01_vasilhames","acao":"update","id":"…","updated_at":"…","dados":{…}}
--   acao: insert | update | delete
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.aplicar_gravacoes_atomicas(p_gravacoes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_tabelas constant text[] := ARRAY[
    '01_vasilhames', '01_transbordos', '01_expedicao', '01_estoque_produtos',
    't_saidas', 't_filtracoes', 't_material_reservas'
  ];
  v_item     jsonb;
  v_tabela   text;
  v_acao     text;
  v_colunas  text;
  v_linha    jsonb;
  v_total    integer;
  v_retorno  jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(p_gravacoes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_gravacoes deve ser uma lista';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_gravacoes) LOOP
    v_tabela := v_item->>'tabela';
    v_acao   := v_item->>'acao';
    v_linha  := NULL;

    IF v_tabela IS NULL OR NOT (v_tabela = ANY (c_tabelas)) THEN
      RAISE EXCEPTION 'Tabela não permitida: %', v_tabela;
    END IF;
    IF v_acao IN ('update', 'delete') AND v_item->>'id' IS NULL THEN
      RAISE EXCEPTION 'Gravação sem id em %', v_tabela;
    END IF;

    IF v_acao IN ('insert', 'update') THEN
      -- Só colunas que existem na tabela e que o banco não calcula sozinho.
      SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position)
        INTO v_colunas
        FROM information_schema.columns c
       WHERE c.table_schema = 'public'
         AND c.table_name = v_tabela
         AND c.is_generated = 'NEVER'
         AND (v_item->'dados') ? c.column_name
         AND NOT (v_acao = 'update' AND c.column_name = 'id');
      IF v_colunas IS NULL THEN
        RAISE EXCEPTION 'Nenhuma coluna válida para gravar em %', v_tabela;
      END IF;
    END IF;

    IF v_acao = 'insert' THEN
      EXECUTE format(
        'INSERT INTO public.%1$I AS t (%2$s)
         SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1)
         RETURNING to_jsonb(t)',
        v_tabela, v_colunas
      ) INTO v_linha USING v_item->'dados';

    ELSIF v_acao = 'update' THEN
      EXECUTE format(
        'UPDATE public.%1$I AS t SET (%2$s) =
           (SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1))
          WHERE t.id::text = $2
            AND ($3 IS NULL OR t.updated_at = $3::timestamptz)
         RETURNING to_jsonb(t)',
        v_tabela, v_colunas
      ) INTO v_linha USING v_item->'dados', v_item->>'id', v_item->>'updated_at';

    ELSIF v_acao = 'delete' THEN
      EXECUTE format(
        'DELETE FROM public.%1$I AS t
          WHERE t.id::text = $1
            AND ($2 IS NULL OR t.updated_at = $2::timestamptz)
         RETURNING to_jsonb(t)',
        v_tabela
      ) INTO v_linha USING v_item->>'id', v_item->>'updated_at';

    ELSE
      RAISE EXCEPTION 'Ação não permitida: %', v_acao;
    END IF;

    GET DIAGNOSTICS v_total = ROW_COUNT;
    IF v_total <> 1 OR v_linha IS NULL THEN
      RAISE EXCEPTION 'Registro % de % foi alterado ou excluído por outro usuário',
        coalesce(v_item->>'id', '(novo)'), v_tabela
        USING ERRCODE = '40001';
    END IF;

    v_retorno := v_retorno || jsonb_build_array(v_linha);
  END LOOP;

  RETURN v_retorno;
END;
$$;

-- O sistema acessa com a chave pública; confirmar qual papel deve executar.
REVOKE ALL ON FUNCTION public.aplicar_gravacoes_atomicas(jsonb) FROM PUBLIC;
-- GRANT EXECUTE ON FUNCTION public.aplicar_gravacoes_atomicas(jsonb) TO <papel>;

-- Proposital: termina desfazendo. Trocar por COMMIT somente após a revisão.
ROLLBACK;
