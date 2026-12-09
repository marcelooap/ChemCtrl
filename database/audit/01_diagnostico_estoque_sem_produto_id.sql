-- ============================================================================
-- ChemCtrl — DIAGNÓSTICO DETALHADO: estoque_produtos SEM produto_id (SOMENTE LEITURA)
-- ============================================================================
-- Origem da investigação:
--   Bloco [2.06] da auditoria consolidada (365 registros em estoque_produtos
--   com produto_id IS NULL).
--
-- Finalidade:
--   1. Resumir quantitativamente os registros por origem, situação de saldo e
--      nível de correspondência com cadastro_produtos (considerando cliente_id)
--      ([3.01]).
--   2. Listar integralmente cada registro sem produto_id, separado por saldo
--      (negativo, positivo, zero), com dados completos do lote, entrada,
--      referências em outras tabelas e correspondências exatas em
--      cadastro_produtos separadas por compatibilidade de cliente — sem
--      associação automática por semelhança ([3.02]).
--   3. Agrupar por padrão (origem, produto_codigo, produto_nome) para agilizar
--      a conferência manual ([3.03]).
--   4. Exibir evidências históricas em todas as 6 fontes relacionadas
--      (t_vasilhames, t_transbordo_validacoes, t_material_reservas,
--      ind_retornos_perdas, t_estoque_ajustes_manuais e t_estoque_bloqueios)
--      ([3.04]).
--
-- Regras obrigatórias:
--   - Exclusivamente SELECT (somente leitura).
--   - NÃO altera tabelas, dados, migrations, constraints ou permissões.
--   - NÃO presume correspondências nem faz matching aproximado/fuzzy por nome.
--   - Execute cada bloco [3.01] a [3.04] individualmente no SQL Editor do
--     Supabase (Ctrl+Enter sobre o bloco selecionado).
-- ============================================================================


