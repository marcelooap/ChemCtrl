-- =============================================================================
-- CHEMCTRL — AJUSTE 01 — ETAPA 4: VALIDAÇÃO PÓS-MIGRAÇÃO (SOMENTE LEITURA)
-- =============================================================================

-- 1) Comparação de contagem: _backup_ajuste01 vs public."01_cadastro_*"
SELECT 'cadastro_analises' AS tabela,
  (SELECT count(*) FROM _backup_ajuste01.cadastro_analises) AS antes,
  (SELECT count(*) FROM public."01_cadastro_analises") AS depois
UNION ALL
SELECT 'cadastro_analises_metodologia',
  (SELECT count(*) FROM _backup_ajuste01.cadastro_analises_metodologia),
  (SELECT count(*) FROM public."01_cadastro_analises_metodologia")
UNION ALL
SELECT 'cadastro_equipamentoslab (inclui linhas de histórico)',
  (SELECT count(*) FROM _backup_ajuste01.cadastro_equipamentolab),
  (SELECT count(*) FROM public."01_cadastro_equipamentoslab")
UNION ALL
SELECT 'cadastro_pedidos_ind',
  (SELECT count(*) FROM _backup_ajuste01.cadastro_pedidos_ind),
  (SELECT count(*) FROM public."01_cadastro_pedidos_ind")
UNION ALL
SELECT 'cadastro_produtos',
  (SELECT count(*) FROM _backup_ajuste01.cadastro_produtos),
  (SELECT count(*) FROM public."01_cadastro_produtos")
UNION ALL
SELECT 'cadastro_tanka',
  (SELECT count(*) FROM _backup_ajuste01.cadastro_tanka),
  (SELECT count(*) FROM public."01_cadastro_tanka");

-- 2) Ordem física das colunas nas 6 novas tabelas
SELECT
  table_name,
  ordinal_position,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    '01_cadastro_analises',
    '01_cadastro_analises_metodologia',
    '01_cadastro_equipamentoslab',
    '01_cadastro_pedidos_ind',
    '01_cadastro_produtos',
    '01_cadastro_tanka'
  )
ORDER BY table_name, ordinal_position;

-- 3) Verificar se ainda restou alguma FK apontando para _backup_ajuste01
SELECT
  con.conname,
  src_ns.nspname || '.' || src.relname AS tabela_origem,
  tgt_ns.nspname || '.' || tgt.relname AS tabela_destino
FROM pg_constraint con
JOIN pg_class src ON src.oid = con.conrelid
JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
JOIN pg_class tgt ON tgt.oid = con.confrelid
JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
WHERE con.contype = 'f'
  AND tgt_ns.nspname = '_backup_ajuste01'
  AND src_ns.nspname = 'public';
