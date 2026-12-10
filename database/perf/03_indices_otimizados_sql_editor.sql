-- =============================================================================
-- ChemCtrl — Etapa 8: Índices Compostos Otimizados (Compatível com SQL Editor)
-- =============================================================================
-- Por que existe este arquivo separado do `03_indices_otimizados.sql`?
--   O Supabase SQL Editor executa scripts com múltiplos comandos dentro de um
--   bloco de transação implícito, o que rejeita `CREATE INDEX CONCURRENTLY`
--   com `ERROR: 25001: CREATE INDEX CONCURRENTLY cannot run inside a transaction block`.
--
-- Esta versão:
--   - Roda INTEIRA de uma única vez no Supabase SQL Editor (um clique em Run).
--   - Usa `SET LOCAL lock_timeout = '5s'` para nunca ficar presa em lock.
--   - Verifica tabela e colunas antes de criar cada índice (100% idempotente).
--   - Se preferir `CONCURRENTLY` (zero lock em tabelas enormes), execute o
--     arquivo `03_indices_otimizados.sql` via `psql` ou selecionando 1 comando
--     por vez no SQL Editor.
--
-- Rollback correspondente: `database/perf/03_indices_otimizados_rollback.sql`
-- (também executar 1 DROP por vez ou sem CONCURRENTLY no SQL Editor).
-- =============================================================================

DO $$
DECLARE
  v_def record;
  v_all_cols_exist boolean;
  v_col text;
  v_created int := 0;
  v_skipped int := 0;