-- ============================================================================
-- [3.01] Resumo quantitativo por origem, situação do saldo e correspondência
-- ============================================================================
-- Regra de classificação de correspondência com cadastro_produtos:
--   - CORRESPONDENCIA_INEQUIVOCA_CODIGO_NOME_E_CLIENTE:
--       exatamente 1 candidato NO TOTAL com codigo + produto normalizados idênticos,
--       possuindo cliente_id preenchido e igual ao cliente_id do estoque.
--   - Qualquer segundo candidato com o mesmo codigo + produto (independentemente
--     do cliente_id) é classificado para conferência manual.
--   - Demais casos (ambos sem cliente_id, apenas um lado com cliente_id,
--     cliente_id divergente, apenas código ou apenas nome) também são
--     classificados explicitamente para conferência manual.
WITH base AS (
  SELECT
    ep.id,
    ep.origem,
    ep.produto_codigo,
    ep.produto_nome,
    ep.cliente_id,
    ep.saldo_inicial,
    ep.expedido,
    ep.saldo_final,
    CASE
      WHEN ep.saldo_final IS NULL THEN 'SALDO_NULO'
      WHEN ep.saldo_final < 0 THEN 'SALDO_NEGATIVO'
      WHEN ep.saldo_final > 0 THEN 'SALDO_POSITIVO'
      ELSE 'SALDO_ZERO'
    END AS situacao_saldo
  FROM public.estoque_produtos ep
  WHERE ep.produto_id IS NULL
),
matches AS (
  SELECT
    b.id,
    b.origem,
    b.situacao_saldo,
    b.saldo_inicial,
    b.expedido,
    b.saldo_final,
    -- 1a) Exato (codigo + nome) com cliente_id preenchido e IGUAL em ambos os lados
    (
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NOT NULL
        AND cp.cliente_id IS NOT NULL
        AND cp.cliente_id::text = b.cliente_id::text
    ) AS qtd_match_cod_nome_cliente_ok,
    -- 1b) Exato (codigo + nome) com AMBOS sem cliente_id
    (
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NULL
        AND cp.cliente_id IS NULL
    ) AS qtd_match_cod_nome_ambos_sem_cliente,
    -- 1c) Exato (codigo + nome) com APENAS UM lado possuindo cliente_id (cliente não confirmável)
    (
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND ((b.cliente_id IS NOT NULL) <> (cp.cliente_id IS NOT NULL))
    ) AS qtd_match_cod_nome_cliente_nao_confirmavel,
    -- 1d) Exato (codigo + nome) com cliente_id preenchido em ambos e DIFERENTE (incompatível)
    (
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NOT NULL
        AND cp.cliente_id IS NOT NULL
        AND cp.cliente_id::text <> b.cliente_id::text
    ) AS qtd_match_cod_nome_cliente_incompativel,
    -- 2) Correspondência exata apenas por codigo normalizado
    (
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
    ) AS qtd_match_so_codigo,
    -- 3) Correspondência exata apenas por nome normalizado (sem semelhança fuzzy)
    (
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
    ) AS qtd_match_so_nome_exato
  FROM base b
),
classificado AS (
  SELECT
    m.*,
    CASE
      WHEN m.qtd_match_cod_nome_cliente_ok = 1
       AND m.qtd_match_cod_nome_ambos_sem_cliente = 0
       AND m.qtd_match_cod_nome_cliente_nao_confirmavel = 0
       AND m.qtd_match_cod_nome_cliente_incompativel = 0
        THEN 'CORRESPONDENCIA_INEQUIVOCA_CODIGO_NOME_E_CLIENTE'
      WHEN (
        m.qtd_match_cod_nome_cliente_ok
        + m.qtd_match_cod_nome_ambos_sem_cliente
        + m.qtd_match_cod_nome_cliente_nao_confirmavel
        + m.qtd_match_cod_nome_cliente_incompativel
      ) > 1
        THEN 'CONFERENCIA_MANUAL_MULTIPLOS_CODIGO_E_NOME'
      WHEN m.qtd_match_cod_nome_ambos_sem_cliente = 1
        THEN 'CONFERENCIA_MANUAL_CODIGO_E_NOME_SEM_CONFIRMACAO_CLIENTE'
      WHEN m.qtd_match_cod_nome_cliente_nao_confirmavel = 1
        THEN 'CONFERENCIA_MANUAL_CODIGO_E_NOME_CLIENTE_NAO_CONFIRMAVEL'
      WHEN m.qtd_match_cod_nome_cliente_incompativel = 1
        THEN 'CONFERENCIA_MANUAL_CODIGO_E_NOME_CLIENTE_INCOMPATIVEL'
      WHEN m.qtd_match_so_codigo = 1 THEN 'CONFERENCIA_MANUAL_CANDIDATO_UNICO_SO_CODIGO'
      WHEN m.qtd_match_so_codigo > 1 THEN 'CONFERENCIA_MANUAL_MULTIPLOS_SO_CODIGO'
      WHEN m.qtd_match_so_nome_exato >= 1 THEN 'CONFERENCIA_MANUAL_SO_NOME_EXATO'
      ELSE 'CONFERENCIA_MANUAL_SEM_CORRESPONDENCIA_DIRETA'
    END AS situacao_correspondencia
  FROM matches m
)
SELECT
  CASE GROUPING(origem, situacao_saldo, situacao_correspondencia)
    WHEN 0 THEN 'DETALHE'
    WHEN 1 THEN 'SUBTOTAL_SALDO'
    WHEN 3 THEN 'SUBTOTAL_ORIGEM'
    WHEN 7 THEN 'TOTAL_GERAL'
  END AS nivel_agregacao,
  CASE
    WHEN GROUPING(origem) = 1 THEN 'TOTAL_GERAL'
    WHEN origem IS NULL THEN 'ORIGEM_NULA'
    ELSE origem
  END AS origem,
  CASE
    WHEN GROUPING(situacao_saldo) = 1 THEN 'SUBTOTAL'
    ELSE situacao_saldo
  END AS situacao_saldo,
  CASE
    WHEN GROUPING(situacao_correspondencia) = 1 THEN 'SUBTOTAL'
    ELSE situacao_correspondencia
  END AS situacao_correspondencia,
  COUNT(*)::bigint AS qtd_registros,
  round(COALESCE(SUM(saldo_inicial), 0)::numeric, 3) AS soma_saldo_inicial,
  round(COALESCE(SUM(expedido), 0)::numeric, 3) AS soma_expedido,
  round(COALESCE(SUM(saldo_final), 0)::numeric, 3) AS soma_saldo_final
FROM classificado
GROUP BY ROLLUP (origem, situacao_saldo, situacao_correspondencia)
ORDER BY
  GROUPING(origem),
  origem NULLS LAST,
  GROUPING(situacao_saldo),
  CASE situacao_saldo
    WHEN 'SALDO_NEGATIVO' THEN 1
    WHEN 'SALDO_POSITIVO' THEN 2
    WHEN 'SALDO_ZERO' THEN 3
    WHEN 'SALDO_NULO' THEN 4
    ELSE 5
  END,
  GROUPING(situacao_correspondencia),
  situacao_correspondencia NULLS LAST;


