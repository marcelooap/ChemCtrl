-- =============================================================================
-- ChemCtrl — Pacote de Diagnostico Somente Leitura (Baseline PostgreSQL/Supabase)
-- =============================================================================
-- SEGURO PARA EXECUCAO NO SQL EDITOR DO SUPABASE (APENAS SELECT, SEM DDL/DML).
-- Objetivo: coletar baseline real de Disk I/O, Slow Queries, Indices, WAL/Realtime,
-- RLS, Conexoes e Memoria antes de aplicar os scripts 02 e 03.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Top 25 consultas por tempo total acumulado (pg_stat_statements)
--    Diferencia shared_blks_hit (cache) vs shared_blks_read (leitura fisica em disco)
-- -----------------------------------------------------------------------------
SELECT
  calls,
  round(total_exec_time::numeric, 2) AS total_ms,
  round(mean_exec_time::numeric, 2) AS mean_ms,
  round(max_exec_time::numeric, 2) AS max_ms,
  rows,
  shared_blks_hit,
  shared_blks_read,
  shared_blks_dirtied,
  shared_blks_written,
  temp_blks_read,
  temp_blks_written,
  CASE
    WHEN (shared_blks_hit + shared_blks_read) > 0
    THEN round(100.0 * shared_blks_hit / (shared_blks_hit + shared_blks_read), 2)
    ELSE 100.0
  END AS cache_hit_pct,
  left(query, 240) AS query_sample
FROM extensions.pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
ORDER BY total_exec_time DESC
LIMIT 25;

-- -----------------------------------------------------------------------------
-- 2. Top 25 consultas por leitura fisica de disco (shared_blks_read)
-- -----------------------------------------------------------------------------
SELECT
  calls,
  shared_blks_read,
  shared_blks_hit,
  temp_blks_written,
  round(mean_exec_time::numeric, 2) AS mean_ms,
  rows,
  left(query, 240) AS query_sample
FROM extensions.pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND shared_blks_read > 0
ORDER BY shared_blks_read DESC
LIMIT 25;

-- -----------------------------------------------------------------------------
-- 3. Estatisticas de tabelas: Seq Scan vs Index Scan, Tuple Writes e Dead Tuples
-- -----------------------------------------------------------------------------
SELECT
  schemaname,
  relname AS table_name,
  n_live_tup,
  n_dead_tup,
  seq_scan,
  seq_tup_read,
  idx_scan,
  idx_tup_fetch,
  n_tup_ins,
  n_tup_upd,
  n_tup_del,
  n_tup_hot_upd,
  pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
  last_autovacuum,
  last_autoanalyze
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY (seq_tup_read + n_tup_upd + n_tup_ins) DESC
LIMIT 30;

-- -----------------------------------------------------------------------------
-- 4. I/O fisico vs cache por tabela (pg_statio_user_tables)
-- -----------------------------------------------------------------------------
SELECT
  relname AS table_name,
  heap_blks_read,
  heap_blks_hit,
  idx_blks_read,
  idx_blks_hit,
  toast_blks_read,
  toast_blks_hit,
  CASE
    WHEN (heap_blks_hit + heap_blks_read) > 0
    THEN round(100.0 * heap_blks_hit / (heap_blks_hit + heap_blks_read), 2)
    ELSE 100.0
  END AS heap_hit_pct
FROM pg_statio_user_tables
WHERE schemaname = 'public'
ORDER BY (heap_blks_read + idx_blks_read + toast_blks_read) DESC
LIMIT 30;

-- -----------------------------------------------------------------------------
-- 5. Uso de indices e candidatos redundantes/nao utilizados (pg_stat_user_indexes)
-- -----------------------------------------------------------------------------
SELECT
  s.relname AS table_name,
  s.indexrelname AS index_name,
  s.idx_scan,
  s.idx_tup_read,
  s.idx_tup_fetch,
  pg_size_pretty(pg_relation_size(s.indexrelid)) AS index_size,
  io.idx_blks_read,
  io.idx_blks_hit,
  i.indexdef
FROM pg_stat_user_indexes s
JOIN pg_statio_user_indexes io ON io.indexrelid = s.indexrelid
JOIN pg_indexes i ON i.schemaname = s.schemaname AND i.indexname = s.indexrelname
WHERE s.schemaname = 'public'
ORDER BY s.idx_scan ASC, pg_relation_size(s.indexrelid) DESC;

-- -----------------------------------------------------------------------------
-- 6. Publicacao supabase_realtime e REPLICA IDENTITY (impacto em WAL / Disk I/O)
-- -----------------------------------------------------------------------------
SELECT
  pt.schemaname,
  pt.tablename,
  CASE c.relreplident
    WHEN 'd' THEN 'DEFAULT (PK)'
    WHEN 'f' THEN 'FULL (alto WAL em JSONB)'
    WHEN 'n' THEN 'NOTHING'
    WHEN 'i' THEN 'INDEX'
  END AS replica_identity,
  pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_publication_tables pt
JOIN pg_class c ON c.relname = pt.tablename
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = pt.schemaname
WHERE pt.pubname = 'supabase_realtime'
ORDER BY pt.tablename;

-- -----------------------------------------------------------------------------
-- 7. Politicas RLS ativas (identificar chamadas por linha sem initPlan)
-- -----------------------------------------------------------------------------
SELECT
  schemaname,
  tablename,
  policyname,
  cmd,
  roles,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- -----------------------------------------------------------------------------
-- 8. Conexoes, estados e consultas de longa duracao (pg_stat_activity)
-- -----------------------------------------------------------------------------
SELECT
  state,
  wait_event_type,
  wait_event,
  count(*) AS connections,
  max(now() - query_start) AS max_query_age,
  max(now() - xact_start) AS max_xact_age
FROM pg_stat_activity
WHERE datname = current_database()
GROUP BY state, wait_event_type, wait_event
ORDER BY connections DESC;

-- -----------------------------------------------------------------------------
-- 9. Parametros relevantes de memoria e conexoes (pg_settings)
-- -----------------------------------------------------------------------------
SELECT name, setting, unit, source
FROM pg_settings
WHERE name IN (
  'shared_buffers',
  'work_mem',
  'maintenance_work_mem',
  'effective_cache_size',
  'max_connections',
  'statement_timeout',
  'idle_in_transaction_session_timeout',
  'wal_level'
)
ORDER BY name;