BEGIN
  -- Impede espera longa por lock em produção
  EXECUTE 'SET LOCAL lock_timeout = ''5s''';

  FOR v_def IN
    SELECT * FROM (VALUES
      -- 1) "01_estoque_produtos"
      ('01_estoque_produtos', 'idx_01_estoque_produtos_created_id_desc',
        ARRAY['created_at','id'],
        'CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_created_id_desc ON public."01_estoque_produtos" (created_at DESC, id DESC)'),
      ('01_estoque_produtos', 'idx_01_estoque_produtos_origem_created_id_desc',
        ARRAY['origem','created_at','id'],
        'CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_origem_created_id_desc ON public."01_estoque_produtos" (origem, created_at DESC, id DESC)'),
      ('01_estoque_produtos', 'idx_01_estoque_produtos_origem_cliente',
        ARRAY['origem','cliente_nome'],
        'CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_origem_cliente ON public."01_estoque_produtos" (origem, cliente_nome)'),
      ('01_estoque_produtos', 'idx_01_estoque_produtos_legacy_mp_id',
        ARRAY['legacy_mp_id_text'],
        'CREATE INDEX IF NOT EXISTS idx_01_estoque_produtos_legacy_mp_id ON public."01_estoque_produtos" (legacy_mp_id_text) WHERE legacy_mp_id_text IS NOT NULL'),

      -- 2) "01_lista_producoes"
      ('01_lista_producoes', 'idx_01_lista_producoes_created_id_desc',
        ARRAY['created_date','id'],
        'CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_created_id_desc ON public."01_lista_producoes" (created_date DESC, id DESC)'),
      ('01_lista_producoes', 'idx_01_lista_producoes_status_created_desc',
        ARRAY['status','created_date'],
        'CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_status_created_desc ON public."01_lista_producoes" (status, created_date DESC)'),
      ('01_lista_producoes', 'idx_01_lista_producoes_status_end_time',
        ARRAY['status','end_time'],
        'CREATE INDEX IF NOT EXISTS idx_01_lista_producoes_status_end_time ON public."01_lista_producoes" (status, end_time DESC)'),

      -- 3) t_saidas
      ('t_saidas', 'idx_t_saidas_painel_nao_cancelado',
        ARRAY['created_at','id','modulo_origem','status'],
        'CREATE INDEX IF NOT EXISTS idx_t_saidas_painel_nao_cancelado ON public.t_saidas (created_at DESC, id DESC) WHERE modulo_origem = ''painel'' AND status IS DISTINCT FROM ''cancelado'''),
      ('t_saidas', 'idx_t_saidas_cliente_created_desc',
        ARRAY['cliente_id','created_at'],
        'CREATE INDEX IF NOT EXISTS idx_t_saidas_cliente_created_desc ON public.t_saidas (cliente_id, created_at DESC)'),

      -- 4) t_agendamentos_carregamento
      ('t_agendamentos_carregamento', 'idx_t_agendamentos_status_data_desc',
        ARRAY['status','data','hora_carregamento'],
        'CREATE INDEX IF NOT EXISTS idx_t_agendamentos_status_data_desc ON public.t_agendamentos_carregamento (status, data DESC, hora_carregamento DESC)'),
      ('t_agendamentos_carregamento', 'idx_t_agendamentos_status_data_carreg_desc',
        ARRAY['status','data_carregamento'],
        'CREATE INDEX IF NOT EXISTS idx_t_agendamentos_status_data_carreg_desc ON public.t_agendamentos_carregamento (status, data_carregamento DESC)'),
      ('t_agendamentos_carregamento', 'idx_t_agendamentos_saida_id',
        ARRAY['saida_id'],
        'CREATE INDEX IF NOT EXISTS idx_t_agendamentos_saida_id ON public.t_agendamentos_carregamento (saida_id)'),

      -- 5) t_transbordos
      ('t_transbordos', 'idx_t_transbordos_data_desc',
        ARRAY['data'],
        'CREATE INDEX IF NOT EXISTS idx_t_transbordos_data_desc ON public.t_transbordos (data DESC)'),
      ('t_transbordos', 'idx_t_transbordos_cliente_data_desc',
        ARRAY['cliente_id','data'],
        'CREATE INDEX IF NOT EXISTS idx_t_transbordos_cliente_data_desc ON public.t_transbordos (cliente_id, data DESC)'),

      -- 6) t_vasilhames
      ('t_vasilhames', 'idx_t_vasilhames_status_fracionado',
        ARRAY['status','fracionado'],
        'CREATE INDEX IF NOT EXISTS idx_t_vasilhames_status_fracionado ON public.t_vasilhames (status, fracionado)'),
      ('t_vasilhames', 'idx_t_vasilhames_cliente_status',
        ARRAY['cliente_id','status'],
        'CREATE INDEX IF NOT EXISTS idx_t_vasilhames_cliente_status ON public.t_vasilhames (cliente_id, status)'),

      -- 7) t_material_reservas
      ('t_material_reservas', 'idx_t_material_reservas_status_chave',
        ARRAY['status','chave'],
        'CREATE INDEX IF NOT EXISTS idx_t_material_reservas_status_chave ON public.t_material_reservas (status, chave)'),
      ('t_material_reservas', 'idx_t_material_reservas_saida_id',
        ARRAY['saida_id'],
        'CREATE INDEX IF NOT EXISTS idx_t_material_reservas_saida_id ON public.t_material_reservas (saida_id)'),

      -- 8) t_transbordo_validacoes
      ('t_transbordo_validacoes', 'idx_t_transbordo_validacoes_status_created_desc',
        ARRAY['status','created_at'],
        'CREATE INDEX IF NOT EXISTS idx_t_transbordo_validacoes_status_created_desc ON public.t_transbordo_validacoes (status, created_at DESC)'),

      -- 9) ind_lista_vasilhames e 01_resultados_cq
      ('ind_lista_vasilhames', 'idx_ind_lista_vasilhames_status_created_desc',
        ARRAY['status','created_date'],
        'CREATE INDEX IF NOT EXISTS idx_ind_lista_vasilhames_status_created_desc ON public.ind_lista_vasilhames (status, created_date DESC)'),
      ('ind_lista_vasilhames', 'idx_ind_lista_vasilhames_production_id',
        ARRAY['production_id'],
        'CREATE INDEX IF NOT EXISTS idx_ind_lista_vasilhames_production_id ON public.ind_lista_vasilhames (production_id)'),
      ('01_resultados_cq', 'idx_resultados_cq_created_id_desc',
        ARRAY['created_date','id'],
        'CREATE INDEX IF NOT EXISTS idx_resultados_cq_created_id_desc ON public."01_resultados_cq" (created_date DESC, id DESC)'),
      ('01_resultados_cq', 'idx_resultados_cq_production_id',
        ARRAY['production_id'],
        'CREATE INDEX IF NOT EXISTS idx_resultados_cq_production_id ON public."01_resultados_cq" (production_id)')
    ) AS t(tbl, idx_name, cols, ddl)
  LOOP
    IF to_regclass(format('public.%I', v_def.tbl)) IS NULL THEN
      v_skipped := v_skipped + 1;
      RAISE NOTICE 'Tabela não encontrada, ignorado: % (%)', v_def.tbl, v_def.idx_name;
      CONTINUE;
    END IF;

    v_all_cols_exist := true;
    FOREACH v_col IN ARRAY v_def.cols LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = v_def.tbl
          AND column_name = v_col
      ) THEN
        v_all_cols_exist := false;
        RAISE NOTICE 'Coluna %.% não encontrada, ignorado: %', v_def.tbl, v_col, v_def.idx_name;
        EXIT;
      END IF;
    END LOOP;

    IF v_all_cols_exist THEN
      EXECUTE v_def.ddl;
      v_created := v_created + 1;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'Concluído: % índices verificados/criados, % ignorados.', v_created, v_skipped;
END $$;

-- Atualiza estatísticas das tabelas que existem
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    '01_estoque_produtos',
    '01_lista_producoes',
    't_saidas',
    't_agendamentos_carregamento',
    't_transbordos',
    't_vasilhames',
    't_material_reservas',
    't_transbordo_validacoes',
    'ind_lista_vasilhames',
    '01_resultados_cq'
  ] LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('ANALYZE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- =============================================================================
-- Auditoria (somente leitura): candidatos a remoção de índices sem uso (idx_scan = 0)
-- Avaliar após 7+ dias em produção antes de remover qualquer índice.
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