-- ============================================================================
-- [3.02] Listagem completa dos registros sem produto_id (com referências e candidatos)
-- ============================================================================
WITH base AS (
  SELECT
    ep.id AS estoque_id,
    ep.id_entrada,
    ep.origem,
    ep.produto_codigo,
    ep.produto_nome,
    ep.cliente_id,
    ep.cliente_nome,
    c.nome AS cliente_cadastro,
    ep.lote,
    ep.unidade_medida,
    ep.saldo_inicial,
    ep.expedido,
    ep.saldo_final,
    ep.bloqueado,
    ep.data AS data_entrada,
    ep.nota_fiscal,
    ep.vasilhame_id,
    ep.legacy_entrada_id,
    ep.legacy_entrada_codigo,
    ep.legacy_estoque_id,
    ep.legacy_mp_id_text,
    ep.legacy_mp_entry_id,
    ep.created_at,
    CASE
      WHEN ep.saldo_final IS NULL THEN 'SALDO_NULO'
      WHEN ep.saldo_final < 0 THEN 'SALDO_NEGATIVO'
      WHEN ep.saldo_final > 0 THEN 'SALDO_POSITIVO'
      ELSE 'SALDO_ZERO'
    END AS situacao_saldo
  FROM public.estoque_produtos ep
  LEFT JOIN public.t_clientes c
    ON c.id::text = ep.cliente_id::text
  WHERE ep.produto_id IS NULL
),
refs_ajustes AS (
  SELECT
    b.estoque_id,
    COUNT(a.id)::bigint AS qtd_ajustes_manuais
  FROM base b
  LEFT JOIN public.t_estoque_ajustes_manuais a
    ON a.estoque_produtos_id::text = b.estoque_id::text
    OR (b.legacy_estoque_id IS NOT NULL AND a.estoque_id::text = b.legacy_estoque_id::text)
  GROUP BY b.estoque_id
),
refs_bloqueios AS (
  SELECT
    b.estoque_id,
    COUNT(bl.id)::bigint AS qtd_eventos_bloqueio
  FROM base b
  LEFT JOIN public.t_estoque_bloqueios bl
    ON bl.estoque_produtos_id::text = b.estoque_id::text
  GROUP BY b.estoque_id
),
refs_retornos AS (
  SELECT
    b.estoque_id,
    COUNT(rp.id)::bigint AS qtd_retornos_perdas
  FROM base b
  LEFT JOIN public.ind_retornos_perdas rp
    ON rp.stock_produto_id::text = b.estoque_id::text
    OR (
      b.legacy_mp_id_text IS NOT NULL
      AND btrim(b.legacy_mp_id_text) <> ''
      AND rp.stock_id IS NOT NULL
      AND btrim(rp.stock_id::text) = btrim(b.legacy_mp_id_text)
    )
  GROUP BY b.estoque_id
),
refs_validacoes AS (
  SELECT
    b.estoque_id,
    COUNT(tv.id)::bigint AS qtd_transbordo_validacoes,
    array_remove(array_agg(DISTINCT tv.produto_id::text), NULL) AS validacoes_produto_ids
  FROM base b
  LEFT JOIN public.t_transbordo_validacoes tv
    ON b.legacy_entrada_id IS NOT NULL
    AND tv.entrada_id::text = b.legacy_entrada_id::text
  GROUP BY b.estoque_id
),
refs_reservas AS (
  SELECT
    b.estoque_id,
    COUNT(r.id)::bigint AS qtd_reservas_relacionadas,
    COUNT(r.id) FILTER (WHERE r.status = 'ativa')::bigint AS qtd_reservas_ativas,
    array_remove(array_agg(DISTINCT r.produto_id::text), NULL) AS reservas_produto_ids
  FROM base b
  LEFT JOIN public.t_material_reservas r
    ON b.lote IS NOT NULL AND btrim(b.lote) <> ''
    AND r.lote IS NOT NULL AND btrim(r.lote) <> ''
    AND lower(btrim(r.lote)) = lower(btrim(b.lote))
    AND b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
    AND r.produto_codigo IS NOT NULL AND btrim(r.produto_codigo) <> ''
    AND lower(btrim(r.produto_codigo)) = lower(btrim(b.produto_codigo))
    AND (
      (b.cliente_id IS NOT NULL AND r.cliente_id IS NOT NULL AND r.cliente_id::text = b.cliente_id::text)
      OR (
        b.cliente_id IS NULL AND r.cliente_id IS NULL
        AND NULLIF(btrim(COALESCE(b.cliente_nome, '')), '') IS NOT NULL
        AND NULLIF(btrim(COALESCE(r.cliente_nome, '')), '') IS NOT NULL
        AND lower(btrim(r.cliente_nome)) = lower(btrim(b.cliente_nome))
      )
    )
  GROUP BY b.estoque_id
),
candidatos AS (
  SELECT
    b.estoque_id,
    -- 1a) Exato (codigo + nome) + cliente_id igual em ambos os lados
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NOT NULL
        AND cp.cliente_id IS NOT NULL
        AND cp.cliente_id::text = b.cliente_id::text
    ), 0) AS qtd_match_cod_nome_cliente_ok,
    (
      SELECT array_agg(
        format('%s (%s | %s | cliente_id=%s | origem=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'), COALESCE(cp.origem, ''))
        ORDER BY cp.id::text
      )
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NOT NULL
        AND cp.cliente_id IS NOT NULL
        AND cp.cliente_id::text = b.cliente_id::text
    ) AS candidatos_cod_nome_cliente_ok,
    -- 1b) Exato (codigo + nome) com AMBOS sem cliente_id
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NULL
        AND cp.cliente_id IS NULL
    ), 0) AS qtd_match_cod_nome_ambos_sem_cliente,
    -- 1c) Exato (codigo + nome) com APENAS UM lado possuindo cliente_id
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND ((b.cliente_id IS NOT NULL) <> (cp.cliente_id IS NOT NULL))
    ), 0) AS qtd_match_cod_nome_cliente_nao_confirmavel,
    -- Lista consolidada de candidatos (codigo + nome) sem confirmação de cliente (1b + 1c)
    (
      SELECT array_agg(
        format('%s (%s | %s | cliente_id=%s | origem=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'), COALESCE(cp.origem, ''))
        ORDER BY cp.id::text
      )
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND (b.cliente_id IS NULL OR cp.cliente_id IS NULL)
    ) AS candidatos_cod_nome_sem_confirmacao_cliente,
    -- 1d) Exato (codigo + nome) com cliente_id preenchido em ambos e DIFERENTE (incompatível)
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NOT NULL
        AND cp.cliente_id IS NOT NULL
        AND cp.cliente_id::text <> b.cliente_id::text
    ), 0) AS qtd_match_cod_nome_cliente_incompativel,
    (
      SELECT array_agg(
        format('%s (%s | %s | cliente_id=%s | origem=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'), COALESCE(cp.origem, ''))
        ORDER BY cp.id::text
      )
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
        AND b.cliente_id IS NOT NULL
        AND cp.cliente_id IS NOT NULL
        AND cp.cliente_id::text <> b.cliente_id::text
    ) AS candidatos_cod_nome_cliente_incompativel,
    -- 2) Candidatos exatos apenas por codigo
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
    ), 0) AS qtd_match_so_codigo,
    (
      SELECT array_agg(
        format('%s (%s | %s | cliente_id=%s | origem=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'), COALESCE(cp.origem, ''))
        ORDER BY cp.id::text
      )
      FROM public.cadastro_produtos cp
      WHERE b.produto_codigo IS NOT NULL AND btrim(b.produto_codigo) <> ''
        AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
        AND lower(btrim(cp.codigo)) = lower(btrim(b.produto_codigo))
    ) AS candidatos_so_codigo,
    -- 3) Candidatos exatos apenas por nome (sem similaridade aproximada)
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM public.cadastro_produtos cp
      WHERE b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
    ), 0) AS qtd_match_so_nome_exato,
    (
      SELECT array_agg(
        format('%s (%s | %s | cliente_id=%s | origem=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'), COALESCE(cp.origem, ''))
        ORDER BY cp.id::text
      )
      FROM public.cadastro_produtos cp
      WHERE b.produto_nome IS NOT NULL AND btrim(b.produto_nome) <> ''
        AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
        AND lower(btrim(cp.produto)) = lower(btrim(b.produto_nome))
    ) AS candidatos_so_nome_exato
  FROM base b
)
SELECT
  b.situacao_saldo,
  CASE
    WHEN cand.qtd_match_cod_nome_cliente_ok = 1
     AND cand.qtd_match_cod_nome_ambos_sem_cliente = 0
     AND cand.qtd_match_cod_nome_cliente_nao_confirmavel = 0
     AND cand.qtd_match_cod_nome_cliente_incompativel = 0
      THEN 'CORRESPONDENCIA_INEQUIVOCA_CODIGO_NOME_E_CLIENTE'
    WHEN (
      cand.qtd_match_cod_nome_cliente_ok
      + cand.qtd_match_cod_nome_ambos_sem_cliente
      + cand.qtd_match_cod_nome_cliente_nao_confirmavel
      + cand.qtd_match_cod_nome_cliente_incompativel
    ) > 1
      THEN 'CONFERENCIA_MANUAL_MULTIPLOS_CODIGO_E_NOME'
    WHEN cand.qtd_match_cod_nome_ambos_sem_cliente = 1
      THEN 'CONFERENCIA_MANUAL_CODIGO_E_NOME_SEM_CONFIRMACAO_CLIENTE'
    WHEN cand.qtd_match_cod_nome_cliente_nao_confirmavel = 1
      THEN 'CONFERENCIA_MANUAL_CODIGO_E_NOME_CLIENTE_NAO_CONFIRMAVEL'
    WHEN cand.qtd_match_cod_nome_cliente_incompativel = 1
      THEN 'CONFERENCIA_MANUAL_CODIGO_E_NOME_CLIENTE_INCOMPATIVEL'
    WHEN cand.qtd_match_so_codigo = 1 THEN 'CONFERENCIA_MANUAL_CANDIDATO_UNICO_SO_CODIGO'
    WHEN cand.qtd_match_so_codigo > 1 THEN 'CONFERENCIA_MANUAL_MULTIPLOS_SO_CODIGO'
    WHEN cand.qtd_match_so_nome_exato >= 1 THEN 'CONFERENCIA_MANUAL_SO_NOME_EXATO'
    ELSE 'CONFERENCIA_MANUAL_SEM_CORRESPONDENCIA_DIRETA'
  END AS situacao_correspondencia,
  b.estoque_id,
  b.origem,
  b.produto_codigo,
  b.produto_nome,
  b.cliente_id,
  COALESCE(b.cliente_cadastro, b.cliente_nome) AS cliente,
  b.lote,
  b.unidade_medida,
  b.saldo_inicial,
  b.expedido,
  b.saldo_final,
  b.bloqueado,
  b.id_entrada,
  b.data_entrada,
  b.nota_fiscal,
  b.legacy_entrada_id,
  b.legacy_entrada_codigo,
  b.legacy_mp_entry_id,
  b.legacy_estoque_id,
  b.legacy_mp_id_text,
  b.vasilhame_id,
  v.placa AS vasilhame_placa,
  v.produto_id AS vasilhame_produto_id,
  v.produto_nome AS vasilhame_produto_nome,
  COALESCE(ra.qtd_ajustes_manuais, 0)::bigint AS qtd_ajustes_manuais,
  COALESCE(rb.qtd_eventos_bloqueio, 0)::bigint AS qtd_eventos_bloqueio,
  COALESCE(rr.qtd_retornos_perdas, 0)::bigint AS qtd_retornos_perdas,
  COALESCE(rv.qtd_transbordo_validacoes, 0)::bigint AS qtd_transbordo_validacoes,
  rv.validacoes_produto_ids,
  COALESCE(res.qtd_reservas_relacionadas, 0)::bigint AS qtd_reservas_relacionadas,
  COALESCE(res.qtd_reservas_ativas, 0)::bigint AS qtd_reservas_ativas,
  res.reservas_produto_ids,
  cand.qtd_match_cod_nome_cliente_ok,
  cand.candidatos_cod_nome_cliente_ok,
  cand.qtd_match_cod_nome_ambos_sem_cliente,
  cand.qtd_match_cod_nome_cliente_nao_confirmavel,
  cand.candidatos_cod_nome_sem_confirmacao_cliente,
  cand.qtd_match_cod_nome_cliente_incompativel,
  cand.candidatos_cod_nome_cliente_incompativel,
  cand.qtd_match_so_codigo,
  cand.candidatos_so_codigo,
  cand.qtd_match_so_nome_exato,
  cand.candidatos_so_nome_exato
