-- =============================================================================
-- 087_01_transbordos_e_01_expedicao_validacao.sql
-- Script SOMENTE LEITURA para auditoria e validação pós-migração de
-- public."01_transbordos" e public."01_expedicao".
-- =============================================================================

-- 1. Contagem comparativa (legado vs novo)
SELECT
  (SELECT COUNT(*) FROM public.t_transbordos) AS legado_t_transbordos,
  (SELECT COUNT(*) FROM public.ind_transbordo_ind) AS legado_ind_transbordo_ind,
  (SELECT COUNT(*) FROM public."01_transbordos" WHERE origem_modulo = 'TRANSBORDO') AS novo_01_tb_transbordo,
  (SELECT COUNT(*) FROM public."01_transbordos" WHERE origem_modulo = 'INDUSTRIALIZACAO') AS novo_01_tb_ind,
  (SELECT COUNT(*) FROM public."01_transbordos") AS novo_01_transbordos_total,
  (SELECT COUNT(*) FROM public."01_expedicao") AS novo_01_expedicao_total;

-- 2. Unicidade de códigos (esperado: 0 linhas)
SELECT '01_transbordos_dup_codigo' AS check_name, codigo_transbordo, COUNT(*) AS qtd
FROM public."01_transbordos"
GROUP BY codigo_transbordo
HAVING COUNT(*) > 1
UNION ALL
SELECT '01_expedicao_dup_codigo' AS check_name, codigo_expedicao, COUNT(*) AS qtd
FROM public."01_expedicao"
GROUP BY codigo_expedicao
HAVING COUNT(*) > 1;

-- 3. Conferência de volumes e massas totais (sem arredondamento nem duplicidade)
SELECT
  't_transbordos' AS fonte,
  COUNT(*) AS qtd,
  SUM(COALESCE(volume_total, 0)) AS soma_volume,
  SUM(COALESCE(massa_total, 0)) AS soma_massa
FROM public.t_transbordos
UNION ALL
SELECT
  '01_transbordos (TRANSBORDO)' AS fonte,
  COUNT(*) AS qtd,
  SUM(COALESCE(volume_total, 0)) AS soma_volume,
  SUM(COALESCE(massa_total, 0)) AS soma_massa
FROM public."01_transbordos"
WHERE origem_modulo = 'TRANSBORDO'
UNION ALL
SELECT
  '01_transbordos (INDUSTRIALIZACAO)' AS fonte,
  COUNT(*) AS qtd,
  SUM(COALESCE(volume_total, 0)) AS soma_volume,
  SUM(COALESCE(massa_total, 0)) AS soma_massa
FROM public."01_transbordos"
WHERE origem_modulo = 'INDUSTRIALIZACAO'
UNION ALL
SELECT
  '01_expedicao' AS fonte,
  COUNT(*) AS qtd,
  SUM(COALESCE(volume_total, 0)) AS soma_volume,
  SUM(COALESCE(massa_total, 0)) AS soma_massa
FROM public."01_expedicao";

-- 4. Verificação de integridade referencial (esperado: 0 órfãos em todas as verificações)
SELECT '01_vasilhames -> 01_transbordos (órfãos)' AS check_name, COUNT(*) AS orfaos
FROM public."01_vasilhames" v
WHERE v.transbordo_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id = v.transbordo_id)
UNION ALL
SELECT '01_estoque_produtos -> 01_transbordos (órfãos)', COUNT(*)
FROM public."01_estoque_produtos" e
WHERE e.transbordo_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id = e.transbordo_id)
UNION ALL
SELECT 't_filtracoes -> 01_transbordos (órfãos)', COUNT(*)
FROM public.t_filtracoes f
WHERE f.transbordo_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id = f.transbordo_id)
UNION ALL
SELECT '01_expedicao -> 01_transbordos (órfãos)', COUNT(*)
FROM public."01_expedicao" ex
WHERE ex.transbordo_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id = ex.transbordo_id)
UNION ALL
SELECT '01_transbordos -> 01_clientes (órfãos)', COUNT(*)
FROM public."01_transbordos" t
WHERE t.cliente_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."01_clientes" c WHERE c.id = t.cliente_id)
UNION ALL
SELECT '01_expedicao -> 01_clientes (órfãos)', COUNT(*)
FROM public."01_expedicao" ex
WHERE ex.cliente_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."01_clientes" c WHERE c.id = ex.cliente_id);

