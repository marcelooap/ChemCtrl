-- =============================================================================
-- 078_estoque_produtos_reestruturacao_validacao.sql
-- Script SOMENTE LEITURA de validação pós-migração da tabela estoque_produtos.
-- Executar após 078_estoque_produtos_reestruturacao.sql para auditar paridade.
-- =============================================================================

-- 1. Conferência da ordem física das colunas
SELECT
  ordinal_position AS pos,
  column_name,
  data_type,
  is_nullable,
  column_default,
  is_generated
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'estoque_produtos'
ORDER BY ordinal_position;

-- 2. Paridade de contagem e soma de saldos entre nova tabela e tabela legada
SELECT
  'nova' AS tabela,
  COUNT(*) AS total_registros,
  SUM(saldo_inicial) AS soma_saldo_inicial,
  SUM(saldo_final) AS soma_saldo_final,
  SUM(saldo_baixado) AS soma_saldo_baixado
FROM public.estoque_produtos
UNION ALL
SELECT
  'legacy_078' AS tabela,
  COUNT(*) AS total_registros,
  SUM(saldo_inicial) AS soma_saldo_inicial,
  SUM(saldo_final) AS soma_saldo_final,
  SUM(expedido) AS soma_saldo_baixado
FROM public.estoque_produtos_legacy_078;

-- 3. Verificar violações de integridade (esperado: 0 linhas em todas)
SELECT
  COUNT(*) FILTER (WHERE saldo_embalado < 0 OR saldo_tanque < 0 OR saldo_tanka < 0) AS saldos_negativos,
  COUNT(*) FILTER (WHERE saldo_final > saldo_inicial) AS saldo_final_maior_inicial,
  COUNT(*) FILTER (WHERE saldo_final <> (saldo_embalado + saldo_tanque + saldo_tanka)) AS saldo_final_divergente,
  COUNT(*) FILTER (WHERE saldo_baixado <> GREATEST(0, saldo_inicial - saldo_final)) AS saldo_baixado_divergente,
  COUNT(*) FILTER (WHERE tipo_recebimento IS NOT NULL AND tipo_recebimento NOT IN ('EMBALADO', 'GRANEL', 'VASILHAME')) AS tipo_recebimento_invalido
FROM public.estoque_produtos;

-- 4. Verificar preservação de tanque_mp vs tank_entries
SELECT
  COUNT(*) FILTER (WHERE n.tanque_mp IS DISTINCT FROM l.tank_entries) AS divergencias_tanque_mp
FROM public.estoque_produtos n
JOIN public.estoque_produtos_legacy_078 l ON l.id = n.id;