FROM base b
LEFT JOIN public.t_vasilhames v
  ON b.vasilhame_id IS NOT NULL
  AND v.id::text = b.vasilhame_id::text
LEFT JOIN refs_ajustes ra ON ra.estoque_id = b.estoque_id
LEFT JOIN refs_bloqueios rb ON rb.estoque_id = b.estoque_id
LEFT JOIN refs_retornos rr ON rr.estoque_id = b.estoque_id
LEFT JOIN refs_validacoes rv ON rv.estoque_id = b.estoque_id
LEFT JOIN refs_reservas res ON res.estoque_id = b.estoque_id
LEFT JOIN candidatos cand ON cand.estoque_id = b.estoque_id
ORDER BY
  CASE b.situacao_saldo
    WHEN 'SALDO_NEGATIVO' THEN 1
    WHEN 'SALDO_POSITIVO' THEN 2
    WHEN 'SALDO_ZERO' THEN 3
    ELSE 4
  END,
  b.origem,
  b.saldo_final DESC NULLS LAST,
  b.estoque_id;


-- ============================================================================
-- [3.03] Visão agrupada por padrão (origem, produto_codigo, produto_nome)
-- ============================================================================
-- Facilita a revisão manual em lote de registros que compartilham exatamente
-- a mesma identificação textual de produto.
WITH grupos AS (
  SELECT
    COALESCE(ep.origem, 'ORIGEM_NULA') AS origem,
    NULLIF(btrim(COALESCE(ep.produto_codigo, '')), '') AS codigo_limpo,
    NULLIF(btrim(COALESCE(ep.produto_nome, '')), '') AS nome_limpo,
    COUNT(*)::bigint AS qtd_lotes,
    COUNT(*) FILTER (WHERE ep.saldo_final > 0)::bigint AS qtd_saldo_positivo,
    COUNT(*) FILTER (WHERE ep.saldo_final = 0)::bigint AS qtd_saldo_zero,
    COUNT(*) FILTER (WHERE ep.saldo_final < 0)::bigint AS qtd_saldo_negativo,
    COUNT(*) FILTER (WHERE ep.saldo_final IS NULL)::bigint AS qtd_saldo_nulo,
    round(COALESCE(SUM(ep.saldo_final), 0)::numeric, 3) AS soma_saldo_final,
    array_agg(DISTINCT COALESCE(c.nome, ep.cliente_nome, 'SEM_CLIENTE')) AS clientes_envolvidos,
    array_agg(ep.id ORDER BY ep.id) AS estoque_ids
  FROM public.estoque_produtos ep
  LEFT JOIN public.t_clientes c
    ON c.id::text = ep.cliente_id::text
  WHERE ep.produto_id IS NULL
  GROUP BY
    COALESCE(ep.origem, 'ORIGEM_NULA'),
    NULLIF(btrim(COALESCE(ep.produto_codigo, '')), ''),
    NULLIF(btrim(COALESCE(ep.produto_nome, '')), '')
)
SELECT
  g.origem,
  g.codigo_limpo AS produto_codigo,
  g.nome_limpo AS produto_nome,
  g.qtd_lotes,
  g.qtd_saldo_positivo,
  g.qtd_saldo_zero,
  g.qtd_saldo_negativo,
  g.qtd_saldo_nulo,
  g.soma_saldo_final,
  g.clientes_envolvidos,
  (
    SELECT COUNT(*)::bigint
    FROM public.cadastro_produtos cp
    WHERE g.codigo_limpo IS NOT NULL
      AND g.nome_limpo IS NOT NULL
      AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
      AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
      AND lower(btrim(cp.codigo)) = lower(g.codigo_limpo)
      AND lower(btrim(cp.produto)) = lower(g.nome_limpo)
  ) AS qtd_match_codigo_e_nome,
  (
    SELECT array_agg(
      format('%s (%s | %s | cliente_id=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'))
      ORDER BY cp.id::text
    )
    FROM public.cadastro_produtos cp
    WHERE g.codigo_limpo IS NOT NULL
      AND cp.codigo IS NOT NULL AND btrim(cp.codigo) <> ''
      AND lower(btrim(cp.codigo)) = lower(g.codigo_limpo)
  ) AS candidatos_por_codigo,
  (
    SELECT array_agg(
      format('%s (%s | %s | cliente_id=%s)', cp.id::text, COALESCE(cp.codigo, ''), COALESCE(cp.produto, ''), COALESCE(cp.cliente_id::text, 'NULL'))
      ORDER BY cp.id::text
    )
    FROM public.cadastro_produtos cp
    WHERE g.nome_limpo IS NOT NULL
      AND cp.produto IS NOT NULL AND btrim(cp.produto) <> ''
      AND lower(btrim(cp.produto)) = lower(g.nome_limpo)
  ) AS candidatos_por_nome_exato,
  (
    SELECT array_agg(DISTINCT format('%s (%s | %s)', r.materia_prima_id::text, COALESCE(r.mp_code, ''), COALESCE(r.mp_name, '')))
    FROM public.receitas r
    WHERE r.materia_prima_id IS NOT NULL
      AND (
        (g.codigo_limpo IS NOT NULL AND r.mp_code IS NOT NULL AND lower(btrim(r.mp_code)) = lower(g.codigo_limpo))
        OR (g.nome_limpo IS NOT NULL AND r.mp_name IS NOT NULL AND lower(btrim(r.mp_name)) = lower(g.nome_limpo))
      )
  ) AS evidencias_receitas_mp,
  g.estoque_ids
