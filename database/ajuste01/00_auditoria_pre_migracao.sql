-- =============================================================================
-- CHEMCTRL — AJUSTE 01 — ETAPA 0: AUDITORIA PRÉ-MIGRAÇÃO (SOMENTE LEITURA)
-- =============================================================================
-- Execute no SQL Editor do Supabase ANTES de aplicar a migration 01.
-- Não altera nenhum dado ou estrutura.
-- =============================================================================

-- 1) Contagem atual das 6 tabelas
SELECT 'cadastro_analises' AS tabela, count(*) AS total_linhas FROM public.cadastro_analises
UNION ALL
SELECT 'cadastro_analises_metodologia', count(*) FROM public.cadastro_analises_metodologia
UNION ALL
SELECT 'cadastro_equipamentolab', count(*) FROM public.cadastro_equipamentolab
UNION ALL
SELECT 'cadastro_pedidos_ind', count(*) FROM public.cadastro_pedidos_ind
UNION ALL
SELECT 'cadastro_produtos', count(*) FROM public.cadastro_produtos
UNION ALL
SELECT 'cadastro_tanka', count(*) FROM public.cadastro_tanka
ORDER BY tabela;

-- 2) Auditoria cadastro_analises: relação 1:1 entre ensaio_id e registro
SELECT
  'registros_com_multiplos_ensaio_id' AS check_name,
  count(*) AS ocorrencias
FROM (
  SELECT registro
  FROM public.cadastro_analises
  GROUP BY registro
  HAVING count(DISTINCT ensaio_id) > 1
) t
UNION ALL
SELECT
  'ensaio_id_com_multiplos_registros',
  count(*)
FROM (
  SELECT ensaio_id
  FROM public.cadastro_analises
  GROUP BY ensaio_id
  HAVING count(DISTINCT registro) > 1
) t
UNION ALL
SELECT
  'duplicidade_registro_linha_ordem',
  count(*)
FROM (
  SELECT registro, linha_ordem
  FROM public.cadastro_analises
  GROUP BY registro, linha_ordem
  HAVING count(*) > 1
) t
UNION ALL
SELECT
  'linhas_com_registro_nulo',
  count(*)
FROM public.cadastro_analises
WHERE registro IS NULL;

-- 3) Auditoria cadastro_equipamentolab: itens em calibration_history a expandir
SELECT
  count(*) AS equipamentos_atuais,
  coalesce(sum(
    CASE
      WHEN jsonb_typeof(calibration_history) = 'array' THEN jsonb_array_length(calibration_history)
      ELSE 0
    END
  ), 0) AS itens_historico_jsonb
FROM public.cadastro_equipamentolab;

-- 4) Inventário real de Foreign Keys entrantes nas 6 tabelas
SELECT
  con.conname AS constraint_name,
  src_ns.nspname || '.' || src.relname AS tabela_origem,
  tgt_ns.nspname || '.' || tgt.relname AS tabela_destino,
  pg_get_constraintdef(con.oid) AS definicao
FROM pg_constraint con
JOIN pg_class src ON src.oid = con.conrelid
JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
JOIN pg_class tgt ON tgt.oid = con.confrelid
JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
WHERE con.contype = 'f'
  AND tgt_ns.nspname = 'public'
  AND tgt.relname IN (
    'cadastro_analises',
    'cadastro_analises_metodologia',
    'cadastro_equipamentolab',
    'cadastro_pedidos_ind',
    'cadastro_produtos',
    'cadastro_tanka'
  )
ORDER BY tgt.relname, src.relname, con.conname;

-- 5) Funções SQL em public que referenciam as 6 tabelas
SELECT
  p.proname AS funcao,
  pg_get_function_identity_arguments(p.oid) AS argumentos
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind = 'f'
  AND (
    pg_get_functiondef(p.oid) ~* '\mcadastro_(analises|analises_metodologia|equipamentolab|pedidos_ind|produtos|tanka)\M'
  )
ORDER BY p.proname;
