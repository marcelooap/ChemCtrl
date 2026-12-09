-- ============================================================================
-- ChemCtrl — AUDITORIA CONSOLIDADA DE INTEGRIDADE, ÓRFÃOS E DUPLICIDADES (SOMENTE LEITURA)
-- ============================================================================
-- Finalidade:
--   Executar em UMA ÚNICA consulta SELECT todos os 33 blocos de auditoria do
--   arquivo database/audit/00_auditoria_orfaos.sql ([2.01] a [2.33]),
--   retornando um resultado tabular único com os dados completos de cada linha
--   em JSONB — pronto para exportação em CSV no SQL Editor do Supabase.
--
-- Garantias de segurança, tipagem e resiliência:
--   - Exclusivamente SELECT e consultas de catálogo (sem DDL, DML, DCL ou DO).
--   - NÃO altera estrutura, dados, permissões ou sequences.
--   - Todas as comparações entre identificadores/chaves estrangeiras utilizam
--     conversão explícita e segura para ::text (nunca text::uuid), evitando
--     falhas entre colunas uuid/text/bigint e dados textuais não-UUID.
--   - Todos os UNION ALL possuem tipos explicitamente padronizados por coluna.
--   - Valida no catálogo (pg_class / pg_namespace / pg_attribute) todas as
--     tabelas e colunas exigidas antes de executar cada bloco via
--     pg_catalog.query_to_xml + xmltable. Se algum objeto/coluna não existir,
--     apenas o bloco (ou tabela de contagem em [2.29]–[2.33]) afetado retorna
--     status = 'INDISPONIVEL_OBJETO_AUSENTE', sem interromper o relatório.
--   - Limitação arquitetural do PostgreSQL puro (sem DDL/PLpgSQL):
--     Em uma consulta SELECT pura não existe captura de exceção por linha
--     (EXCEPTION WHEN OTHERS exige bloco DO ou CREATE FUNCTION, proibidos aqui).
--     Portanto, a resiliência isola ausências de tabelas/colunas via catálogo e
--     elimina erros previsíveis de tipagem; caso ocorra um erro imprevisto de
--     execução em algum bloco específico, execute-o isoladamente via
--     database/audit/00_auditoria_orfaos.sql.
--   - Classificação da coluna status:
--       OK_SEM_OCORRENCIAS          = 0 ocorrências (nenhum órfão/inconsistência)
--       OCORRENCIA                  = registro encontrado em [2.01]–[2.27]
--       REGISTRO                    = dado de referência/contagem em [2.28]–[2.33]
--       INDISPONIVEL_OBJETO_AUSENTE = tabela ou coluna ausente neste banco
--
-- Como executar no SQL Editor do Supabase:
--   1. Cole todo o conteúdo deste arquivo em uma nova aba do SQL Editor.
--   2. Clique em "Run" (ou Ctrl+Enter) — NÃO é necessário selecionar blocos.
--   3. No painel de resultados, clique em "Export" -> "Download CSV" (ou JSON).
-- ============================================================================