FROM grupos g
ORDER BY
  g.qtd_saldo_positivo DESC,
  g.soma_saldo_final DESC,
  g.qtd_lotes DESC,
  g.origem,
  g.codigo_limpo NULLS LAST;


-- ============================================================================
-- [3.04] Evidências históricas em todas as 6 tabelas relacionadas
-- ============================================================================
-- Apresenta vínculos existentes em:
--   1. t_vasilhames               (possui produto_id)
--   2. t_transbordo_validacoes    (possui produto_id)
--   3. t_material_reservas        (possui produto_id)
--   4. ind_retornos_perdas        (não possui produto_id; exibe mp_code, mp_name, lot, quantity)
--   5. t_estoque_ajustes_manuais  (não possui produto_id; exibe produto_codigo, produto_nome, lote, quantidade_signed)
--   6. t_estoque_bloqueios        (não possui produto_id; exibe produto_codigo, produto_nome, lote, saldo_final snapshot)
SELECT
  't_vasilhames'::text AS tabela_origem,
  ep.id::text AS estoque_id,
  ep.origem::text AS ep_origem,
  v.id::text AS registro_historico_id,
  v.produto_id::text AS produto_id_referenciado,
  COALESCE(cp.codigo::text, ep.produto_codigo::text, '')::text AS produto_codigo,
  COALESCE(cp.produto::text, v.produto_nome::text, ep.produto_nome::text, '')::text AS produto_nome,
  COALESCE(ep.lote::text, '')::text AS lote,
  v.peso_liquido::numeric AS quantidade_mov_ou_snapshot,
  format('placa=%s | volume=%s', COALESCE(v.placa::text, ''), COALESCE(v.volume::text, 'NULL'))::text AS detalhe_historico
