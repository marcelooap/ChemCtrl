-- =============================================================================
-- ChemCtrl — Etapa 7: Otimização de WAL, Realtime, RLS e RPCs de Agregação
-- =============================================================================
-- REVISAR E EXECUTAR NO SUPABASE SQL EDITOR APÓS COLETAR O BASELINE
-- (`database/perf/00_baseline_diagnostico_somente_leitura.sql`).
--
-- Seguro para rodar múltiplas vezes (idempotente).
-- Rollback correspondente: `database/perf/02_wal_rls_rpcs_otimizacao_rollback.sql`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) RPC get_distinct_ind_clients()
--    Substitui o scan de 10 tabelas x 20 páginas em `src/modules/painel/lib/saidaClientes.js`
--    por 1 única consulta leve no Postgres.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_distinct_ind_clients()
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '8s'
AS $$
DECLARE
  v_result text[];
BEGIN
  WITH raw_names AS (
    SELECT btrim(client) AS nome FROM public."01_receitas" WHERE client IS NOT NULL AND btrim(client) <> ''
    UNION
    SELECT btrim(cliente_nome) AS nome FROM public."01_estoque_produtos" WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> ''
    UNION
    SELECT btrim(client) AS nome FROM public."01_cadastro_pedidos_ind" WHERE client IS NOT NULL AND btrim(client) <> ''
    UNION
    SELECT btrim(client) AS nome FROM public."01_lista_producoes" WHERE client IS NOT NULL AND btrim(client) <> ''
    UNION
    SELECT btrim(cliente_nome) AS nome FROM public."01_cadastro_tanka" WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> ''
    UNION
    SELECT btrim(client) AS nome FROM public.ind_lista_vasilhames WHERE client IS NOT NULL AND btrim(client) <> ''
  )
  SELECT COALESCE(array_agg(nome ORDER BY lower(nome)), ARRAY[]::text[])
  INTO v_result
  FROM (SELECT DISTINCT nome FROM raw_names) d;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_distinct_ind_clients() TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2) Redução de WAL / Disk I/O: REPLICA IDENTITY DEFAULT em tabelas largas (JSONB)
--    Motivo: REPLICA IDENTITY FULL grava a linha inteira antiga (incluindo JSONB
--    pesado como itens/origens/destinos/lotes/composicao) no WAL em cada UPDATE/DELETE.
--    Os handlers Realtime do ChemCtrl usam apenas `old.id` em DELETE.
--    Altera SOMENTE tabelas que hoje estejam em FULL ('f') e possuam PRIMARY KEY.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_wide_tables text[] := ARRAY[
    't_saidas',
    't_transbordos',
    't_vasilhames',
    '01_estoque_produtos',
    '01_lista_producoes',
    't_agendamentos_carregamento',
    't_filtracoes',
    'ind_lista_vasilhames',
    '01_resultados_cq'
  ];
  v_replident "char";
  v_has_pk boolean;
BEGIN
  FOREACH v_table IN ARRAY v_wide_tables LOOP
    SELECT c.relreplident,
           EXISTS (
             SELECT 1
             FROM pg_index i
             WHERE i.indrelid = c.oid AND i.indisprimary
           )
    INTO v_replident, v_has_pk
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_table;

    IF v_replident = 'f' AND v_has_pk THEN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY DEFAULT', v_table);
      RAISE NOTICE 'REPLICA IDENTITY ajustado para DEFAULT em public.%', v_table;
    END IF;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3) Limpeza da publicação `supabase_realtime`
--    Remove SOMENTE tabelas de catálogo/configuração/auditoria que NÃO usam
--    Realtime no frontend, preservando TODAS as tabelas operacionais assinadas.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_tables_to_remove text[] := ARRAY[
    '01_cadastro_produtos',
    '01_cadastro_tanka',
    '01_cadastro_analises',
    '01_cadastro_analises_metodologia',
    '01_cadastro_equipamentoslab',
    'cadastro_produtos',
    'cadastro_tanka',
    't_produtos',
    't_clientes',
    't_operadores',
    't_saida_destinos',
    't_justificativas_atraso',
    't_etiqueta_configs',
    't_checklist_expedicao_itens',
    't_checklist_expedicao_config',
    't_checklist_expedicao_validade_destinos',
    't_elementos_filtrantes',
    'ind_misturadores',
    'perfis',
    'perfil_permissoes',
    'sessions',
    'rate_limit_attempts',
    'audit_logs'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables_to_remove LOOP
      IF EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', v_table);
        RAISE NOTICE 'Removida de supabase_realtime: public.%', v_table;
      END IF;
    END LOOP;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4) Auditoria somente leitura de RLS (identifica policies que avaliam
--    auth.uid()/auth.role()/current_setting() por linha sem (SELECT ...))
-- -----------------------------------------------------------------------------
SELECT
  schemaname,
  tablename,
  policyname,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    COALESCE(qual, '') ~ '(auth\.(uid|role|jwt)\(\)|current_setting\()'
    OR COALESCE(with_check, '') ~ '(auth\.(uid|role|jwt)\(\)|current_setting\()'
  )
ORDER BY tablename, policyname;

-- Verificação pós-aplicação: tabelas restantes na publicação supabase_realtime
SELECT schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
