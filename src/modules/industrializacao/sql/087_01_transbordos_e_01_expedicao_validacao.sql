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