FROM public.estoque_produtos ep
JOIN public.t_vasilhames v
  ON ep.vasilhame_id IS NOT NULL
  AND v.id::text = ep.vasilhame_id::text
LEFT JOIN public.cadastro_produtos cp
  ON v.produto_id IS NOT NULL
  AND cp.id::text = v.produto_id::text
WHERE ep.produto_id IS NULL
UNION ALL
SELECT
  't_transbordo_validacoes'::text,
  ep.id::text,
  ep.origem::text,
  tv.id::text,
  tv.produto_id::text,
  COALESCE(cp.codigo::text, ep.produto_codigo::text, '')::text,
  COALESCE(cp.produto::text, ep.produto_nome::text, '')::text,
  COALESCE(ep.lote::text, '')::text,
  NULL::numeric,
  format('status=%s | entrada_id=%s', COALESCE(tv.status::text, ''), COALESCE(tv.entrada_id::text, 'NULL'))::text
FROM public.estoque_produtos ep
JOIN public.t_transbordo_validacoes tv
  ON ep.legacy_entrada_id IS NOT NULL
  AND tv.entrada_id::text = ep.legacy_entrada_id::text
LEFT JOIN public.cadastro_produtos cp
  ON tv.produto_id IS NOT NULL
  AND cp.id::text = tv.produto_id::text
