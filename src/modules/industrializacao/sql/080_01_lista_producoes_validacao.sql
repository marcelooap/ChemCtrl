-- =============================================================================
-- 080_01_lista_producoes_validacao.sql
-- Script SOMENTE LEITURA de validação pós-migração de public."01_lista_producoes".
-- Executar no SQL Editor do Supabase após 080_01_lista_producoes_reestruturacao.sql.
-- =============================================================================

-- 1. Conferência da ordem física das 45 colunas
SELECT
  ordinal_position AS pos,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = '01_lista_producoes'
ORDER BY ordinal_position;

-- 2. Paridade de contagem e somas numéricas entre nova tabela e tabela legada
SELECT
  '01_lista_producoes' AS tabela,
  COUNT(*) AS total_registros,
  COALESCE(SUM(volume), 0) AS soma_volume,
  COALESCE(SUM(mass), 0) AS soma_mass,
  COALESCE(SUM(total_value), 0) AS soma_total_value,
  COALESCE(SUM(total_pause_ms), 0) AS soma_pause_ms,
  COUNT(*) FILTER (WHERE status = 'Finalizado') AS total_finalizados,
  COUNT(*) FILTER (WHERE public_token IS NOT NULL) AS total_com_token
FROM public."01_lista_producoes"
UNION ALL
SELECT
  'ind_lista_producoes_legacy_080' AS tabela,
  COUNT(*) AS total_registros,
  COALESCE(SUM(volume), 0) AS soma_volume,
  COALESCE(SUM(mass), 0) AS soma_mass,
  COALESCE(SUM(total_value), 0) AS soma_total_value,
  COALESCE(SUM(total_pause_ms), 0) AS soma_pause_ms,
  COUNT(*) FILTER (WHERE status = 'Finalizado') AS total_finalizados,
  COUNT(*) FILTER (WHERE public_token IS NOT NULL) AS total_com_token
FROM public.ind_lista_producoes_legacy_080;

-- 3. Paridade de JSONB e timestamps linha a linha (esperado: 0 divergências)
SELECT
  COUNT(*) FILTER (WHERE n.raw_materials_used IS DISTINCT FROM l.raw_materials_used) AS div_raw_materials_used,
  COUNT(*) FILTER (WHERE n.supply_complements IS DISTINCT FROM l.supply_complements) AS div_supply_complements,
  COUNT(*) FILTER (WHERE n.created_date IS DISTINCT FROM l.created_date) AS div_created_date,
  COUNT(*) FILTER (WHERE n.updated_date IS DISTINCT FROM l.updated_date) AS div_updated_date,
  COUNT(*) FILTER (WHERE n.start_time IS DISTINCT FROM l.start_time) AS div_start_time,
  COUNT(*) FILTER (WHERE n.end_time IS DISTINCT FROM l.end_time) AS div_end_time
FROM public."01_lista_producoes" n
FULL OUTER JOIN public.ind_lista_producoes_legacy_080 l ON l.id = n.id;

-- 4. Índices criados na tabela nova
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = '01_lista_producoes'
ORDER BY indexname;

-- 5. Triggers ativos na tabela nova
SELECT trigger_name, event_manipulation, action_timing, action_statement
FROM information_schema.triggers
WHERE event_object_schema = 'public'
  AND event_object_table = '01_lista_producoes'
ORDER BY trigger_name;

-- 6. Verificar se restou alguma função ou view referenciando ind_lista_producoes (esperado: 0 linhas)
SELECT p.proname AS objeto, 'function' AS tipo
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
  AND pg_get_functiondef(p.oid) ~* '\m(public\.)?ind_lista_producoes\M'
UNION ALL
SELECT viewname AS objeto, 'view' AS tipo
FROM pg_views
WHERE schemaname = 'public'
  AND definition ~* 'ind_lista_producoes';

-- 7. Verificar publicação no Realtime
SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND tablename IN ('01_lista_producoes', 'ind_lista_producoes', 'ind_lista_producoes_legacy_080');