-- 5. Conferência das sequências atômicas globais (próximo T### deve ser T635+)
SELECT
  'seq_01_transbordos_codigo' AS sequencia,
  last_value,
  is_called
FROM public.seq_01_transbordos_codigo
UNION ALL
SELECT
  'seq_01_expedicao_codigo' AS sequencia,
  last_value,
  is_called
FROM public.seq_01_expedicao_codigo;

-- 6. Registros com produto_id NULL (ambiguidade em 01_cadastro_produtos preservada com segurança)
SELECT
  '01_transbordos' AS tabela,
  origem_modulo,
  produto_nome,
  cliente_nome,
  COUNT(*) AS qtd
FROM public."01_transbordos"
WHERE produto_id IS NULL
GROUP BY origem_modulo, produto_nome, cliente_nome
UNION ALL
SELECT
  '01_expedicao' AS tabela,
  origem_modulo,
  produto_nome,
  cliente_nome,
  COUNT(*) AS qtd
FROM public."01_expedicao"
WHERE produto_id IS NULL
GROUP BY origem_modulo, produto_nome, cliente_nome
ORDER BY tabela, produto_nome;

-- 7. Verificação dos códigos TB10 desambiguados
SELECT '01_transbordos' AS tabela, id, codigo_transbordo AS codigo, data, produto_nome, cliente_nome, created_at
FROM public."01_transbordos"
WHERE codigo_transbordo LIKE 'TB10%'
UNION ALL
SELECT '01_expedicao' AS tabela, id, codigo_expedicao AS codigo, data, produto_nome, cliente_nome, created_at
FROM public."01_expedicao"
WHERE codigo_expedicao LIKE 'TB10%'
ORDER BY tabela, created_at;

-- 8. Verificação de publicação Realtime e índices
SELECT tablename, indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('01_transbordos', '01_expedicao')
ORDER BY tablename, indexname;

-- 9. RESUMO CONSOLIDADO (o SQL Editor do Supabase exibe apenas o último resultado;
--    esta consulta reúne todas as verificações em uma única tabela: ok = true em todas)
WITH checks AS (
  SELECT 1 AS ordem, 'Transbordos (módulo Transbordo)' AS verificacao, '561' AS esperado,
         (SELECT count(*) FROM public."01_transbordos" WHERE origem_modulo = 'TRANSBORDO')::text AS obtido
  UNION ALL
  SELECT 2, 'Transbordos (módulo Industrialização)', '35',
         (SELECT count(*) FROM public."01_transbordos" WHERE origem_modulo = 'INDUSTRIALIZACAO')::text
  UNION ALL
  SELECT 3, 'Expedições', '72',
         (SELECT count(*) FROM public."01_expedicao")::text
  UNION ALL
  SELECT 4, 'Total migrado (legado = 668)', (
           (SELECT count(*) FROM public.t_transbordos) + (SELECT count(*) FROM public.ind_transbordo_ind)
         )::text,
         ((SELECT count(*) FROM public."01_transbordos") + (SELECT count(*) FROM public."01_expedicao"))::text
  UNION ALL
  SELECT 5, 'Códigos duplicados em 01_transbordos', '0',
         (SELECT count(*) FROM (SELECT 1 FROM public."01_transbordos" GROUP BY codigo_transbordo HAVING count(*) > 1) d)::text
  UNION ALL
  SELECT 6, 'Códigos duplicados em 01_expedicao', '0',
         (SELECT count(*) FROM (SELECT 1 FROM public."01_expedicao" GROUP BY codigo_expedicao HAVING count(*) > 1) d)::text
  UNION ALL
  SELECT 7, 'Soma de volume Transbordo (legado = novo)',
         round((SELECT sum(COALESCE(NULLIF(replace(volume_total::text, ',', '.'), '')::numeric, 0)) FROM public.t_transbordos), 3)::text,
         round((SELECT sum(volume_total) FROM public."01_transbordos" WHERE origem_modulo = 'TRANSBORDO'), 3)::text
  UNION ALL
  SELECT 8, 'Soma de massa Transbordo (legado = novo)',
         round((SELECT sum(COALESCE(NULLIF(replace(massa_total::text, ',', '.'), '')::numeric, 0)) FROM public.t_transbordos), 3)::text,
         round((SELECT sum(massa_total) FROM public."01_transbordos" WHERE origem_modulo = 'TRANSBORDO'), 3)::text
  UNION ALL
  SELECT 9, 'Órfãos 01_vasilhames -> 01_transbordos', '0',
         (SELECT count(*) FROM public."01_vasilhames" v
           WHERE v.transbordo_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id::text = v.transbordo_id::text))::text
  UNION ALL
  SELECT 10, 'Órfãos t_filtracoes -> 01_transbordos', '0',
         (SELECT count(*) FROM public.t_filtracoes f
           WHERE f.transbordo_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id::text = f.transbordo_id::text))::text
  UNION ALL
  SELECT 11, 'FKs redirecionadas e validadas (087b)', '3',
         (SELECT count(*) FROM pg_constraint
           WHERE contype = 'f' AND convalidated
             AND confrelid = 'public."01_transbordos"'::regclass
             AND conname IN ('fk_01_vasilhames_01_transbordos',
                             'fk_01_estoque_produtos_01_transbordos',
                             'fk_t_filtracoes_01_transbordos'))::text
  UNION ALL
  SELECT 12, 'FKs restantes apontando para t_transbordos', '0',
         (SELECT count(*) FROM pg_constraint
           WHERE contype = 'f' AND confrelid = 'public.t_transbordos'::regclass)::text
  UNION ALL
  SELECT 13, 'Tabelas na publicação Realtime', '2',
         (SELECT count(*) FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
             AND tablename IN ('01_transbordos', '01_expedicao'))::text
  UNION ALL
  SELECT 14, 'Próximo código de transbordo (maior T### + 1)',
         'T' || lpad((
           SELECT COALESCE(MAX((regexp_match(upper(codigo_transbordo), '^T([0-9]+)$'))[1]::integer), 0) + 1
             FROM public."01_transbordos"
            WHERE codigo_transbordo ~* '^T[0-9]+$'
         )::text, 3, '0'),
         'T' || lpad((
           CASE WHEN (SELECT is_called FROM public.seq_01_transbordos_codigo)
                THEN (SELECT last_value FROM public.seq_01_transbordos_codigo) + 1
                ELSE (SELECT last_value FROM public.seq_01_transbordos_codigo)
           END
         )::text, 3, '0')
  UNION ALL
  SELECT 15, 'RPCs atualizadas (087c)', '4',
         (SELECT count(*) FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('aprovar_registro_validacao', 'persist_transbordo_create',
                               'painel_dashboard_transbordo', 'painel_quitacao_ot_list')
             AND pg_get_functiondef(p.oid) ILIKE '%01_transbordos%')::text
  UNION ALL
  SELECT 16, 'Operador (ID de usuário) Transbordo (legado = novo)',
         (SELECT count(*) FROM public.t_transbordos
           WHERE NULLIF(btrim(operador_usuario_id::text), '') IS NOT NULL)::text,
         (SELECT count(*) FROM public."01_transbordos"
           WHERE origem_modulo = 'TRANSBORDO' AND operador_usuario_id IS NOT NULL)::text
  UNION ALL
  SELECT 17, 'Colunas de ID de usuário em text (087e)', '3',
         (SELECT count(*) FROM information_schema.columns
           WHERE table_schema = 'public' AND data_type = 'text'
             AND ((table_name = '01_transbordos' AND column_name IN ('operador_usuario_id', 'created_by_id'))
               OR (table_name = '01_expedicao' AND column_name = 'created_by_id')))::text
)
SELECT ordem, verificacao, esperado, obtido, (esperado = obtido) AS ok
FROM checks
ORDER BY ordem;
