-- =============================================================================
-- ChemCtrl — Índices complementares (compatível com Supabase SQL Editor)
-- =============================================================================
-- Aprovados para execução. Cada índice tem uma consulta real do front que o justifica.
-- Idempotente: verifica tabela/colunas e usa IF NOT EXISTS. Sem CONCURRENTLY
-- (o SQL Editor roda tudo em transação). `lock_timeout` evita ficar preso em lock.
-- Efeito durante a criação: bloqueia ESCRITAS na tabela por instantes (leituras seguem);
-- tabelas deste porte levam menos de 1 s. Execute fora do horário de pico se preferir.
--
-- 1) "01_vasilhames" GIN (composicao jsonb_path_ops)
--    Consultas: src/shared/services/vasilhames.js
--      .contains('composicao', [{ id: ... }])             -- resolveContainerIdForOrigin
--      .eq('origem','INDUSTRIALIZACAO').contains('composicao', [{ production_id: ... }])
--    Hoje fazem varredura completa da tabela (operador @> sem índice). jsonb_path_ops
--    é menor e mais rápido que o GIN padrão e suporta exatamente o operador @>.
--
-- 2) t_agendamentos_carregamento (status, saida_id) parcial
--    Consulta: src/modules/transbordo/lib/saidaExpedicao.js (listSaidaStatusAgendamento)
--      select saida_id,status ... in status ('concluido','agendado') and saida_id is not null
--    Atendida só pelo índice (index-only scan), sem ler a tabela.
--
-- Rollback: database/perf/04_indices_complementares_rollback.sql
-- =============================================================================

DO $$
DECLARE
  v_def record;
  v_ok boolean;
  v_col text;
  v_created int := 0;
  v_skipped int := 0;
BEGIN
  EXECUTE 'SET LOCAL lock_timeout = ''5s''';

  FOR v_def IN
    SELECT * FROM (VALUES
      ('01_vasilhames', 'idx_01_vasilhames_composicao_gin',
        ARRAY['composicao'],
        'CREATE INDEX IF NOT EXISTS idx_01_vasilhames_composicao_gin ON public."01_vasilhames" USING gin (composicao jsonb_path_ops)'),
      ('t_agendamentos_carregamento', 'idx_t_agendamentos_status_saida_id',
        ARRAY['status','saida_id'],
        'CREATE INDEX IF NOT EXISTS idx_t_agendamentos_status_saida_id ON public.t_agendamentos_carregamento (status, saida_id) WHERE saida_id IS NOT NULL')
    ) AS t(tbl, idx_name, cols, ddl)
  LOOP
    IF to_regclass(format('public.%I', v_def.tbl)) IS NULL THEN
      v_skipped := v_skipped + 1;
      RAISE NOTICE 'Tabela não encontrada, ignorado: % (%)', v_def.tbl, v_def.idx_name;
      CONTINUE;
    END IF;

    v_ok := true;
    FOREACH v_col IN ARRAY v_def.cols LOOP
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_def.tbl AND column_name = v_col
      ) THEN
        v_ok := false;
        RAISE NOTICE 'Coluna %.% não encontrada, ignorado: %', v_def.tbl, v_col, v_def.idx_name;
        EXIT;
      END IF;
    END LOOP;

    IF v_ok THEN
      EXECUTE v_def.ddl;
      v_created := v_created + 1;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'Concluído: % índices verificados/criados, % ignorados.', v_created, v_skipped;
END $$;

DO $$
BEGIN
  IF to_regclass('public."01_vasilhames"') IS NOT NULL THEN
    EXECUTE 'ANALYZE public."01_vasilhames"';
  END IF;
  IF to_regclass('public.t_agendamentos_carregamento') IS NOT NULL THEN
    EXECUTE 'ANALYZE public.t_agendamentos_carregamento';
  END IF;
END $$;

-- Verificação (somente leitura): os dois índices devem aparecer.
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('idx_01_vasilhames_composicao_gin', 'idx_t_agendamentos_status_saida_id');