WITH
consultas_auditoria (ordem, secao, titulo, tipo_secao, req_tabelas, req_colunas, sql_query) AS (
  VALUES
    (
      1,
      '[2.01]',
      'Duplicidade de nomes e nomes ausentes/vazios em t_clientes',
      'DIAGNOSTICO',
      ARRAY['public.t_clientes']::text[],
      ARRAY[
        'public.t_clientes.id',
        'public.t_clientes.nome',
        'public.t_clientes.created_at'
      ]::text[],
      $q201$
      SELECT
        't_clientes.nome_duplicado'::text AS check_name,
        lower(btrim(nome))::text AS cliente_norm,
        COUNT(*)::bigint AS qtd,
        array_agg(id::text ORDER BY created_at NULLS LAST, id::text) AS ids,
        array_agg(nome::text ORDER BY created_at NULLS LAST, id::text) AS nomes
      FROM public.t_clientes
      WHERE nome IS NOT NULL
        AND btrim(nome) <> ''
      GROUP BY lower(btrim(nome))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        CASE
          WHEN nome IS NULL THEN 't_clientes.nome_nulo'
          ELSE 't_clientes.nome_vazio_ou_espacos'
        END::text AS check_name,
        COALESCE(nome, 'NULL')::text AS cliente_norm,
        1::bigint AS qtd,
        ARRAY[id::text] AS ids,
        ARRAY[COALESCE(nome, 'NULL')::text] AS nomes
      FROM public.t_clientes
      WHERE nome IS NULL
         OR btrim(nome) = ''
      ORDER BY check_name, qtd DESC, cliente_norm
      $q201$
    ),
    (
      2,
      '[2.02]',
      'Duplicidade de produtos (codigo+produto) e campos ausentes/vazios em cadastro_produtos',
      'DIAGNOSTICO',
      ARRAY['public.cadastro_produtos']::text[],
      ARRAY[
        'public.cadastro_produtos.id',
        'public.cadastro_produtos.codigo',
        'public.cadastro_produtos.produto',
        'public.cadastro_produtos.created_at'
      ]::text[],
      $q202$
      SELECT
        'duplicidade_codigo_produto'::text AS check_name,
        lower(btrim(codigo))::text AS codigo_norm,
        lower(btrim(produto))::text AS produto_norm,
        COUNT(*)::bigint AS qtd,
        array_agg(id::text ORDER BY created_at NULLS LAST, id::text) AS ids
      FROM public.cadastro_produtos
      WHERE codigo IS NOT NULL AND btrim(codigo) <> ''
        AND produto IS NOT NULL AND btrim(produto) <> ''
      GROUP BY lower(btrim(codigo)), lower(btrim(produto))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        CASE
          WHEN produto IS NULL THEN 'cadastro_produtos.produto_nulo'
          ELSE 'cadastro_produtos.produto_vazio_ou_espacos'
        END::text,
        COALESCE(codigo, 'NULL')::text,
        COALESCE(produto, 'NULL')::text,
        1::bigint,
        ARRAY[id::text]
      FROM public.cadastro_produtos
      WHERE produto IS NULL OR btrim(produto) = ''
      UNION ALL
      SELECT
        CASE
          WHEN codigo IS NULL THEN 'cadastro_produtos.codigo_nulo_INFO'
          ELSE 'cadastro_produtos.codigo_vazio_ou_espacos_INFO'
        END::text,
        COALESCE(codigo, 'NULL')::text,
        COALESCE(produto, 'NULL')::text,
        1::bigint,
        ARRAY[id::text]
      FROM public.cadastro_produtos
      WHERE (codigo IS NULL OR btrim(codigo) = '')
        AND produto IS NOT NULL AND btrim(produto) <> ''
      ORDER BY check_name, qtd DESC, codigo_norm, produto_norm
      $q202$
    ),
    (
      3,
      '[2.03]',
      'Duplicidade de codigo em cadastro_produtos (mesmo código com nomes diferentes)',
      'DIAGNOSTICO',
      ARRAY['public.cadastro_produtos']::text[],
      ARRAY[
        'public.cadastro_produtos.id',
        'public.cadastro_produtos.codigo',
        'public.cadastro_produtos.produto',
        'public.cadastro_produtos.created_at'
      ]::text[],
      $q203$
      SELECT
        'codigo_multiplos_nomes'::text AS check_name,
        lower(btrim(codigo))::text AS codigo_norm,
        COUNT(*)::bigint AS qtd,
        array_agg(DISTINCT produto::text) AS nomes_distintos,
        array_agg(id::text ORDER BY created_at NULLS LAST, id::text) AS ids
      FROM public.cadastro_produtos
      WHERE codigo IS NOT NULL AND btrim(codigo) <> ''
        AND produto IS NOT NULL AND btrim(produto) <> ''
      GROUP BY lower(btrim(codigo))
      HAVING COUNT(DISTINCT lower(btrim(produto))) > 1
      ORDER BY qtd DESC, codigo_norm
      $q203$
    ),
    (
      4,
      '[2.04]',
      'Órfãos e divergências em cadastro_produtos.cliente_id → t_clientes(id)',
      'DIAGNOSTICO',
      ARRAY['public.cadastro_produtos', 'public.t_clientes']::text[],
      ARRAY[
        'public.cadastro_produtos.id',
        'public.cadastro_produtos.codigo',
        'public.cadastro_produtos.produto',
        'public.cadastro_produtos.cliente_id',
        'public.cadastro_produtos.cliente_nome',
        'public.t_clientes.id',
        'public.t_clientes.nome'
      ]::text[],
      $q204$
      SELECT
        CASE
          WHEN p.cliente_id IS NOT NULL AND c.id IS NULL THEN 'cliente_id_orfao'
          WHEN p.cliente_id IS NULL AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> '' THEN 'sem_cliente_id_com_nome'
          WHEN p.cliente_id IS NOT NULL AND c.id IS NOT NULL
               AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> ''
               AND lower(btrim(p.cliente_nome)) <> lower(btrim(c.nome)) THEN 'cliente_nome_divergente'
        END::text AS tipo_inconsistencia,
        p.id::text AS produto_id,
        p.codigo::text,
        p.produto::text,
        p.cliente_id::text,
        p.cliente_nome::text,
        c.nome::text AS cliente_cadastro
      FROM public.cadastro_produtos p
      LEFT JOIN public.t_clientes c ON c.id::text = p.cliente_id::text
      WHERE (p.cliente_id IS NOT NULL AND c.id IS NULL)
         OR (p.cliente_id IS NULL AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> '')
         OR (p.cliente_id IS NOT NULL AND c.id IS NOT NULL
             AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> ''
             AND lower(btrim(p.cliente_nome)) <> lower(btrim(c.nome)))
      ORDER BY tipo_inconsistencia, p.codigo
      $q204$
    ),
    (
      5,
      '[2.05]',
      'Órfãos em estoque_produtos (produto_id, cliente_id, vasilhame_id)',
      'DIAGNOSTICO',
      ARRAY[
        'public.estoque_produtos',
        'public.cadastro_produtos',
        'public.t_clientes',
        'public.t_vasilhames'
      ]::text[],
      ARRAY[
        'public.estoque_produtos.id',
        'public.estoque_produtos.produto_id',
        'public.estoque_produtos.produto_nome',
        'public.estoque_produtos.cliente_id',
        'public.estoque_produtos.cliente_nome',
        'public.estoque_produtos.vasilhame_id',
        'public.estoque_produtos.lote',
        'public.cadastro_produtos.id',
        'public.t_clientes.id',
        'public.t_vasilhames.id'
      ]::text[],
      $q205$
      SELECT 'estoque_produtos.produto_id'::text AS check_name, ep.id::text AS registro_id, ep.produto_id::text AS orphan_fk, COALESCE(ep.produto_nome, '')::text AS detalhe
      FROM public.estoque_produtos ep
      LEFT JOIN public.cadastro_produtos p ON p.id::text = ep.produto_id::text
      WHERE ep.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT 'estoque_produtos.cliente_id'::text, ep.id::text, ep.cliente_id::text, COALESCE(ep.cliente_nome, '')::text
      FROM public.estoque_produtos ep
      LEFT JOIN public.t_clientes c ON c.id::text = ep.cliente_id::text
      WHERE ep.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 'estoque_produtos.vasilhame_id'::text, ep.id::text, ep.vasilhame_id::text, COALESCE(ep.lote, '')::text
      FROM public.estoque_produtos ep
      LEFT JOIN public.t_vasilhames v ON v.id::text = ep.vasilhame_id::text
      WHERE ep.vasilhame_id IS NOT NULL AND v.id IS NULL
      ORDER BY check_name, registro_id
      $q205$
    ),
    (
      6,
      '[2.06]',
      'Inconsistências reais de saldo e identificação em estoque_produtos (pós-067/068/071)',
      'DIAGNOSTICO',
      ARRAY[
        'public.estoque_produtos',
        'public.t_estoque_ajustes_manuais'
      ]::text[],
      ARRAY[
        'public.estoque_produtos.id',
        'public.estoque_produtos.id_entrada',
        'public.estoque_produtos.origem',
        'public.estoque_produtos.produto_id',
        'public.estoque_produtos.produto_codigo',
        'public.estoque_produtos.produto_nome',
        'public.estoque_produtos.cliente_id',
        'public.estoque_produtos.lote',
        'public.estoque_produtos.saldo_inicial',
        'public.estoque_produtos.saldo_final',
        'public.estoque_produtos.expedido',
        'public.estoque_produtos.unidade_medida',
        'public.estoque_produtos.bloqueado',
        'public.estoque_produtos.legacy_estoque_id',
        'public.t_estoque_ajustes_manuais.tipo_local',
        'public.t_estoque_ajustes_manuais.tipo_ajuste',
        'public.t_estoque_ajustes_manuais.quantidade',
        'public.t_estoque_ajustes_manuais.quantidade_signed',
        'public.t_estoque_ajustes_manuais.estoque_produtos_id',
        'public.t_estoque_ajustes_manuais.estoque_id'
      ]::text[],
      $q206$
      WITH ajustes_embalado AS (
        SELECT
          ep.id AS estoque_produtos_id,
          COALESCE(SUM(a.quantidade) FILTER (WHERE a.tipo_ajuste = 'aumentar'), 0)::numeric AS ajustes_embalado_aumentos,
          COALESCE(SUM(a.quantidade_signed), 0)::numeric AS ajustes_embalado_liquido
        FROM public.estoque_produtos ep
        LEFT JOIN public.t_estoque_ajustes_manuais a
          ON a.tipo_local = 'embalado'
          AND (
            a.estoque_produtos_id::text = ep.id::text
            OR (ep.legacy_estoque_id IS NOT NULL AND a.estoque_id::text = ep.legacy_estoque_id::text)
          )
        GROUP BY ep.id
      )
      SELECT
        ep.id::text AS id,
        ep.id_entrada::text,
        ep.origem::text,
        ep.produto_codigo::text,
        ep.produto_nome::text,
        ep.lote::text,
        ep.saldo_inicial,
        ep.saldo_final,
        ep.expedido,
        round(GREATEST(0, ep.saldo_final - ep.saldo_inicial)::numeric, 3) AS excesso_sobre_inicial,
        ae.ajustes_embalado_aumentos,
        ae.ajustes_embalado_liquido,
        ep.unidade_medida::text,
        ep.bloqueado,
        CASE
          WHEN ep.id_entrada IS NULL OR btrim(ep.id_entrada) = '' THEN 'sem_id_entrada'
          WHEN ep.saldo_inicial < 0 THEN 'saldo_inicial_negativo'
          WHEN ep.saldo_final < 0 THEN 'saldo_final_negativo'
          WHEN ep.saldo_final > ep.saldo_inicial
               AND round((ep.saldo_final - ep.saldo_inicial)::numeric, 3) > GREATEST(0, ae.ajustes_embalado_aumentos) + 0.001
            THEN 'saldo_final_excede_inicial_nao_justificado_por_ajustes'
          WHEN ep.saldo_final > ep.saldo_inicial
               AND round((ep.saldo_final - ep.saldo_inicial)::numeric, 3) > GREATEST(0, ae.ajustes_embalado_liquido) + 0.001
            THEN 'saldo_final_excede_inicial_verificar_ajustes_liquidos'
          WHEN ep.produto_id IS NULL THEN 'sem_produto_id'
          WHEN ep.cliente_id IS NULL THEN 'sem_cliente_id'
        END::text AS tipo_inconsistencia
      FROM public.estoque_produtos ep
      JOIN ajustes_embalado ae ON ae.estoque_produtos_id = ep.id
      WHERE ep.id_entrada IS NULL OR btrim(ep.id_entrada) = ''
         OR ep.saldo_inicial < 0
         OR ep.saldo_final < 0
         OR (
           ep.saldo_final > ep.saldo_inicial
           AND round((ep.saldo_final - ep.saldo_inicial)::numeric, 3) > GREATEST(0, ae.ajustes_embalado_liquido) + 0.001
         )
         OR ep.produto_id IS NULL
         OR ep.cliente_id IS NULL
      ORDER BY tipo_inconsistencia, ep.id
      $q206$
    ),
    -- [2.07] O que verifica e limitações (migration 076):
    --   - Verifica: (a) órfãos em t_estoque_bloqueios; (b) eventos com tipo_evento
    --     inválido (fora de BLOQUEIO/DESBLOQUEIO); (c) sequência histórica inválida
    --     (início em DESBLOQUEIO ou eventos repetidos consecutivos); (d) divergência
    --     entre o saldo líquido de eventos (0 ou 1) e estoque_produtos.bloqueado.
    --   - Limitação explícita do schema atual: o banco legado implementa bloqueio
    --     BINÁRIO por lote inteiro (estoque_produtos.bloqueado boolean); a coluna
    --     t_estoque_bloqueios.saldo_final é apenas snapshot no instante do evento.
    --     NÃO existe controle de bloqueio parcial por quantidade (kg/L) no schema atual.
    (
      7,
      '[2.07]',
      'Integridade de bloqueio de lotes (076) — histórico binário completo (sem qtd parcial)',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_estoque_bloqueios',
        'public.estoque_produtos'
      ]::text[],
      ARRAY[
        'public.t_estoque_bloqueios.id',
        'public.t_estoque_bloqueios.estoque_produtos_id',
        'public.t_estoque_bloqueios.tipo_evento',
        'public.t_estoque_bloqueios.created_at',
        'public.estoque_produtos.id',
        'public.estoque_produtos.lote',
        'public.estoque_produtos.bloqueado'
      ]::text[],
      $q207$
      WITH historico_ordenado AS (
        SELECT
          b.id,
          b.estoque_produtos_id,
          b.tipo_evento,
          b.created_at,
          LAG(b.tipo_evento) OVER (
            PARTITION BY b.estoque_produtos_id::text
            ORDER BY b.created_at ASC, b.id::text ASC
          ) AS evento_anterior
        FROM public.t_estoque_bloqueios b
        WHERE b.tipo_evento IN ('BLOQUEIO', 'DESBLOQUEIO')
      ),
      saldo_eventos AS (
        SELECT
          b.estoque_produtos_id::text AS ep_id_txt,
          COUNT(*)::bigint AS total_eventos,
          COUNT(*) FILTER (WHERE b.tipo_evento IS NULL OR b.tipo_evento NOT IN ('BLOQUEIO', 'DESBLOQUEIO'))::bigint AS eventos_invalidos,
          SUM(
            CASE
              WHEN b.tipo_evento = 'BLOQUEIO' THEN 1
              WHEN b.tipo_evento = 'DESBLOQUEIO' THEN -1
              ELSE 0
            END
          )::bigint AS saldo_liquido_eventos
        FROM public.t_estoque_bloqueios b
        GROUP BY b.estoque_produtos_id::text
      )
      SELECT
        't_estoque_bloqueios.estoque_produtos_id_orfao'::text AS check_name,
        b.id::text AS registro_id,
        b.estoque_produtos_id::text AS ref_id,
        COALESCE(b.tipo_evento, 'NULL')::text AS detalhe
      FROM public.t_estoque_bloqueios b
      LEFT JOIN public.estoque_produtos ep ON ep.id::text = b.estoque_produtos_id::text
      WHERE ep.id IS NULL
      UNION ALL
      SELECT
        't_estoque_bloqueios.tipo_evento_invalido'::text,
        b.id::text,
        b.estoque_produtos_id::text,
        format('tipo_evento=%s em %s', COALESCE(b.tipo_evento, 'NULL'), b.created_at)::text
      FROM public.t_estoque_bloqueios b
      WHERE b.tipo_evento IS NULL
         OR b.tipo_evento NOT IN ('BLOQUEIO', 'DESBLOQUEIO')
      UNION ALL
      SELECT
        't_estoque_bloqueios.sequencia_historica_invalida'::text,
        ho.id::text,
        ho.estoque_produtos_id::text,
        format('evento_anterior=%s -> atual=%s em %s', COALESCE(ho.evento_anterior, 'INICIO'), ho.tipo_evento, ho.created_at)::text
      FROM historico_ordenado ho
      WHERE (ho.evento_anterior IS NULL AND ho.tipo_evento = 'DESBLOQUEIO')
         OR (ho.evento_anterior = ho.tipo_evento)
      UNION ALL
      SELECT
        'estoque_produtos.bloqueado_divergente_do_historico_acumulado'::text,
        ep.id::text,
        COALESCE(ep.lote, '')::text,
        format(
          'ep.bloqueado=%s | saldo_liquido_eventos=%s | total_eventos=%s | eventos_invalidos=%s (schema 076: bloqueio binario, sem qtd parcial)',
          ep.bloqueado,
          COALESCE(se.saldo_liquido_eventos, 0),
          COALESCE(se.total_eventos, 0),
          COALESCE(se.eventos_invalidos, 0)
        )::text
      FROM public.estoque_produtos ep
      LEFT JOIN saldo_eventos se ON se.ep_id_txt = ep.id::text
      WHERE COALESCE(se.eventos_invalidos, 0) > 0
         OR (COALESCE(se.saldo_liquido_eventos, 0) NOT IN (0, 1))
         OR (ep.bloqueado = true AND COALESCE(se.saldo_liquido_eventos, 0) <> 1)
         OR (ep.bloqueado = false AND COALESCE(se.saldo_liquido_eventos, 0) <> 0)
      ORDER BY check_name, registro_id
      $q207$
    ),
    (
      8,
      '[2.08]',
      'Órfãos em t_estoque_ajustes_manuais (067)',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_estoque_ajustes_manuais',
        'public.estoque_produtos',
        'public.t_vasilhames',
        'public.cadastro_tanka'
      ]::text[],
      ARRAY[
        'public.t_estoque_ajustes_manuais.id',
        'public.t_estoque_ajustes_manuais.estoque_produtos_id',
        'public.t_estoque_ajustes_manuais.estoque_id',
        'public.t_estoque_ajustes_manuais.tipo_local',
        'public.t_estoque_ajustes_manuais.vasilhame_id',
        'public.t_estoque_ajustes_manuais.vasilhame_placa',
        'public.t_estoque_ajustes_manuais.tanka_id',
        'public.t_estoque_ajustes_manuais.tanka_codigo',
        'public.estoque_produtos.id',
        'public.estoque_produtos.legacy_estoque_id',
        'public.t_vasilhames.id',
        'public.cadastro_tanka.id'
      ]::text[],
      $q208$
      SELECT 'ajustes.estoque_produtos_id'::text AS check_name, a.id::text AS registro_id, a.estoque_produtos_id::text AS orphan_fk, COALESCE(a.tipo_local, '')::text AS detalhe
      FROM public.t_estoque_ajustes_manuais a
      LEFT JOIN public.estoque_produtos ep ON ep.id::text = a.estoque_produtos_id::text
      WHERE a.estoque_produtos_id IS NOT NULL AND ep.id IS NULL
      UNION ALL
      SELECT 'ajustes.estoque_id_vs_legacy'::text, a.id::text, a.estoque_id::text, COALESCE(a.tipo_local, '')::text
      FROM public.t_estoque_ajustes_manuais a
      LEFT JOIN public.estoque_produtos ep ON ep.legacy_estoque_id::text = a.estoque_id::text
      WHERE a.estoque_id IS NOT NULL AND ep.id IS NULL
      UNION ALL
      SELECT 'ajustes.vasilhame_id'::text, a.id::text, a.vasilhame_id::text, COALESCE(a.vasilhame_placa, '')::text
      FROM public.t_estoque_ajustes_manuais a
      LEFT JOIN public.t_vasilhames v ON v.id::text = a.vasilhame_id::text
      WHERE a.vasilhame_id IS NOT NULL AND v.id IS NULL
      UNION ALL
      SELECT 'ajustes.tanka_id'::text, a.id::text, a.tanka_id::text, COALESCE(a.tanka_codigo, '')::text
      FROM public.t_estoque_ajustes_manuais a
      LEFT JOIN public.cadastro_tanka t ON t.id::text = a.tanka_id::text
      WHERE a.tanka_id IS NOT NULL AND t.id IS NULL
      ORDER BY check_name, registro_id
      $q208$
    ),
    -- [2.09] Regras de unicidade confirmadas nas migrations 049 e 050 (transbordo):
    --   - uq_cadastro_tanka_nome_norm: nome normalizado (trim/upper/sem acento) UNIQUE GLOBAL (decisão 1B da 049).
    --   - uq_cadastro_tanka_itku_norm: codigo_itku normalizado UNIQUE GLOBAL quando preenchido (049).
    --   - Migration 050 apenas migra trigger de promoção de produto_id, sem alterar unicidade.
    (
      9,
      '[2.09]',
      'Órfãos, campos ausentes e duplicidades globais em cadastro_tanka (049/050) + descontaminações',
      'DIAGNOSTICO',
      ARRAY[
        'public.cadastro_tanka',
        'public.t_clientes',
        'public.cadastro_produtos',
        'public.t_descontaminacoes'
      ]::text[],
      ARRAY[
        'public.cadastro_tanka.id',
        'public.cadastro_tanka.cliente_id',
        'public.cadastro_tanka.produto_id',
        'public.cadastro_tanka.nome',
        'public.cadastro_tanka.codigo_itku',
        'public.cadastro_tanka.created_at',
        'public.t_clientes.id',
        'public.cadastro_produtos.id',
        'public.t_descontaminacoes.id',
        'public.t_descontaminacoes.tanka',
        'public.t_descontaminacoes.codigo_itku'
      ]::text[],
      $q209$
      SELECT 'cadastro_tanka.cliente_id'::text AS check_name, t.id::text AS registro_id, t.cliente_id::text AS orphan_fk, COALESCE(t.nome, '')::text AS detalhe
      FROM public.cadastro_tanka t
      LEFT JOIN public.t_clientes c ON c.id::text = t.cliente_id::text
      WHERE t.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 'cadastro_tanka.produto_id'::text, t.id::text, t.produto_id::text, COALESCE(t.nome, '')::text
      FROM public.cadastro_tanka t
      LEFT JOIN public.cadastro_produtos p ON p.id::text = t.produto_id::text
      WHERE t.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT
        CASE
          WHEN t.nome IS NULL THEN 'cadastro_tanka.nome_nulo'
          ELSE 'cadastro_tanka.nome_vazio_ou_espacos'
        END::text,
        t.id::text,
        NULL::text,
        COALESCE(t.codigo_itku, '')::text
      FROM public.cadastro_tanka t
      WHERE t.nome IS NULL OR btrim(t.nome) = ''
      UNION ALL
      SELECT
        'cadastro_tanka.nome_duplicado'::text,
        upper(btrim(translate(
          t.nome,
          'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
          'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
        )))::text,
        COUNT(*)::text,
        string_agg(t.id::text, ', ' ORDER BY t.created_at NULLS LAST, t.id::text)::text
      FROM public.cadastro_tanka t
      WHERE t.nome IS NOT NULL AND btrim(t.nome) <> ''
      GROUP BY upper(btrim(translate(
        t.nome,
        'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
        'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
      )))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        'cadastro_tanka.codigo_itku_duplicado'::text,
        upper(btrim(translate(
          t.codigo_itku,
          'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
          'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
        )))::text,
        COUNT(*)::text,
        string_agg(t.id::text, ', ' ORDER BY t.created_at NULLS LAST, t.id::text)::text
      FROM public.cadastro_tanka t
      WHERE t.codigo_itku IS NOT NULL AND btrim(t.codigo_itku) <> ''
      GROUP BY upper(btrim(translate(
        t.codigo_itku,
        'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
        'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
      )))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        CASE
          WHEN d.tanka IS NULL THEN 't_descontaminacoes.tanka_nulo'
          ELSE 't_descontaminacoes.tanka_vazio_ou_espacos'
        END::text,
        d.id::text,
        NULL::text,
        COALESCE(d.codigo_itku, '')::text
      FROM public.t_descontaminacoes d
      WHERE d.tanka IS NULL OR btrim(d.tanka) = ''
      UNION ALL
      SELECT 't_descontaminacoes.tanka_sem_cadastro'::text, d.id::text, d.tanka::text, COALESCE(d.codigo_itku, '')::text
      FROM public.t_descontaminacoes d
      LEFT JOIN public.cadastro_tanka t
        ON t.nome IS NOT NULL
        AND lower(btrim(t.nome)) = lower(btrim(d.tanka))
      WHERE d.tanka IS NOT NULL
        AND btrim(d.tanka) <> ''
        AND t.id IS NULL
      ORDER BY check_name, registro_id
      $q209$
    ),
    (
      10,
      '[2.10]',
      'Órfãos e valores negativos em t_vasilhames',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_vasilhames',
        'public.t_transbordos',
        'public.cadastro_produtos',
        'public.t_clientes'
      ]::text[],
      ARRAY[
        'public.t_vasilhames.id',
        'public.t_vasilhames.transbordo_id',
        'public.t_vasilhames.placa',
        'public.t_vasilhames.produto_id',
        'public.t_vasilhames.produto_nome',
        'public.t_vasilhames.cliente_id',
        'public.t_vasilhames.cliente_nome',
        'public.t_vasilhames.volume',
        'public.t_vasilhames.peso_liquido',
        'public.t_vasilhames.peso_bruto',
        'public.t_transbordos.id',
        'public.cadastro_produtos.id',
        'public.t_clientes.id'
      ]::text[],
      $q210$
      SELECT 't_vasilhames.transbordo_id'::text AS check_name, v.id::text AS registro_id, v.transbordo_id::text AS orphan_fk, COALESCE(v.placa, '')::text AS detalhe
      FROM public.t_vasilhames v
      LEFT JOIN public.t_transbordos tr ON tr.id::text = v.transbordo_id::text
      WHERE v.transbordo_id IS NOT NULL AND tr.id IS NULL
      UNION ALL
      SELECT 't_vasilhames.produto_id'::text, v.id::text, v.produto_id::text, COALESCE(v.produto_nome, '')::text
      FROM public.t_vasilhames v
      LEFT JOIN public.cadastro_produtos p ON p.id::text = v.produto_id::text
      WHERE v.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT 't_vasilhames.cliente_id'::text, v.id::text, v.cliente_id::text, COALESCE(v.cliente_nome, '')::text
      FROM public.t_vasilhames v
      LEFT JOIN public.t_clientes c ON c.id::text = v.cliente_id::text
      WHERE v.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_vasilhames.volume_ou_peso_negativo'::text, v.id::text, COALESCE(v.volume::text, 'NULL')::text, format('peso_liq=%s', COALESCE(v.peso_liquido::text, 'NULL'))::text
      FROM public.t_vasilhames v
      WHERE COALESCE(v.volume, 0) < 0 OR COALESCE(v.peso_liquido, 0) < 0 OR COALESCE(v.peso_bruto, 0) < 0
      ORDER BY check_name, registro_id
      $q210$
    ),
    (
      11,
      '[2.11]',
      'Órfãos em ind_lista_vasilhames e ind_composicao_vasilhame',
      'DIAGNOSTICO',
      ARRAY[
        'public.ind_lista_vasilhames',
        'public.ind_lista_producoes',
        'public.ind_composicao_vasilhame'
      ]::text[],
      ARRAY[
        'public.ind_lista_vasilhames.id',
        'public.ind_lista_vasilhames.production_id',
        'public.ind_lista_vasilhames.container_number',
        'public.ind_lista_producoes.id',
        'public.ind_composicao_vasilhame.id',
        'public.ind_composicao_vasilhame.container_id',
        'public.ind_composicao_vasilhame.production_id',
        'public.ind_composicao_vasilhame.op_number'
      ]::text[],
      $q211$
      SELECT 'ind_lista_vasilhames.production_id_orfao'::text AS check_name, v.id::text AS registro_id, v.production_id::text AS orphan_fk, COALESCE(v.container_number, '')::text AS detalhe
      FROM public.ind_lista_vasilhames v
      LEFT JOIN public.ind_lista_producoes p ON p.id::text = btrim(v.production_id::text)
      WHERE v.production_id IS NOT NULL AND btrim(v.production_id::text) <> '' AND p.id IS NULL
      UNION ALL
      SELECT 'ind_composicao_vasilhame.container_id_nulo'::text, c.id::text, NULL::text, COALESCE(c.op_number, '')::text
      FROM public.ind_composicao_vasilhame c
      WHERE c.container_id IS NULL OR btrim(c.container_id::text) = ''
      UNION ALL
      SELECT 'ind_composicao_vasilhame.container_id_orfao'::text, c.id::text, c.container_id::text, COALESCE(c.op_number, '')::text
      FROM public.ind_composicao_vasilhame c
      LEFT JOIN public.ind_lista_vasilhames v ON v.id::text = btrim(c.container_id::text)
      WHERE c.container_id IS NOT NULL AND btrim(c.container_id::text) <> '' AND v.id IS NULL
      UNION ALL
      SELECT 'ind_composicao_vasilhame.production_id_orfao'::text, c.id::text, c.production_id::text, COALESCE(c.op_number, '')::text
      FROM public.ind_composicao_vasilhame c
      LEFT JOIN public.ind_lista_producoes p ON p.id::text = btrim(c.production_id::text)
      WHERE c.production_id IS NOT NULL AND btrim(c.production_id::text) <> '' AND p.id IS NULL
      ORDER BY check_name, registro_id
      $q211$
    ),
    (
      12,
      '[2.12]',
      'Órfãos e duplicidades em t_transbordos',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_transbordos',
        'public.t_clientes',
        'public.cadastro_produtos'
      ]::text[],
      ARRAY[
        'public.t_transbordos.id',
        'public.t_transbordos.cliente_id',
        'public.t_transbordos.produto_id',
        'public.t_transbordos.codigo_transbordo',
        'public.t_clientes.id',
        'public.cadastro_produtos.id'
      ]::text[],
      $q212$
      SELECT 't_transbordos.cliente_id'::text AS check_name, tr.id::text AS registro_id, tr.cliente_id::text AS orphan_fk, COALESCE(tr.codigo_transbordo, '')::text AS detalhe
      FROM public.t_transbordos tr
      LEFT JOIN public.t_clientes c ON c.id::text = tr.cliente_id::text
      WHERE tr.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_transbordos.produto_id'::text, tr.id::text, tr.produto_id::text, COALESCE(tr.codigo_transbordo, '')::text
      FROM public.t_transbordos tr
      LEFT JOIN public.cadastro_produtos p ON p.id::text = tr.produto_id::text
      WHERE tr.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT 't_transbordos.codigo_duplicado'::text, tr.codigo_transbordo::text, COUNT(*)::text, ''::text
      FROM public.t_transbordos tr
      WHERE tr.codigo_transbordo IS NOT NULL AND btrim(tr.codigo_transbordo) <> ''
      GROUP BY tr.codigo_transbordo
      HAVING COUNT(*) > 1
      ORDER BY check_name, registro_id
      $q212$
    ),
    (
      13,
      '[2.13]',
      'Órfãos em t_transbordo_validacoes e t_validacao_leituras (polimórfico)',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_transbordo_validacoes',
        'public.t_clientes',
        'public.cadastro_produtos',
        'public.t_transbordos',
        'public.estoque_produtos',
        'public.t_validacao_leituras',
        'public.ind_validacoes',
        'public.ind_lista_usuarios'
      ]::text[],
      ARRAY[
        'public.t_transbordo_validacoes.id',
        'public.t_transbordo_validacoes.cliente_id',
        'public.t_transbordo_validacoes.produto_id',
        'public.t_transbordo_validacoes.transbordo_id',
        'public.t_transbordo_validacoes.entrada_id',
        'public.t_transbordo_validacoes.status',
        'public.t_clientes.id',
        'public.cadastro_produtos.id',
        'public.t_transbordos.id',
        'public.estoque_produtos.legacy_entrada_id',
        'public.t_validacao_leituras.id',
        'public.t_validacao_leituras.validacao_id',
        'public.t_validacao_leituras.modulo',
        'public.t_validacao_leituras.usuario_id',
        'public.ind_validacoes.id',
        'public.ind_lista_usuarios.id'
      ]::text[],
      $q213$
      SELECT 't_transbordo_validacoes.cliente_id'::text AS check_name, tv.id::text AS registro_id, tv.cliente_id::text AS orphan_fk, COALESCE(tv.status, '')::text AS detalhe
      FROM public.t_transbordo_validacoes tv
      LEFT JOIN public.t_clientes c ON c.id::text = tv.cliente_id::text
      WHERE tv.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_transbordo_validacoes.produto_id'::text, tv.id::text, tv.produto_id::text, COALESCE(tv.status, '')::text
      FROM public.t_transbordo_validacoes tv
      LEFT JOIN public.cadastro_produtos p ON p.id::text = tv.produto_id::text
      WHERE tv.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT 't_transbordo_validacoes.transbordo_id'::text, tv.id::text, tv.transbordo_id::text, COALESCE(tv.status, '')::text
      FROM public.t_transbordo_validacoes tv
      LEFT JOIN public.t_transbordos tr ON tr.id::text = tv.transbordo_id::text
      WHERE tv.transbordo_id IS NOT NULL AND tr.id IS NULL
      UNION ALL
      SELECT 't_transbordo_validacoes.entrada_id_vs_ep'::text, tv.id::text, tv.entrada_id::text, COALESCE(tv.status, '')::text
      FROM public.t_transbordo_validacoes tv
      WHERE tv.entrada_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.estoque_produtos ep WHERE ep.legacy_entrada_id::text = tv.entrada_id::text
        )
      UNION ALL
      SELECT 't_validacao_leituras.modulo_nulo_ou_invalido'::text, vl.id::text, COALESCE(vl.modulo, 'NULL')::text, COALESCE(vl.validacao_id::text, 'NULL')::text
      FROM public.t_validacao_leituras vl
      WHERE vl.modulo IS NULL
         OR btrim(vl.modulo) = ''
         OR vl.modulo NOT IN ('transbordo', 'industrializacao')
      UNION ALL
      SELECT
        CASE
          WHEN vl.validacao_id IS NULL THEN 't_validacao_leituras.validacao_id_nulo'
          ELSE 't_validacao_leituras.validacao_id_vazio_ou_espacos'
        END::text,
        vl.id::text,
        NULL::text,
        COALESCE(vl.modulo, 'NULL')::text
      FROM public.t_validacao_leituras vl
      WHERE vl.validacao_id IS NULL
         OR btrim(vl.validacao_id::text) = ''
      UNION ALL
      SELECT 't_validacao_leituras.validacao_id_orfao'::text, vl.id::text, vl.validacao_id::text, vl.modulo::text
      FROM public.t_validacao_leituras vl
      WHERE vl.validacao_id IS NOT NULL
        AND btrim(vl.validacao_id::text) <> ''
        AND (
          (vl.modulo = 'transbordo' AND NOT EXISTS (
            SELECT 1 FROM public.t_transbordo_validacoes tv WHERE tv.id::text = btrim(vl.validacao_id::text)
          ))
          OR (vl.modulo = 'industrializacao' AND NOT EXISTS (
            SELECT 1 FROM public.ind_validacoes iv WHERE iv.id::text = btrim(vl.validacao_id::text)
          ))
        )
      UNION ALL
      SELECT
        CASE
          WHEN vl.usuario_id IS NULL THEN 't_validacao_leituras.usuario_id_nulo'
          ELSE 't_validacao_leituras.usuario_id_vazio_ou_espacos'
        END::text,
        vl.id::text,
        NULL::text,
        COALESCE(vl.modulo, 'NULL')::text
      FROM public.t_validacao_leituras vl
      WHERE vl.usuario_id IS NULL
         OR btrim(vl.usuario_id::text) = ''
      UNION ALL
      SELECT 't_validacao_leituras.usuario_id_orfao'::text, vl.id::text, vl.usuario_id::text, COALESCE(vl.modulo, '')::text
      FROM public.t_validacao_leituras vl
      LEFT JOIN public.ind_lista_usuarios u ON u.id::text = btrim(vl.usuario_id::text)
      WHERE vl.usuario_id IS NOT NULL
        AND btrim(vl.usuario_id::text) <> ''
        AND u.id IS NULL
      ORDER BY check_name, registro_id
      $q213$
    ),
    (
      14,
      '[2.14]',
      'Órfãos, duplicidades e destinos não cadastrados em t_saidas',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_saidas',
        'public.t_clientes',
        'public.t_saida_destinos'
      ]::text[],
      ARRAY[
        'public.t_saidas.id',
        'public.t_saidas.cliente_id',
        'public.t_saidas.destino',
        'public.t_saidas.codigo',
        'public.t_clientes.id',
        'public.t_saida_destinos.id',
        'public.t_saida_destinos.nome'
      ]::text[],
      $q214$
      SELECT 't_saidas.cliente_id'::text AS check_name, s.id::text AS registro_id, s.cliente_id::text AS orphan_fk, COALESCE(s.codigo, '')::text AS detalhe
      FROM public.t_saidas s
      LEFT JOIN public.t_clientes c ON c.id::text = s.cliente_id::text
      WHERE s.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_saidas.destino_nao_cadastrado'::text, s.id::text, s.destino::text, COALESCE(s.codigo, '')::text
      FROM public.t_saidas s
      LEFT JOIN public.t_saida_destinos d ON lower(btrim(d.nome)) = lower(btrim(s.destino))
      WHERE s.destino IS NOT NULL AND btrim(s.destino) <> '' AND d.id IS NULL
      UNION ALL
      SELECT 't_saidas.codigo_duplicado'::text, s.codigo::text, COUNT(*)::text, ''::text
      FROM public.t_saidas s
      WHERE s.codigo IS NOT NULL AND btrim(s.codigo) <> ''
      GROUP BY s.codigo
      HAVING COUNT(*) > 1
      ORDER BY check_name, registro_id
      $q214$
    ),
    (
      15,
      '[2.15]',
      'Órfãos e conflitos em t_agendamentos_carregamento, t_saida_leituras e histórico de tanque',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_agendamentos_carregamento',
        'public.t_saidas',
        'public.t_clientes',
        'public.t_saida_leituras',
        'public.ind_lista_usuarios',
        'public.t_saida_validacao_historico_tanque'
      ]::text[],
      ARRAY[
        'public.t_agendamentos_carregamento.id',
        'public.t_agendamentos_carregamento.saida_id',
        'public.t_agendamentos_carregamento.cliente_id',
        'public.t_agendamentos_carregamento.status',
        'public.t_saidas.id',
        'public.t_clientes.id',
        'public.t_saida_leituras.id',
        'public.t_saida_leituras.saida_id',
        'public.t_saida_leituras.modulo',
        'public.t_saida_leituras.usuario_id',
        'public.ind_lista_usuarios.id',
        'public.t_saida_validacao_historico_tanque.tank_key',
        'public.t_saida_validacao_historico_tanque.source_saida_id',
        'public.t_saida_validacao_historico_tanque.source_saida_codigo'
      ]::text[],
      $q215$
      SELECT 'agendamentos.saida_id'::text AS check_name, a.id::text AS registro_id, a.saida_id::text AS orphan_fk, COALESCE(a.status, '')::text AS detalhe
      FROM public.t_agendamentos_carregamento a
      LEFT JOIN public.t_saidas s ON s.id::text = a.saida_id::text
      WHERE a.saida_id IS NOT NULL AND s.id IS NULL
      UNION ALL
      SELECT 'agendamentos.cliente_id'::text, a.id::text, a.cliente_id::text, COALESCE(a.status, '')::text
      FROM public.t_agendamentos_carregamento a
      LEFT JOIN public.t_clientes c ON c.id::text = a.cliente_id::text
      WHERE a.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_saida_leituras.saida_id_nulo'::text, sl.id::text, NULL::text, COALESCE(sl.modulo, '')::text
      FROM public.t_saida_leituras sl
      WHERE sl.saida_id IS NULL
      UNION ALL
      SELECT 't_saida_leituras.saida_id_orfao'::text, sl.id::text, sl.saida_id::text, COALESCE(sl.modulo, '')::text
      FROM public.t_saida_leituras sl
      LEFT JOIN public.t_saidas s ON s.id::text = sl.saida_id::text
      WHERE sl.saida_id IS NOT NULL AND s.id IS NULL
      UNION ALL
      SELECT
        CASE
          WHEN sl.usuario_id IS NULL THEN 't_saida_leituras.usuario_id_nulo'
          ELSE 't_saida_leituras.usuario_id_vazio_ou_espacos'
        END::text,
        sl.id::text,
        NULL::text,
        COALESCE(sl.modulo, '')::text
      FROM public.t_saida_leituras sl
      WHERE sl.usuario_id IS NULL OR btrim(sl.usuario_id::text) = ''
      UNION ALL
      SELECT 't_saida_leituras.usuario_id_orfao'::text, sl.id::text, sl.usuario_id::text, COALESCE(sl.modulo, '')::text
      FROM public.t_saida_leituras sl
      LEFT JOIN public.ind_lista_usuarios u ON u.id::text = btrim(sl.usuario_id::text)
      WHERE sl.usuario_id IS NOT NULL
        AND btrim(sl.usuario_id::text) <> ''
        AND u.id IS NULL
      UNION ALL
      SELECT 't_saida_validacao_hist.source_saida_id'::text, h.tank_key::text, h.source_saida_id::text, COALESCE(h.source_saida_codigo, '')::text
      FROM public.t_saida_validacao_historico_tanque h
      LEFT JOIN public.t_saidas s ON s.id::text = h.source_saida_id::text
      WHERE h.source_saida_id IS NOT NULL AND s.id IS NULL
      ORDER BY check_name, registro_id
      $q215$
    ),
    (
      16,
      '[2.16]',
      'Órfãos em t_material_reservas',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_material_reservas',
        'public.t_clientes',
        'public.cadastro_produtos',
        'public.ind_lista_usuarios'
      ]::text[],
      ARRAY[
        'public.t_material_reservas.id',
        'public.t_material_reservas.cliente_id',
        'public.t_material_reservas.produto_id',
        'public.t_material_reservas.usuario_id',
        'public.t_material_reservas.status',
        'public.t_clientes.id',
        'public.cadastro_produtos.id',
        'public.ind_lista_usuarios.id'
      ]::text[],
      $q216$
      SELECT 't_material_reservas.cliente_id'::text AS check_name, r.id::text AS registro_id, r.cliente_id::text AS orphan_fk, COALESCE(r.status, '')::text AS detalhe
      FROM public.t_material_reservas r
      LEFT JOIN public.t_clientes c ON c.id::text = r.cliente_id::text
      WHERE r.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_material_reservas.produto_id'::text, r.id::text, r.produto_id::text, COALESCE(r.status, '')::text
      FROM public.t_material_reservas r
      LEFT JOIN public.cadastro_produtos p ON p.id::text = r.produto_id::text
      WHERE r.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT 't_material_reservas.usuario_id'::text, r.id::text, r.usuario_id::text, COALESCE(r.status, '')::text
      FROM public.t_material_reservas r
      LEFT JOIN public.ind_lista_usuarios u ON u.id::text = btrim(r.usuario_id::text)
      WHERE r.usuario_id IS NOT NULL AND btrim(r.usuario_id::text) <> '' AND u.id IS NULL
      ORDER BY check_name, registro_id
      $q216$
    ),
    -- [2.17] Reservas ativas × lotes bloqueados:
    --   - Regra rigorosa de correspondência de cliente:
    --     1. Ambos com cliente_id => somente quando os dois IDs forem iguais (sem fallback por nome).
    --     2. Ambos sem cliente_id => fallback por cliente_nome somente quando ambos preenchidos e iguais.
    --     3. Apenas um lado com cliente_id => NÃO é correspondência confirmada.
    --     4. Sem identificação suficiente do cliente (e sem divergência explícita de nomes) =>
    --        reportado separadamente como 'reserva_ativa_lote_bloqueado_sem_cliente_confirmavel'.
    --     5. Preserva correspondência de produto (produto_id ou fallback produto_codigo), lote não vazio
    --        e verificação de quantidade <= 0 em reservas ativas.
    --   - Limitação documentada: t_material_reservas não possui FK direta para estoque_produtos.id.
    (
      17,
      '[2.17]',
      'Inconsistências de reservas ativas (quantidade <= 0 ou lote bloqueado por produto+lote+cliente)',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_material_reservas',
        'public.estoque_produtos'
      ]::text[],
      ARRAY[
        'public.t_material_reservas.id',
        'public.t_material_reservas.chave',
        'public.t_material_reservas.cliente_id',
        'public.t_material_reservas.cliente_nome',
        'public.t_material_reservas.produto_id',
        'public.t_material_reservas.produto_codigo',
        'public.t_material_reservas.lote',
        'public.t_material_reservas.quantidade',
        'public.t_material_reservas.unidade_medida',
        'public.t_material_reservas.status',
        'public.estoque_produtos.id',
        'public.estoque_produtos.cliente_id',
        'public.estoque_produtos.cliente_nome',
        'public.estoque_produtos.bloqueado',
        'public.estoque_produtos.bloqueio_motivo',
        'public.estoque_produtos.lote',
        'public.estoque_produtos.produto_id',
        'public.estoque_produtos.produto_codigo'
      ]::text[],
      $q217$
      SELECT
        CASE
          WHEN (
            r.cliente_id IS NOT NULL
            AND ep.cliente_id IS NOT NULL
            AND ep.cliente_id::text = r.cliente_id::text
          ) OR (
            r.cliente_id IS NULL
            AND ep.cliente_id IS NULL
            AND NULLIF(btrim(COALESCE(r.cliente_nome, '')), '') IS NOT NULL
            AND NULLIF(btrim(COALESCE(ep.cliente_nome, '')), '') IS NOT NULL
            AND lower(btrim(ep.cliente_nome)) = lower(btrim(r.cliente_nome))
          )
            THEN 'reserva_ativa_lote_bloqueado'
          ELSE 'reserva_ativa_lote_bloqueado_sem_cliente_confirmavel'
        END::text AS check_name,
        r.id::text AS reserva_id,
        r.chave::text,
        COALESCE(r.produto_codigo, '')::text AS produto_codigo,
        COALESCE(r.lote, '')::text AS lote,
        r.quantidade::numeric AS quantidade,
        COALESCE(r.unidade_medida, '')::text AS unidade_medida,
        ep.id::text AS estoque_produtos_id,
        format(
          'motivo=%s | r_cliente=%s | ep_cliente=%s',
          COALESCE(ep.bloqueio_motivo, ''),
          COALESCE(r.cliente_nome, r.cliente_id::text, 'NULL'),
          COALESCE(ep.cliente_nome, ep.cliente_id::text, 'NULL')
        )::text AS detalhe
      FROM public.t_material_reservas r
      JOIN public.estoque_produtos ep
        ON ep.bloqueado = true
        AND r.lote IS NOT NULL AND btrim(r.lote) <> ''
        AND ep.lote IS NOT NULL AND btrim(ep.lote) <> ''
        AND lower(btrim(ep.lote)) = lower(btrim(r.lote))
        AND (
          (r.produto_id IS NOT NULL AND ep.produto_id IS NOT NULL AND ep.produto_id::text = r.produto_id::text)
          OR (
            (r.produto_id IS NULL OR ep.produto_id IS NULL)
            AND NULLIF(btrim(COALESCE(r.produto_codigo, '')), '') IS NOT NULL
            AND lower(btrim(COALESCE(ep.produto_codigo, ''))) = lower(btrim(r.produto_codigo))
          )
        )
        AND (
          -- 1. Ambos com cliente_id => somente iguais
          (r.cliente_id IS NOT NULL AND ep.cliente_id IS NOT NULL AND ep.cliente_id::text = r.cliente_id::text)
          -- 2. Ambos sem cliente_id => fallback por nome quando ambos preenchidos e iguais
          OR (
            r.cliente_id IS NULL
            AND ep.cliente_id IS NULL
            AND NULLIF(btrim(COALESCE(r.cliente_nome, '')), '') IS NOT NULL
            AND NULLIF(btrim(COALESCE(ep.cliente_nome, '')), '') IS NOT NULL
            AND lower(btrim(ep.cliente_nome)) = lower(btrim(r.cliente_nome))
          )
          -- 3 e 4. Sem cliente confirmável (apenas um lado tem cliente_id, ou ambos sem ID e ao menos um sem nome),
          --        excluindo casos em que ambos os nomes estejam preenchidos e sejam divergentes
          OR (
            NOT (r.cliente_id IS NOT NULL AND ep.cliente_id IS NOT NULL)
            AND NOT (
              NULLIF(btrim(COALESCE(r.cliente_nome, '')), '') IS NOT NULL
              AND NULLIF(btrim(COALESCE(ep.cliente_nome, '')), '') IS NOT NULL
              AND lower(btrim(ep.cliente_nome)) <> lower(btrim(r.cliente_nome))
            )
            AND (
              (r.cliente_id IS NOT NULL) <> (ep.cliente_id IS NOT NULL)
              OR NULLIF(btrim(COALESCE(r.cliente_nome, '')), '') IS NULL
              OR NULLIF(btrim(COALESCE(ep.cliente_nome, '')), '') IS NULL
            )
          )
        )
      WHERE r.status = 'ativa'
        AND r.chave NOT LIKE 'vasilhame||%'
      UNION ALL
      SELECT
        'reserva_ativa_quantidade_invalida'::text,
        r.id::text,
        r.chave::text,
        COALESCE(r.produto_codigo, '')::text,
        COALESCE(r.lote, '')::text,
        r.quantidade::numeric,
        COALESCE(r.unidade_medida, '')::text,
        NULL::text,
        'quantidade <= 0 com status ativa'::text
      FROM public.t_material_reservas r
      WHERE r.status = 'ativa'
        AND COALESCE(r.quantidade, 0) <= 0
      ORDER BY check_name, reserva_id
      $q217$
    ),
    (
      18,
      '[2.18]',
      'Órfãos em t_filtracoes e consistência de t_elementos_filtrantes',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_filtracoes',
        'public.t_vasilhames',
        'public.t_transbordos',
        'public.cadastro_produtos',
        'public.t_clientes',
        'public.t_elementos_filtrantes'
      ]::text[],
      ARRAY[
        'public.t_filtracoes.id',
        'public.t_filtracoes.vasilhame_id',
        'public.t_filtracoes.transbordo_id',
        'public.t_filtracoes.produto_id',
        'public.t_filtracoes.produto_nome',
        'public.t_filtracoes.cliente_id',
        'public.t_filtracoes.cliente_nome',
        'public.t_filtracoes.filtro_id',
        'public.t_filtracoes.filtro_codigo',
        'public.t_filtracoes.codigo',
        'public.t_vasilhames.id',
        'public.t_transbordos.id',
        'public.cadastro_produtos.id',
        'public.t_clientes.id',
        'public.t_elementos_filtrantes.id',
        'public.t_elementos_filtrantes.codigo',
        'public.t_elementos_filtrantes.status'
      ]::text[],
      $q218$
      SELECT 't_filtracoes.vasilhame_id'::text AS check_name, f.id::text AS registro_id, f.vasilhame_id::text AS orphan_fk, COALESCE(f.codigo, '')::text AS detalhe
      FROM public.t_filtracoes f
      LEFT JOIN public.t_vasilhames v ON v.id::text = f.vasilhame_id::text
      WHERE f.vasilhame_id IS NOT NULL AND v.id IS NULL
      UNION ALL
      SELECT 't_filtracoes.transbordo_id'::text, f.id::text, f.transbordo_id::text, COALESCE(f.codigo, '')::text
      FROM public.t_filtracoes f
      LEFT JOIN public.t_transbordos tr ON tr.id::text = f.transbordo_id::text
      WHERE f.transbordo_id IS NOT NULL AND tr.id IS NULL
      UNION ALL
      SELECT 't_filtracoes.produto_id'::text, f.id::text, f.produto_id::text, COALESCE(f.produto_nome, '')::text
      FROM public.t_filtracoes f
      LEFT JOIN public.cadastro_produtos p ON p.id::text = f.produto_id::text
      WHERE f.produto_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT 't_filtracoes.cliente_id'::text, f.id::text, f.cliente_id::text, COALESCE(f.cliente_nome, '')::text
      FROM public.t_filtracoes f
      LEFT JOIN public.t_clientes c ON c.id::text = f.cliente_id::text
      WHERE f.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_filtracoes.filtro_id'::text, f.id::text, f.filtro_id::text, COALESCE(f.filtro_codigo, '')::text
      FROM public.t_filtracoes f
      LEFT JOIN public.t_elementos_filtrantes ef ON ef.id::text = f.filtro_id::text
      WHERE f.filtro_id IS NOT NULL AND ef.id IS NULL
      UNION ALL
      SELECT 't_elementos_filtrantes.multiplos_em_uso'::text, 'TOTAL_EM_USO'::text, COUNT(*)::text, COALESCE(string_agg(codigo::text, ', '), '')::text
      FROM public.t_elementos_filtrantes
      WHERE status = 'Em uso'
      HAVING COUNT(*) > 1
      ORDER BY check_name, registro_id
      $q218$
    ),
    (
      19,
      '[2.19]',
      'Órfãos em ind_lista_producoes (recipe_id, order_id, complement_container_id)',
      'DIAGNOSTICO',
      ARRAY[
        'public.ind_lista_producoes',
        'public.receitas',
        'public.cadastro_pedidos_ind',
        'public.ind_lista_vasilhames'
      ]::text[],
      ARRAY[
        'public.ind_lista_producoes.id',
        'public.ind_lista_producoes.recipe_id',
        'public.ind_lista_producoes.order_id',
        'public.ind_lista_producoes.complement_container_id',
        'public.ind_lista_producoes.op_number',
        'public.ind_lista_producoes.product',
        'public.receitas.id',
        'public.receitas.receita_id',
        'public.cadastro_pedidos_ind.id',
        'public.ind_lista_vasilhames.id'
      ]::text[],
      $q219$
      SELECT
        'ind_lista_producoes.recipe_id_orfao'::text AS check_name,
        p.id::text AS registro_id,
        p.recipe_id::text AS orphan_fk,
        format('op=%s | produto=%s', COALESCE(p.op_number, ''), COALESCE(p.product, ''))::text AS detalhe
      FROM public.ind_lista_producoes p
      WHERE p.recipe_id IS NOT NULL
        AND btrim(p.recipe_id::text) <> ''
        AND NOT EXISTS (
          SELECT 1
          FROM public.receitas r
          WHERE r.id::text = btrim(p.recipe_id::text)
             OR (r.receita_id IS NOT NULL AND btrim(r.receita_id::text) = btrim(p.recipe_id::text))
        )
      UNION ALL
      SELECT
        'ind_lista_producoes.order_id_orfao'::text,
        p.id::text,
        p.order_id::text,
        COALESCE(p.op_number, '')::text
      FROM public.ind_lista_producoes p
      LEFT JOIN public.cadastro_pedidos_ind o ON o.id::text = btrim(p.order_id::text)
      WHERE p.order_id IS NOT NULL AND btrim(p.order_id::text) <> '' AND o.id IS NULL
      UNION ALL
      SELECT
        'ind_lista_producoes.complement_container_id_orfao'::text,
        p.id::text,
        p.complement_container_id::text,
        COALESCE(p.op_number, '')::text
      FROM public.ind_lista_producoes p
      LEFT JOIN public.ind_lista_vasilhames v ON v.id::text = btrim(p.complement_container_id::text)
      WHERE p.complement_container_id IS NOT NULL AND btrim(p.complement_container_id::text) <> '' AND v.id IS NULL
      ORDER BY check_name, registro_id
      $q219$
    ),
    -- [2.20] Duplicidades em ind_lista_producoes:
    --   - op_number possui índice único parcial uq_ind_lista_producoes_op_number (excl. TB%).
    --   - lot NÃO possui constraint UNIQUE no schema atual; a verificação de duplicidade
    --     considera (client + product + lot) para evitar falso positivo entre clientes
    --     distintos, reportando repetições entre clientes/produtos distintos como INFO.
    (
      20,
      '[2.20]',
      'Duplicidades em ind_lista_producoes (op_number não-TB e análise de lotes por cliente+produto)',
      'DIAGNOSTICO',
      ARRAY['public.ind_lista_producoes']::text[],
      ARRAY[
        'public.ind_lista_producoes.id',
        'public.ind_lista_producoes.op_number',
        'public.ind_lista_producoes.client',
        'public.ind_lista_producoes.product',
        'public.ind_lista_producoes.lot',
        'public.ind_lista_producoes.created_date'
      ]::text[],
      $q220$
      SELECT
        'ind_lista_producoes.op_number_duplicado'::text AS check_name,
        op_number::text AS chave,
        COUNT(*)::bigint AS qtd,
        array_agg(id::text ORDER BY created_date NULLS LAST, id::text) AS ids
      FROM public.ind_lista_producoes
      WHERE op_number IS NOT NULL
        AND btrim(op_number) <> ''
        AND op_number NOT LIKE 'TB%'
      GROUP BY op_number
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        'ind_lista_producoes.lot_duplicado_mesmo_cliente_e_produto'::text,
        format(
          '%s | %s | %s',
          lower(btrim(COALESCE(client, ''))),
          lower(btrim(COALESCE(product, ''))),
          lower(btrim(lot))
        )::text,
        COUNT(*)::bigint,
        array_agg(id::text ORDER BY created_date NULLS LAST, id::text)
      FROM public.ind_lista_producoes
      WHERE lot IS NOT NULL
        AND btrim(lot) <> ''
        AND COALESCE(op_number, '') NOT LIKE 'TB%'
      GROUP BY
        lower(btrim(COALESCE(client, ''))),
        lower(btrim(COALESCE(product, ''))),
        lower(btrim(lot))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        'ind_lista_producoes.lot_repetido_entre_clientes_ou_produtos_distintos_INFO'::text,
        lower(btrim(lot))::text,
        COUNT(*)::bigint,
        array_agg(
          format('%s (%s / %s)', id::text, COALESCE(client, 'sem_cliente'), COALESCE(product, 'sem_produto'))
          ORDER BY created_date NULLS LAST, id::text
        )
      FROM public.ind_lista_producoes
      WHERE lot IS NOT NULL
        AND btrim(lot) <> ''
        AND COALESCE(op_number, '') NOT LIKE 'TB%'
      GROUP BY lower(btrim(lot))
      HAVING COUNT(DISTINCT format('%s|%s', lower(btrim(COALESCE(client, ''))), lower(btrim(COALESCE(product, ''))))) > 1
      ORDER BY check_name, qtd DESC, chave
      $q220$
    ),
    (
      21,
      '[2.21]',
      'Integridade de receitas (pós-047: 1 linha por MP; referência por produto_acabado_id)',
      'DIAGNOSTICO',
      ARRAY[
        'public.receitas',
        'public.cadastro_produtos'
      ]::text[],
      ARRAY[
        'public.receitas.id',
        'public.receitas.receita_id',
        'public.receitas.produto_acabado_id',
        'public.receitas.materia_prima_id',
        'public.receitas.revision_number',
        'public.receitas.linha_ordem',
        'public.receitas.code',
        'public.receitas.product_name',
        'public.receitas.client',
        'public.receitas.mp_name',
        'public.cadastro_produtos.id'
      ]::text[],
      $q221$
      SELECT
        'receitas.familias_duplicadas_por_produto_acabado_id'::text AS check_name,
        produto_acabado_id::text AS chave,
        COALESCE(revision_number::text, 'NULL')::text AS ref_extra,
        COUNT(DISTINCT receita_id::text)::bigint AS qtd,
        array_agg(DISTINCT receita_id::text) AS detalhe
      FROM public.receitas
      WHERE produto_acabado_id IS NOT NULL
      GROUP BY produto_acabado_id::text, revision_number
      HAVING COUNT(DISTINCT receita_id::text) > 1
      UNION ALL
      SELECT
        'receitas.familias_duplicadas_sem_produto_acabado_id'::text,
        format('%s|%s|%s', lower(btrim(COALESCE(code, ''))), lower(btrim(COALESCE(product_name, ''))), lower(btrim(COALESCE(client, ''))))::text,
        COALESCE(revision_number::text, 'NULL')::text,
        COUNT(DISTINCT receita_id::text)::bigint,
        array_agg(DISTINCT receita_id::text)
      FROM public.receitas
      WHERE produto_acabado_id IS NULL
      GROUP BY lower(btrim(COALESCE(code, ''))), lower(btrim(COALESCE(product_name, ''))), lower(btrim(COALESCE(client, ''))), revision_number
      HAVING COUNT(DISTINCT receita_id::text) > 1
      UNION ALL
      SELECT
        'receitas.linhas_duplicadas_mesma_ordem'::text,
        COALESCE(receita_id::text, 'NULL')::text,
        format('rev=%s | ordem=%s', COALESCE(revision_number::text, 'NULL'), COALESCE(linha_ordem::text, 'NULL'))::text,
        COUNT(*)::bigint,
        array_agg(id::text)
      FROM public.receitas
      GROUP BY receita_id::text, revision_number, linha_ordem
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        'receitas.sem_produto_acabado_id_INFO'::text,
        COALESCE(receita_id::text, 'NULL')::text,
        COALESCE(revision_number::text, 'NULL')::text,
        COUNT(*)::bigint,
        array_agg(DISTINCT COALESCE(code, '') || ':' || COALESCE(product_name, ''))
      FROM public.receitas
      WHERE produto_acabado_id IS NULL
      GROUP BY receita_id::text, revision_number
      UNION ALL
      SELECT
        'receitas.produto_acabado_id_orfao'::text,
        r.id::text,
        r.produto_acabado_id::text,
        1::bigint,
        ARRAY[COALESCE(r.product_name, '')::text]
      FROM public.receitas r
      LEFT JOIN public.cadastro_produtos p ON p.id::text = r.produto_acabado_id::text
      WHERE r.produto_acabado_id IS NOT NULL AND p.id IS NULL
      UNION ALL
      SELECT
        'receitas.materia_prima_id_orfao'::text,
        r.id::text,
        r.materia_prima_id::text,
        1::bigint,
        ARRAY[COALESCE(r.mp_name, '')::text]
      FROM public.receitas r
      LEFT JOIN public.cadastro_produtos p ON p.id::text = r.materia_prima_id::text
      WHERE r.materia_prima_id IS NOT NULL AND p.id IS NULL
      ORDER BY check_name, chave, ref_extra
      $q221$
    ),
    (
      22,
      '[2.22]',
      'Órfãos em ind_retornos_perdas, ind_programacao_demanda e pedidos',
      'DIAGNOSTICO',
      ARRAY[
        'public.ind_retornos_perdas',
        'public.estoque_produtos',
        'public.ind_programacao_demanda',
        'public.cadastro_pedidos_ind'
      ]::text[],
      ARRAY[
        'public.ind_retornos_perdas.id',
        'public.ind_retornos_perdas.stock_produto_id',
        'public.ind_retornos_perdas.stock_id',
        'public.ind_retornos_perdas.entry_id',
        'public.estoque_produtos.id',
        'public.estoque_produtos.legacy_mp_id_text',
        'public.ind_programacao_demanda.id',
        'public.ind_programacao_demanda.order_id',
        'public.ind_programacao_demanda.product',
        'public.cadastro_pedidos_ind.id',
        'public.cadastro_pedidos_ind.order_number',
        'public.cadastro_pedidos_ind.volume_ordered',
        'public.cadastro_pedidos_ind.volume_produced',
        'public.cadastro_pedidos_ind.volume_pending'
      ]::text[],
      $q222$
      SELECT
        'ind_retornos_perdas.stock_produto_id_orfao'::text AS check_name,
        m.id::text AS registro_id,
        m.stock_produto_id::text AS orphan_fk,
        COALESCE(m.entry_id, '')::text AS detalhe
      FROM public.ind_retornos_perdas m
      LEFT JOIN public.estoque_produtos ep ON ep.id::text = m.stock_produto_id::text
      WHERE m.stock_produto_id IS NOT NULL AND ep.id IS NULL
      UNION ALL
      SELECT
        'ind_retornos_perdas.stock_id_sem_correspondencia_ep'::text,
        m.id::text,
        m.stock_id::text,
        COALESCE(m.entry_id, '')::text
      FROM public.ind_retornos_perdas m
      WHERE m.stock_id IS NOT NULL
        AND btrim(m.stock_id::text) <> ''
        AND m.stock_produto_id IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM public.estoque_produtos ep
          WHERE ep.legacy_mp_id_text IS NOT NULL
            AND btrim(ep.legacy_mp_id_text::text) = btrim(m.stock_id::text)
        )
      UNION ALL
      SELECT
        'ind_programacao_demanda.order_id_orfao'::text,
        pd.id::text,
        pd.order_id::text,
        COALESCE(pd.product, '')::text
      FROM public.ind_programacao_demanda pd
      LEFT JOIN public.cadastro_pedidos_ind o ON o.id::text = btrim(pd.order_id::text)
      WHERE pd.order_id IS NOT NULL AND btrim(pd.order_id::text) <> '' AND o.id IS NULL
      UNION ALL
      SELECT
        'cadastro_pedidos_ind.volume_negativo'::text,
        o.id::text,
        COALESCE(o.order_number, '')::text,
        format('ordered=%s | produced=%s | pending=%s', o.volume_ordered, o.volume_produced, o.volume_pending)::text
      FROM public.cadastro_pedidos_ind o
      WHERE COALESCE(o.volume_ordered, 0) < 0
         OR COALESCE(o.volume_produced, 0) < 0
         OR COALESCE(o.volume_pending, 0) < 0
      ORDER BY check_name, registro_id
      $q222$
    ),
    (
      23,
      '[2.23]',
      'Integridade de ind_misturadores e associações com ind_lista_producoes / t_clientes',
      'DIAGNOSTICO',
      ARRAY[
        'public.ind_lista_producoes',
        'public.ind_misturadores',
        'public.t_clientes'
      ]::text[],
      ARRAY[
        'public.ind_lista_producoes.id',
        'public.ind_lista_producoes.misturador',
        'public.ind_lista_producoes.op_number',
        'public.ind_lista_producoes.client',
        'public.ind_misturadores.id',
        'public.ind_misturadores.nome',
        'public.ind_misturadores.cliente',
        'public.t_clientes.id',
        'public.t_clientes.nome'
      ]::text[],
      $q223$
      SELECT
        'producao.misturador_nao_cadastrado'::text AS check_name,
        p.id::text AS registro_id,
        p.misturador::text AS valor,
        format('op=%s | cliente=%s', COALESCE(p.op_number, ''), COALESCE(p.client, ''))::text AS detalhe
      FROM public.ind_lista_producoes p
      LEFT JOIN public.ind_misturadores m
        ON m.nome IS NOT NULL
        AND lower(btrim(m.nome)) = lower(btrim(p.misturador))
      WHERE p.misturador IS NOT NULL
        AND btrim(p.misturador) <> ''
        AND m.id IS NULL
      UNION ALL
      SELECT
        'producao.misturador_cliente_inconsistente'::text,
        p.id::text,
        p.misturador::text,
        format('op=%s | cliente_op=%s | cliente_misturador=%s', COALESCE(p.op_number, ''), COALESCE(p.client, ''), m.cliente)::text
      FROM public.ind_lista_producoes p
      JOIN public.ind_misturadores m
        ON m.nome IS NOT NULL
        AND lower(btrim(m.nome)) = lower(btrim(p.misturador))
      WHERE p.misturador IS NOT NULL
        AND btrim(p.misturador) <> ''
        AND m.cliente IS NOT NULL
        AND btrim(m.cliente) <> ''
        AND lower(btrim(COALESCE(p.client, ''))) <> lower(btrim(m.cliente))
      UNION ALL
      SELECT
        'ind_misturadores.cliente_sem_t_clientes'::text,
        m.id::text,
        COALESCE(m.nome, '')::text,
        m.cliente::text
      FROM public.ind_misturadores m
      LEFT JOIN public.t_clientes c
        ON c.nome IS NOT NULL
        AND lower(btrim(c.nome)) = lower(btrim(m.cliente))
      WHERE m.cliente IS NOT NULL
        AND btrim(m.cliente) <> ''
        AND c.id IS NULL
      ORDER BY check_name, registro_id
      $q223$
    ),
    (
      24,
      '[2.24]',
      'Órfãos em resultados_cq e checklist_op (separando NULL de órfão real)',
      'DIAGNOSTICO',
      ARRAY[
        'public.resultados_cq',
        'public.ind_lista_producoes',
        'public.checklist_op',
        'public.receitas',
        'public.ind_lista_usuarios'
      ]::text[],
      ARRAY[
        'public.resultados_cq.id',
        'public.resultados_cq.production_id',
        'public.resultados_cq.op_number',
        'public.ind_lista_producoes.id',
        'public.checklist_op.id',
        'public.checklist_op.production_id',
        'public.checklist_op.recipe_id',
        'public.checklist_op.usuario_id',
        'public.checklist_op.usuario_nome',
        'public.checklist_op.op_number',
        'public.receitas.id',
        'public.receitas.receita_id',
        'public.ind_lista_usuarios.id'
      ]::text[],
      $q224$
      SELECT 'resultados_cq.production_id_nulo'::text AS check_name, q.id::text AS registro_id, NULL::text AS orphan_fk, COALESCE(q.op_number, '')::text AS detalhe
      FROM public.resultados_cq q
      WHERE q.production_id IS NULL OR btrim(q.production_id::text) = ''
      UNION ALL
      SELECT 'resultados_cq.production_id_orfao'::text, q.id::text, q.production_id::text, COALESCE(q.op_number, '')::text
      FROM public.resultados_cq q
      LEFT JOIN public.ind_lista_producoes p ON p.id::text = btrim(q.production_id::text)
      WHERE q.production_id IS NOT NULL AND btrim(q.production_id::text) <> '' AND p.id IS NULL
      UNION ALL
      SELECT 'checklist_op.production_id_nulo'::text, c.id::text, NULL::text, COALESCE(c.op_number, '')::text
      FROM public.checklist_op c
      WHERE c.production_id IS NULL OR btrim(c.production_id::text) = ''
      UNION ALL
      SELECT 'checklist_op.production_id_orfao'::text, c.id::text, c.production_id::text, COALESCE(c.op_number, '')::text
      FROM public.checklist_op c
      LEFT JOIN public.ind_lista_producoes p ON p.id::text = btrim(c.production_id::text)
      WHERE c.production_id IS NOT NULL AND btrim(c.production_id::text) <> '' AND p.id IS NULL
      UNION ALL
      SELECT 'checklist_op.recipe_id_orfao'::text, c.id::text, c.recipe_id::text, COALESCE(c.op_number, '')::text
      FROM public.checklist_op c
      WHERE c.recipe_id IS NOT NULL
        AND btrim(c.recipe_id::text) <> ''
        AND NOT EXISTS (
          SELECT 1
          FROM public.receitas r
          WHERE r.id::text = btrim(c.recipe_id::text)
             OR (r.receita_id IS NOT NULL AND btrim(r.receita_id::text) = btrim(c.recipe_id::text))
        )
      UNION ALL
      SELECT 'checklist_op.usuario_id_orfao'::text, c.id::text, c.usuario_id::text, COALESCE(c.usuario_nome, '')::text
      FROM public.checklist_op c
      LEFT JOIN public.ind_lista_usuarios u ON u.id::text = btrim(c.usuario_id::text)
      WHERE c.usuario_id IS NOT NULL AND btrim(c.usuario_id::text) <> '' AND u.id IS NULL
      ORDER BY check_name, registro_id
      $q224$
    ),
    (
      25,
      '[2.25]',
      'Duplicidades em cadastro_analises_metodologia e t_etiqueta_configs + integridade de checklists expedição',
      'DIAGNOSTICO',
      ARRAY[
        'public.cadastro_analises_metodologia',
        'public.t_etiqueta_configs',
        'public.t_clientes',
        'public.t_checklist_expedicao_itens',
        'public.t_checklist_expedicao_config',
        'public.t_checklist_expedicao_validade_destinos',
        'public.t_saida_destinos'
      ]::text[],
      ARRAY[
        'public.cadastro_analises_metodologia.analysis_name',
        'public.t_etiqueta_configs.id',
        'public.t_etiqueta_configs.contexto',
        'public.t_etiqueta_configs.tipo',
        'public.t_etiqueta_configs.cliente_nome',
        'public.t_etiqueta_configs.cliente_id',
        'public.t_clientes.id',
        'public.t_checklist_expedicao_itens.id',
        'public.t_checklist_expedicao_itens.cliente_id',
        'public.t_checklist_expedicao_config.cliente_id',
        'public.t_checklist_expedicao_validade_destinos.id',
        'public.t_checklist_expedicao_validade_destinos.destino',
        'public.t_saida_destinos.id',
        'public.t_saida_destinos.nome'
      ]::text[],
      $q225$
      SELECT 'cadastro_analises_metodologia.duplicado'::text AS check_name, lower(btrim(analysis_name))::text AS chave, COUNT(*)::text AS detalhe
      FROM public.cadastro_analises_metodologia
      WHERE analysis_name IS NOT NULL AND btrim(analysis_name) <> ''
      GROUP BY lower(btrim(analysis_name))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT 't_etiqueta_configs.duplicado_por_cliente_id'::text, format('%s|%s|%s', contexto, tipo, cliente_id::text)::text, COUNT(*)::text
      FROM public.t_etiqueta_configs
      WHERE cliente_id IS NOT NULL
        AND contexto IS NOT NULL AND btrim(contexto) <> ''
        AND tipo IS NOT NULL AND btrim(tipo) <> ''
      GROUP BY contexto, tipo, cliente_id::text
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT 't_etiqueta_configs.duplicado_por_cliente_nome_sem_id'::text, format('%s|%s|%s', contexto, tipo, lower(btrim(cliente_nome)))::text, COUNT(*)::text
      FROM public.t_etiqueta_configs
      WHERE cliente_id IS NULL
        AND contexto IS NOT NULL AND btrim(contexto) <> ''
        AND tipo IS NOT NULL AND btrim(tipo) <> ''
        AND cliente_nome IS NOT NULL AND btrim(cliente_nome) <> ''
      GROUP BY contexto, tipo, lower(btrim(cliente_nome))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT 't_etiqueta_configs.cliente_id_orfao'::text, e.id::text, e.cliente_id::text
      FROM public.t_etiqueta_configs e
      LEFT JOIN public.t_clientes c ON c.id::text = e.cliente_id::text
      WHERE e.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_checklist_expedicao_itens.cliente_id_nulo'::text, i.id::text, 'NULL'::text
      FROM public.t_checklist_expedicao_itens i
      WHERE i.cliente_id IS NULL
      UNION ALL
      SELECT 't_checklist_expedicao_itens.cliente_id_orfao'::text, i.id::text, i.cliente_id::text
      FROM public.t_checklist_expedicao_itens i
      LEFT JOIN public.t_clientes c ON c.id::text = i.cliente_id::text
      WHERE i.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_checklist_expedicao_config.cliente_id_nulo'::text, 'NULL'::text, 'NULL'::text
      FROM public.t_checklist_expedicao_config cfg
      WHERE cfg.cliente_id IS NULL
      UNION ALL
      SELECT 't_checklist_expedicao_config.cliente_id_orfao'::text, cfg.cliente_id::text, cfg.cliente_id::text
      FROM public.t_checklist_expedicao_config cfg
      LEFT JOIN public.t_clientes c ON c.id::text = cfg.cliente_id::text
      WHERE cfg.cliente_id IS NOT NULL AND c.id IS NULL
      UNION ALL
      SELECT 't_checklist_expedicao_validade_destinos.destino_nao_cadastrado'::text, vd.id::text, vd.destino::text
      FROM public.t_checklist_expedicao_validade_destinos vd
      LEFT JOIN public.t_saida_destinos d
        ON d.nome IS NOT NULL
        AND lower(btrim(d.nome)) = lower(btrim(vd.destino))
      WHERE vd.destino IS NOT NULL AND btrim(vd.destino) <> '' AND d.id IS NULL
      ORDER BY check_name, chave
      $q225$
    ),
    (
      26,
      '[2.26]',
      'Integridade de ind_lista_usuarios, sessions, perfis e permissões',
      'DIAGNOSTICO',
      ARRAY[
        'public.ind_lista_usuarios',
        'public.perfis',
        'public.sessions',
        'public.usuario_permissoes',
        'public.permissoes',
        'public.perfil_permissoes',
        'public.perfil_modulos'
      ]::text[],
      ARRAY[
        'public.ind_lista_usuarios.id',
        'public.ind_lista_usuarios.perfil_id',
        'public.ind_lista_usuarios.usuario',
        'public.ind_lista_usuarios.senha_hash',
        'public.ind_lista_usuarios.status',
        'public.perfis.id',
        'public.sessions.session_id',
        'public.sessions.user_id',
        'public.sessions.usuario',
        'public.sessions.expires_at',
        'public.usuario_permissoes.id',
        'public.usuario_permissoes.usuario_id',
        'public.usuario_permissoes.permissao_id',
        'public.permissoes.id',
        'public.perfil_permissoes.perfil_id',
        'public.perfil_permissoes.permission_key',
        'public.perfil_modulos.perfil_id',
        'public.perfil_modulos.modulo'
      ]::text[],
      $q226$
      SELECT
        'usuarios.perfil_id_orfao'::text AS check_name,
        u.id::text AS registro_id,
        u.perfil_id::text AS orphan_fk,
        COALESCE(u.usuario, '')::text AS detalhe
      FROM public.ind_lista_usuarios u
      LEFT JOIN public.perfis p ON p.id::text = btrim(u.perfil_id::text)
      WHERE u.perfil_id IS NOT NULL AND btrim(u.perfil_id::text) <> '' AND p.id IS NULL
      UNION ALL
      SELECT
        'usuarios.sem_perfil_id'::text,
        u.id::text,
        NULL::text,
        COALESCE(u.usuario, '')::text
      FROM public.ind_lista_usuarios u
      WHERE u.perfil_id IS NULL OR btrim(u.perfil_id::text) = ''
      UNION ALL
      SELECT
        'usuarios.sem_senha_hash'::text,
        u.id::text,
        NULL::text,
        COALESCE(u.usuario, '')::text
      FROM public.ind_lista_usuarios u
      WHERE u.senha_hash IS NULL OR btrim(u.senha_hash) = ''
      UNION ALL
      SELECT
        'usuarios.login_duplicado'::text,
        lower(btrim(u.usuario))::text,
        COUNT(*)::text,
        string_agg(u.id::text, ', ' ORDER BY u.id::text)::text
      FROM public.ind_lista_usuarios u
      WHERE u.usuario IS NOT NULL AND btrim(u.usuario) <> ''
      GROUP BY lower(btrim(u.usuario))
      HAVING COUNT(*) > 1
      UNION ALL
      SELECT
        CASE
          WHEN s.user_id IS NULL THEN 'sessions.user_id_nulo'
          ELSE 'sessions.user_id_vazio_ou_espacos'
        END::text,
        s.session_id::text,
        NULL::text,
        COALESCE(s.usuario, '')::text
      FROM public.sessions s
      WHERE s.user_id IS NULL OR btrim(s.user_id::text) = ''
      UNION ALL
      SELECT
        'sessions.user_id_orfao'::text,
        s.session_id::text,
        s.user_id::text,
        COALESCE(s.usuario, '')::text
      FROM public.sessions s
      LEFT JOIN public.ind_lista_usuarios u ON u.id::text = btrim(s.user_id::text)
      WHERE s.user_id IS NOT NULL
        AND btrim(s.user_id::text) <> ''
        AND u.id IS NULL
      UNION ALL
      SELECT
        'sessions.ativa_de_usuario_inativo'::text,
        s.session_id::text,
        s.user_id::text,
        COALESCE(s.usuario, '')::text
      FROM public.sessions s
      JOIN public.ind_lista_usuarios u ON u.id::text = btrim(s.user_id::text)
      WHERE s.expires_at > now()
        AND lower(btrim(COALESCE(u.status, ''))) = 'inativo'
      UNION ALL
      SELECT
        CASE
          WHEN up.usuario_id IS NULL THEN 'usuario_permissoes.usuario_id_nulo'
          ELSE 'usuario_permissoes.usuario_id_vazio_ou_espacos'
        END::text,
        up.id::text,
        NULL::text,
        COALESCE(up.permissao_id::text, '')::text
      FROM public.usuario_permissoes up
      WHERE up.usuario_id IS NULL OR btrim(up.usuario_id::text) = ''
      UNION ALL
      SELECT
        'usuario_permissoes.usuario_id_orfao'::text,
        up.id::text,
        up.usuario_id::text,
        COALESCE(up.permissao_id::text, '')::text
      FROM public.usuario_permissoes up
      LEFT JOIN public.ind_lista_usuarios u ON u.id::text = btrim(up.usuario_id::text)
      WHERE up.usuario_id IS NOT NULL
        AND btrim(up.usuario_id::text) <> ''
        AND u.id IS NULL
      UNION ALL
      SELECT
        CASE
          WHEN up.permissao_id IS NULL THEN 'usuario_permissoes.permissao_id_nulo'
          ELSE 'usuario_permissoes.permissao_id_vazio_ou_espacos'
        END::text,
        up.id::text,
        NULL::text,
        COALESCE(up.usuario_id::text, '')::text
      FROM public.usuario_permissoes up
      WHERE up.permissao_id IS NULL OR btrim(up.permissao_id::text) = ''
      UNION ALL
      SELECT
        'usuario_permissoes.permissao_id_orfao'::text,
        up.id::text,
        up.permissao_id::text,
        COALESCE(up.usuario_id::text, '')::text
      FROM public.usuario_permissoes up
      LEFT JOIN public.permissoes pm ON pm.id::text = btrim(up.permissao_id::text)
      WHERE up.permissao_id IS NOT NULL
        AND btrim(up.permissao_id::text) <> ''
        AND pm.id IS NULL
      UNION ALL
      SELECT
        CASE
          WHEN pp.perfil_id IS NULL THEN 'perfil_permissoes.perfil_id_nulo'
          ELSE 'perfil_permissoes.perfil_id_vazio_ou_espacos'
        END::text,
        COALESCE(pp.permission_key::text, '')::text,
        NULL::text,
        ''::text
      FROM public.perfil_permissoes pp
      WHERE pp.perfil_id IS NULL OR btrim(pp.perfil_id::text) = ''
      UNION ALL
      SELECT
        'perfil_permissoes.perfil_id_orfao'::text,
        pp.perfil_id::text,
        pp.permission_key::text,
        ''::text
      FROM public.perfil_permissoes pp
      LEFT JOIN public.perfis p ON p.id::text = btrim(pp.perfil_id::text)
      WHERE pp.perfil_id IS NOT NULL
        AND btrim(pp.perfil_id::text) <> ''
        AND p.id IS NULL
      UNION ALL
      SELECT
        CASE
          WHEN pm.perfil_id IS NULL THEN 'perfil_modulos.perfil_id_nulo'
          ELSE 'perfil_modulos.perfil_id_vazio_ou_espacos'
        END::text,
        COALESCE(pm.modulo::text, '')::text,
        NULL::text,
        ''::text
      FROM public.perfil_modulos pm
      WHERE pm.perfil_id IS NULL OR btrim(pm.perfil_id::text) = ''
      UNION ALL
      SELECT
        'perfil_modulos.perfil_id_orfao'::text,
        pm.perfil_id::text,
        pm.modulo::text,
        ''::text
      FROM public.perfil_modulos pm
      LEFT JOIN public.perfis p ON p.id::text = btrim(pm.perfil_id::text)
      WHERE pm.perfil_id IS NOT NULL
        AND btrim(pm.perfil_id::text) <> ''
        AND p.id IS NULL
      ORDER BY check_name, registro_id
      $q226$
    ),
    -- [2.27] Regras conforme migration painel/004_t_vasilhames_capacidade_nominal.sql:
    --   - identity_key text NOT NULL possui índice único uq_t_vasilhames_capacidade_nominal_identity.
    --   - vasilhame_id uuid é opcional e NÃO possui constraint UNIQUE no modelo atual.
    (
      27,
      '[2.27]',
      'Integridade de t_vasilhames_capacidade_nominal (órfãos, identity_key ausente e duplicidades)',
      'DIAGNOSTICO',
      ARRAY[
        'public.t_vasilhames_capacidade_nominal',
        'public.t_vasilhames'
      ]::text[],
      ARRAY[
        'public.t_vasilhames_capacidade_nominal.id',
        'public.t_vasilhames_capacidade_nominal.vasilhame_id',
        'public.t_vasilhames_capacidade_nominal.identity_key',
        'public.t_vasilhames.id'
      ]::text[],
      $q227$
      SELECT 't_vasilhames_cap_nominal.vasilhame_id_orfao'::text AS check_name, cn.id::text AS registro_id, cn.vasilhame_id::text AS orphan_fk, COALESCE(cn.identity_key, '')::text AS detalhe
      FROM public.t_vasilhames_capacidade_nominal cn
      LEFT JOIN public.t_vasilhames v ON v.id::text = cn.vasilhame_id::text
      WHERE cn.vasilhame_id IS NOT NULL AND v.id IS NULL
      UNION ALL
      SELECT
        CASE
          WHEN cn.identity_key IS NULL THEN 't_vasilhames_cap_nominal.identity_key_nulo'
          ELSE 't_vasilhames_cap_nominal.identity_key_vazio_ou_espacos'
        END::text,
        cn.id::text,
        NULL::text,
        COALESCE(cn.vasilhame_id::text, '')::text
      FROM public.t_vasilhames_capacidade_nominal cn
      WHERE cn.identity_key IS NULL OR btrim(cn.identity_key) = ''
      UNION ALL
      SELECT 't_vasilhames_cap_nominal.identity_key_duplicado'::text, btrim(cn.identity_key)::text, COUNT(*)::text, string_agg(cn.id::text, ', ' ORDER BY cn.id::text)::text
      FROM public.t_vasilhames_capacidade_nominal cn
      WHERE cn.identity_key IS NOT NULL AND btrim(cn.identity_key) <> ''
      GROUP BY btrim(cn.identity_key)
      HAVING COUNT(*) > 1
      ORDER BY check_name, registro_id
      $q227$
    ),
    -- [2.28] Regras reais de vigência conforme migrations painel 001 e 003:
    --   - t_faturamento_tarifas (001): possui apenas vigencia_inicio (sem vigencia_fim);
    --     para CURRENT_DATE, a tarifa vigente é a maior vigencia_inicio <= CURRENT_DATE.
    --     Empates na mesma vigencia_inicio são sinalizados como SOBREPOSTA_VERIFICAR.
    --   - t_faturamento_tarifas_vasilhames (003): possui capacidade_litros, vigencia_inicio
    --     e vigencia_fim (NULL = aberta até o dia anterior à próxima vigência da mesma capacidade).
    --     Calcula vigencia_fim_efetiva respeitando vigencia_fim explícita quando informada,
    --     encerramento automático na véspera da próxima vigência quando NULL, e aberta quando
    --     não há vigência posterior. Detecta sobreposições reais de períodos e empates de
    --     (capacidade_litros, vigencia_inicio) sem escolher arbitrariamente um vencedor.
    (
      28,
      '[2.28]',
      'Tarifas cadastradas com classificação de vigência efetiva em CURRENT_DATE (subsídio para "01_clientes")',
      'REFERENCIA',
      ARRAY[
        'public.t_faturamento_tarifas',
        'public.t_faturamento_tarifas_vasilhames'
      ]::text[],
      ARRAY[
        'public.t_faturamento_tarifas.vigencia_inicio',
        'public.t_faturamento_tarifas.movimentacao_palete',
        'public.t_faturamento_tarifas.armazenagem_tenda',
        'public.t_faturamento_tarifas.armazenagem_patio',
        'public.t_faturamento_tarifas.observacao',
        'public.t_faturamento_tarifas_vasilhames.id',
        'public.t_faturamento_tarifas_vasilhames.vigencia_inicio',
        'public.t_faturamento_tarifas_vasilhames.vigencia_fim',
        'public.t_faturamento_tarifas_vasilhames.capacidade_litros',
        'public.t_faturamento_tarifas_vasilhames.tarifa_diaria',
        'public.t_faturamento_tarifas_vasilhames.observacao'
      ]::text[],
      $q228$
      WITH tarifas_embalados_calc AS (
        SELECT
          t.vigencia_inicio,
          t.movimentacao_palete,
          t.armazenagem_tenda,
          t.armazenagem_patio,
          t.observacao,
          COUNT(*) OVER (PARTITION BY t.vigencia_inicio) AS qtd_mesma_data,
          MAX(t.vigencia_inicio) FILTER (WHERE t.vigencia_inicio <= CURRENT_DATE) OVER () AS max_inicio_ate_hoje
        FROM public.t_faturamento_tarifas t
      ),
      tarifas_embalados AS (
        SELECT
          te.vigencia_inicio,
          te.movimentacao_palete,
          te.armazenagem_tenda,
          te.armazenagem_patio,
          te.observacao,
          CASE
            WHEN te.qtd_mesma_data > 1 THEN 'SOBREPOSTA_VERIFICAR'
            WHEN te.vigencia_inicio > CURRENT_DATE THEN 'FUTURA'
            WHEN te.vigencia_inicio = te.max_inicio_ate_hoje THEN 'VIGENTE_ATUAL'
            ELSE 'HISTORICA_ENCERRADA'
          END AS status_vigencia
        FROM tarifas_embalados_calc te
      ),
      tarifas_vasilhames_efetivas AS (
        SELECT
          v.id,
          v.capacidade_litros,
          v.vigencia_inicio,
          v.vigencia_fim,
          v.tarifa_diaria,
          v.observacao,
          COUNT(*) OVER (PARTITION BY v.capacidade_litros, v.vigencia_inicio) AS qtd_mesmo_inicio,
          CASE
            WHEN v.vigencia_fim IS NOT NULL THEN v.vigencia_fim
            ELSE (
              SELECT (MIN(v_next.vigencia_inicio) - INTERVAL '1 day')::date
              FROM public.t_faturamento_tarifas_vasilhames v_next
              WHERE v_next.capacidade_litros = v.capacidade_litros
                AND v_next.vigencia_inicio > v.vigencia_inicio
            )
          END AS vigencia_fim_efetiva
        FROM public.t_faturamento_tarifas_vasilhames v
      ),
      tarifas_vasilhames_sobrepostas AS (
        SELECT
          ve.*,
          EXISTS (
            SELECT 1
            FROM tarifas_vasilhames_efetivas ve2
            WHERE ve2.capacidade_litros = ve.capacidade_litros
              AND ve2.id::text <> ve.id::text
              AND ve2.vigencia_inicio <= COALESCE(ve.vigencia_fim_efetiva, DATE '9999-12-31')
              AND ve.vigencia_inicio <= COALESCE(ve2.vigencia_fim_efetiva, DATE '9999-12-31')
          ) AS tem_sobreposicao
        FROM tarifas_vasilhames_efetivas ve
      ),
      tarifas_vasilhames AS (
        SELECT
          vs.capacidade_litros,
          vs.vigencia_inicio,
          vs.vigencia_fim,
          vs.vigencia_fim_efetiva,
          vs.tarifa_diaria,
          vs.observacao,
          CASE
            WHEN vs.qtd_mesmo_inicio > 1 OR vs.tem_sobreposicao THEN 'SOBREPOSTA_VERIFICAR'
            WHEN vs.vigencia_inicio > CURRENT_DATE THEN 'FUTURA'
            WHEN vs.vigencia_fim_efetiva IS NOT NULL AND vs.vigencia_fim_efetiva < CURRENT_DATE THEN 'HISTORICA_ENCERRADA'
            ELSE 'VIGENTE_ATUAL'
          END AS status_vigencia
        FROM tarifas_vasilhames_sobrepostas vs
      )
      SELECT
        't_faturamento_tarifas'::text AS origem,
        te.status_vigencia::text AS status_vigencia,
        CURRENT_DATE AS data_referencia,
        te.vigencia_inicio::date AS vigencia_inicio,
        NULL::date AS vigencia_fim,
        NULL::date AS vigencia_fim_efetiva,
        NULL::numeric AS capacidade_litros,
        te.movimentacao_palete::numeric AS movimentacao_palete,
        te.armazenagem_tenda::numeric AS armazenagem_tenda,
        te.armazenagem_patio::numeric AS armazenagem_patio,
        NULL::numeric AS tarifa_diaria,
        COALESCE(te.observacao, '')::text AS observacao
      FROM tarifas_embalados te
      UNION ALL
      SELECT
        't_faturamento_tarifas_vasilhames'::text,
        tv.status_vigencia::text,
        CURRENT_DATE,
        tv.vigencia_inicio::date,
        tv.vigencia_fim::date,
        tv.vigencia_fim_efetiva::date,
        tv.capacidade_litros::numeric,
        NULL::numeric,
        NULL::numeric,
        NULL::numeric,
        tv.tarifa_diaria::numeric,
        COALESCE(tv.observacao, '')::text
      FROM tarifas_vasilhames tv
      ORDER BY origem, status_vigencia, vigencia_inicio DESC, capacidade_litros
      $q228$
    )
),
-- Contagens de baseline [2.29] a [2.33] avaliadas tabela a tabela para que
-- a ausência de uma tabela isolada não impeça a contagem das demais do domínio.
tabelas_baseline (ordem_base, secao, titulo, tabela) AS (
  VALUES
    -- [2.29] Plataforma / Auth / RBAC / Rate Limit (10 tabelas)
    (2900, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'ind_lista_usuarios'),
    (2901, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'perfil_auditoria'),
    (2902, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'perfil_modulos'),
    (2903, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'perfil_permissoes'),
    (2904, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'perfis'),
    (2905, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'permissoes'),
    (2906, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'rate_limit_attempts'),
    (2907, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'rate_limit_logs'),
    (2908, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'sessions'),
    (2909, '[2.29]', 'Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)', 'usuario_permissoes'),
    -- [2.30] Cadastros Centrais e Estoque Unificado (5 tabelas)
    (3000, '[2.30]', 'Contagens — Cadastros Centrais e Estoque Unificado (5 tabelas)', 'cadastro_produtos'),
    (3001, '[2.30]', 'Contagens — Cadastros Centrais e Estoque Unificado (5 tabelas)', 'cadastro_tanka'),
    (3002, '[2.30]', 'Contagens — Cadastros Centrais e Estoque Unificado (5 tabelas)', 'estoque_produtos'),
    (3003, '[2.30]', 'Contagens — Cadastros Centrais e Estoque Unificado (5 tabelas)', 't_estoque_ajustes_manuais'),
    (3004, '[2.30]', 'Contagens — Cadastros Centrais e Estoque Unificado (5 tabelas)', 't_estoque_bloqueios'),
    -- [2.31] Industrialização (16 tabelas)
    (3100, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'cadastro_analises'),
    (3101, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'cadastro_analises_metodologia'),
    (3102, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'cadastro_equipamentolab'),
    (3103, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'cadastro_pedidos_ind'),
    (3104, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'checklist_op'),
    (3105, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_composicao_vasilhame'),
    (3106, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_lista_producoes'),
    (3107, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_lista_vasilhames'),
    (3108, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_misturadores'),
    (3109, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_programacao_demanda'),
    (3110, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_retornos_perdas'),
    (3111, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_transbordo_ind'),
    (3112, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'ind_validacoes'),
    (3113, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'inventario'),
    (3114, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'receitas'),
    (3115, '[2.31]', 'Contagens — Industrialização (16 tabelas)', 'resultados_cq'),
    -- [2.32] Transbordo, Logística, Checklists e Configurações (20 tabelas)
    (3200, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_agendamentos_carregamento'),
    (3201, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_checklist_expedicao_config'),
    (3202, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_checklist_expedicao_itens'),
    (3203, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_checklist_expedicao_validade_destinos'),
    (3204, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_clientes'),
    (3205, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_descontaminacoes'),
    (3206, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_elementos_filtrantes'),
    (3207, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_etiqueta_configs'),
    (3208, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_filtracoes'),
    (3209, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_justificativas_atraso'),
    (3210, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_material_reservas'),
    (3211, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_operadores'),
    (3212, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_saida_destinos'),
    (3213, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_saida_leituras'),
    (3214, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_saida_validacao_historico_tanque'),
    (3215, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_saidas'),
    (3216, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_transbordo_validacoes'),
    (3217, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_transbordos'),
    (3218, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_validacao_leituras'),
    (3219, '[2.32]', 'Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)', 't_vasilhames'),
    -- [2.33] Faturamento (3 tabelas)
    (3300, '[2.33]', 'Contagens — Faturamento (3 tabelas)', 't_faturamento_tarifas'),
    (3301, '[2.33]', 'Contagens — Faturamento (3 tabelas)', 't_faturamento_tarifas_vasilhames'),
    (3302, '[2.33]', 'Contagens — Faturamento (3 tabelas)', 't_vasilhames_capacidade_nominal')
),
todas_consultas AS (
  SELECT
    ordem * 100 AS ordem_exec,
    secao,
    titulo,
    tipo_secao,
    req_tabelas,
    req_colunas,
    sql_query
  FROM consultas_auditoria
  UNION ALL
  SELECT
    tb.ordem_base AS ordem_exec,
    tb.secao,
    tb.titulo,
    'CONTAGEM' AS tipo_secao,
    ARRAY['public.' || tb.tabela]::text[] AS req_tabelas,
    ARRAY[]::text[] AS req_colunas,
    format('SELECT %L::text AS tabela, COUNT(*)::bigint AS total FROM public.%I', tb.tabela, tb.tabela) AS sql_query
  FROM tabelas_baseline tb
),
validacao AS MATERIALIZED (
  SELECT
    c.ordem_exec,
    c.secao,
    c.titulo,
    c.tipo_secao,
    c.sql_query,
    COALESCE((
      SELECT array_agg(req_t ORDER BY req_t)
      FROM unnest(c.req_tabelas) AS req_t
      WHERE to_regclass(req_t) IS NULL
    ), ARRAY[]::text[]) AS tabelas_ausentes,
    COALESCE((
      SELECT array_agg(req_c ORDER BY req_c)
      FROM unnest(c.req_colunas) AS req_c
      WHERE to_regclass(split_part(req_c, '.', 1) || '.' || split_part(req_c, '.', 2)) IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM pg_attribute a
          JOIN pg_class cl ON cl.oid = a.attrelid
          JOIN pg_namespace ns ON ns.oid = cl.relnamespace
          WHERE ns.nspname = split_part(req_c, '.', 1)
            AND cl.relname = split_part(req_c, '.', 2)
            AND a.attname = split_part(req_c, '.', 3)
            AND a.attnum > 0
            AND NOT a.attisdropped
        )
    ), ARRAY[]::text[]) AS colunas_ausentes
  FROM todas_consultas c
),
executadas AS MATERIALIZED (
  SELECT
    v.ordem_exec,
    v.secao,
    v.titulo,
    v.tipo_secao,
    v.tabelas_ausentes,
    v.colunas_ausentes,
    (cardinality(v.tabelas_ausentes) = 0 AND cardinality(v.colunas_ausentes) = 0) AS objetos_ok,
    CASE
      WHEN cardinality(v.tabelas_ausentes) = 0 AND cardinality(v.colunas_ausentes) = 0 THEN
        pg_catalog.query_to_xml(
          'SELECT row_number() OVER ()::bigint AS _rn, to_jsonb(_r)::text AS _j FROM (' || v.sql_query || ') AS _r',
          false,
          false,
          ''
        )
      ELSE NULL::xml
    END AS xml_resultado
  FROM validacao v
),
linhas_extraidas AS MATERIALIZED (
  SELECT
    e.ordem_exec,
    x.linha_num,
    x.row_json::jsonb AS dados
  FROM executadas e
  CROSS JOIN LATERAL xmltable(
    '/table/row'
    PASSING e.xml_resultado
    COLUMNS
      linha_num bigint PATH '_rn',
      row_json text PATH '_j'
  ) AS x
  WHERE e.objetos_ok
    AND e.xml_resultado IS NOT NULL
),
contagem_por_item AS (
  SELECT
    e.ordem_exec,
    COUNT(l.linha_num)::bigint AS total_linhas
  FROM executadas e
  LEFT JOIN linhas_extraidas l ON l.ordem_exec = e.ordem_exec
  GROUP BY e.ordem_exec
)
SELECT
  e.secao,
  e.titulo,
  CASE
    WHEN NOT e.objetos_ok THEN 'INDISPONIVEL_OBJETO_AUSENTE'
    WHEN c.total_linhas = 0 THEN 'OK_SEM_OCORRENCIAS'
    WHEN e.tipo_secao = 'DIAGNOSTICO' THEN 'OCORRENCIA'
    ELSE 'REGISTRO'
  END AS status,
  COALESCE(l.linha_num, 0)::bigint AS linha_num,
  c.total_linhas,
  CASE
    WHEN NOT e.objetos_ok THEN jsonb_build_object(
      'motivo', 'Tabela(s) ou coluna(s) obrigatoria(s) ausente(s) neste banco',
      'tabelas_ausentes', to_jsonb(e.tabelas_ausentes),
      'colunas_ausentes', to_jsonb(e.colunas_ausentes)
    )
    WHEN c.total_linhas = 0 THEN '{}'::jsonb
    ELSE l.dados
  END AS dados
FROM executadas e
JOIN contagem_por_item c ON c.ordem_exec = e.ordem_exec
LEFT JOIN linhas_extraidas l ON l.ordem_exec = e.ordem_exec
ORDER BY e.ordem_exec, COALESCE(l.linha_num, 0);