WHERE ep.produto_id IS NULL
UNION ALL
SELECT
  't_material_reservas'::text,
  ep.id::text,
  ep.origem::text,
  r.id::text,
  r.produto_id::text,
  COALESCE(cp.codigo::text, r.produto_codigo::text, ep.produto_codigo::text, '')::text,
  COALESCE(cp.produto::text, r.produto_nome::text, ep.produto_nome::text, '')::text,
  COALESCE(r.lote::text, ep.lote::text, '')::text,
  r.quantidade::numeric,
  format('status=%s | chave=%s', COALESCE(r.status::text, ''), COALESCE(r.chave::text, ''))::text
FROM public.estoque_produtos ep
JOIN public.t_material_reservas r
  ON ep.lote IS NOT NULL AND btrim(ep.lote) <> ''
  AND r.lote IS NOT NULL AND btrim(r.lote) <> ''
  AND lower(btrim(r.lote)) = lower(btrim(ep.lote))
  AND ep.produto_codigo IS NOT NULL AND btrim(ep.produto_codigo) <> ''
  AND r.produto_codigo IS NOT NULL AND btrim(r.produto_codigo) <> ''
  AND lower(btrim(r.produto_codigo)) = lower(btrim(ep.produto_codigo))
  AND (
    (ep.cliente_id IS NOT NULL AND r.cliente_id IS NOT NULL AND r.cliente_id::text = ep.cliente_id::text)
    OR (
      ep.cliente_id IS NULL AND r.cliente_id IS NULL
      AND NULLIF(btrim(COALESCE(ep.cliente_nome, '')), '') IS NOT NULL
      AND NULLIF(btrim(COALESCE(r.cliente_nome, '')), '') IS NOT NULL
      AND lower(btrim(r.cliente_nome)) = lower(btrim(ep.cliente_nome))
    )
  )
