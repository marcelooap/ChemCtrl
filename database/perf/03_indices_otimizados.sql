-- =============================================================================
-- ChemCtrl — Etapa 8: Índices Compostos Otimizados (CREATE INDEX CONCURRENTLY)
-- =============================================================================
-- IMPORTANTE:
--   `CREATE INDEX CONCURRENTLY` NÃO pode rodar dentro de uma transação explícita
--   (BEGIN/COMMIT). No Supabase SQL Editor, execute cada bloco/comando fora de
--   transação ou um por vez — zero locks de leitura/escrita em produção.
--   Rodar o arquivo inteiro de uma vez no SQL Editor falha com
--   `ERROR 25001: CREATE INDEX CONCURRENTLY cannot run inside a transaction block`.
--   No SQL Editor use `03_indices_otimizados_sql_editor.sql` (sem CONCURRENTLY).
--
-- Corrige também a omissão de `01_login_realtime_indices.sql` (que referenciava
-- os nomes legados `estoque_produtos` e `productions` em vez dos nomes atuais
-- `"01_estoque_produtos"` e `"01_lista_producoes"`).
--
-- Rollback correspondente: `database/perf/03_indices_otimizados_rollback.sql`.
-- =============================================================================

-- 1) "01_estoque_produtos" (tabela unificada de entradas/estoque/MP)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_estoque_produtos_created_id_desc
  ON public."01_estoque_produtos" (created_at DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_estoque_produtos_origem_created_id_desc
  ON public."01_estoque_produtos" (origem, created_at DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_estoque_produtos_origem_cliente
  ON public."01_estoque_produtos" (origem, cliente_nome);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_estoque_produtos_legacy_mp_id
  ON public."01_estoque_produtos" (legacy_mp_id_text)
  WHERE legacy_mp_id_text IS NOT NULL;

-- 2) "01_lista_producoes" (OPs Industrialização — OrdensProducao, Producoes, Dashboards)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_lista_producoes_created_id_desc
  ON public."01_lista_producoes" (created_date DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_lista_producoes_status_created_desc
  ON public."01_lista_producoes" (status, created_date DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_01_lista_producoes_status_end_time
  ON public."01_lista_producoes" (status, end_time DESC);

-- 3) t_saidas (SaidaNovas badge parcial + filtro por cliente)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_saidas_painel_nao_cancelado
  ON public.t_saidas (created_at DESC, id DESC)
  WHERE modulo_origem = 'painel' AND status IS DISTINCT FROM 'cancelado';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_saidas_cliente_created_desc
  ON public.t_saidas (cliente_id, created_at DESC);

-- 4) t_agendamentos_carregamento (Dashboard Logística, Carregamentos, Agendamentos)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_agendamentos_status_data_desc
  ON public.t_agendamentos_carregamento (status, data DESC, hora_carregamento DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_agendamentos_status_data_carreg_desc
  ON public.t_agendamentos_carregamento (status, data_carregamento DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_agendamentos_saida_id
  ON public.t_agendamentos_carregamento (saida_id);

-- (Seções 5/6/8 e ind_lista_vasilhames removidas: as tabelas legadas t_transbordos,
--  t_vasilhames, t_transbordo_validacoes e ind_lista_vasilhames foram descartadas pelas
--  migrações 084/086/088 e substituídas por "01_transbordos"/"01_vasilhames", que já
--  possuem índices próprios nas migrações 082/083/087. Referenciá-las gerava
--  `relation ... does not exist`.)

-- 7) t_material_reservas (SaidaForm / ReservarMaterial — sempre filtra status = 'ativa')
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_material_reservas_status_chave
  ON public.t_material_reservas (status, chave);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_t_material_reservas_saida_id
  ON public.t_material_reservas (saida_id);

-- 9) 01_resultados_cq (Industrialização / CQ / COA)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_resultados_cq_created_id_desc
  ON public."01_resultados_cq" (created_date DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_resultados_cq_production_id
  ON public."01_resultados_cq" (production_id);

-- Atualiza estatísticas das tabelas tocadas
ANALYZE public."01_estoque_produtos";
ANALYZE public."01_lista_producoes";
ANALYZE public.t_saidas;
ANALYZE public.t_agendamentos_carregamento;
ANALYZE public.t_material_reservas;
ANALYZE public."01_resultados_cq";

-- =============================================================================
-- SEÇÃO B (SOMENTE LEITURA): Candidatos a remoção de índices não utilizados
-- Executar após 7+ dias em produção para avaliar remoção segura (reduz write I/O)
-- =============================================================================
SELECT
  s.relname AS tabela,
  s.indexrelname AS indice,
  s.idx_scan,
  pg_size_pretty(pg_relation_size(s.indexrelid)) AS tamanho,
  pg_get_indexdef(s.indexrelid) AS definicao
FROM pg_stat_user_indexes s
JOIN pg_index i ON i.indexrelid = s.indexrelid
WHERE s.schemaname = 'public'
  AND NOT i.indisprimary
  AND NOT i.indisunique
  AND s.idx_scan = 0
  AND pg_relation_size(s.indexrelid) >= 65536
ORDER BY pg_relation_size(s.indexrelid) DESC;