LEFT JOIN public.cadastro_produtos cp
  ON r.produto_id IS NOT NULL
  AND cp.id::text = r.produto_id::text
WHERE ep.produto_id IS NULL
UNION ALL
SELECT
  'ind_retornos_perdas'::text,
  ep.id::text,
  ep.origem::text,
  rp.id::text,
  NULL::text,
  COALESCE(rp.mp_code::text, ep.produto_codigo::text, '')::text,
  COALESCE(rp.mp_name::text, ep.produto_nome::text, '')::text,
  COALESCE(rp.lot::text, ep.lote::text, '')::text,
  rp.quantity::numeric,
  format(
    'sem coluna produto_id | destination=%s | entry_id=%s | unit=%s | data=%s',
    COALESCE(rp.destination::text, ''),
    COALESCE(rp.entry_id::text, ''),
    COALESCE(rp.unit::text, ''),
    COALESCE(rp.movement_date::text, 'NULL')
  )::text
FROM public.estoque_produtos ep
JOIN public.ind_retornos_perdas rp
  ON rp.stock_produto_id::text = ep.id::text
  OR (
    ep.legacy_mp_id_text IS NOT NULL
    AND btrim(ep.legacy_mp_id_text) <> ''
    AND rp.stock_id IS NOT NULL
    AND btrim(rp.stock_id::text) = btrim(ep.legacy_mp_id_text)
  )
WHERE ep.produto_id IS NULL
UNION ALL
SELECT
  't_estoque_ajustes_manuais'::text,
  ep.id::text,
  ep.origem::text,
  a.id::text,
  NULL::text,
  COALESCE(a.produto_codigo::text, ep.produto_codigo::text, '')::text,
  COALESCE(a.produto_nome::text, ep.produto_nome::text, '')::text,
  COALESCE(a.lote::text, ep.lote::text, '')::text,
  a.quantidade_signed::numeric,
  format(
    'sem coluna produto_id | tipo=%s | local=%s | un=%s | data=%s',
    COALESCE(a.tipo_ajuste::text, ''),
    COALESCE(a.tipo_local::text, ''),
    COALESCE(a.unidade_medida::text, ''),
    COALESCE(a.created_at::text, 'NULL')
  )::text
FROM public.estoque_produtos ep
JOIN public.t_estoque_ajustes_manuais a
  ON a.estoque_produtos_id::text = ep.id::text
  OR (ep.legacy_estoque_id IS NOT NULL AND a.estoque_id::text = ep.legacy_estoque_id::text)
WHERE ep.produto_id IS NULL
UNION ALL
SELECT
  't_estoque_bloqueios'::text,
  ep.id::text,
  ep.origem::text,
  bl.id::text,
  NULL::text,
  COALESCE(bl.produto_codigo::text, ep.produto_codigo::text, '')::text,
  COALESCE(bl.produto_nome::text, ep.produto_nome::text, '')::text,
  COALESCE(bl.lote::text, ep.lote::text, '')::text,
  bl.saldo_final::numeric,
  format(
    'sem coluna produto_id (bloqueio binario; qtd=snapshot saldo_final) | evento=%s | modulo=%s | data=%s',
    COALESCE(bl.tipo_evento::text, ''),
    COALESCE(bl.modulo_origem::text, ''),
    COALESCE(bl.created_at::text, 'NULL')
  )::text
FROM public.estoque_produtos ep
JOIN public.t_estoque_bloqueios bl
  ON bl.estoque_produtos_id::text = ep.id::text
WHERE ep.produto_id IS NULL
ORDER BY estoque_id, tabela_origem, registro_historico_id;
