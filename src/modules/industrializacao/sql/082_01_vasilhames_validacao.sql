-- =============================================================================
-- 082_01_vasilhames_validacao.sql
-- Script SOMENTE LEITURA de validação pós-migração de public."01_vasilhames".
-- Executar no SQL Editor do Supabase após 082_01_vasilhames_unificacao.sql.
-- =============================================================================

-- 1. Conferência da ordem física das 39 colunas
SELECT
  ordinal_position AS pos,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = '01_vasilhames'
ORDER BY ordinal_position;

-- 2. Paridade de contagem, status e volumes (Transbordo)
SELECT
  '01_vasilhames (TRANSBORDO)' AS fonte,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE status = 'No Pátio') AS no_patio,
  COUNT(*) FILTER (WHERE status = 'Expedido') AS expedido,
  COALESCE(SUM(volume), 0) AS soma_volume_total,
  COALESCE(SUM(volume) FILTER (WHERE status = 'No Pátio'), 0) AS soma_volume_patio,
  COUNT(*) FILTER (WHERE transbordo_id IS NOT NULL) AS com_transbordo_id,
  COUNT(*) FILTER (WHERE jsonb_array_length(composicao) > 0) AS com_composicao
FROM public."01_vasilhames"
WHERE origem = 'TRANSBORDO'
UNION ALL
SELECT
  't_vasilhames (LEGADO)' AS fonte,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE status = 'No Pátio') AS no_patio,
  COUNT(*) FILTER (WHERE status = 'Expedido') AS expedido,
  COALESCE(SUM(volume), 0) AS soma_volume_total,
  COALESCE(SUM(volume) FILTER (WHERE status = 'No Pátio'), 0) AS soma_volume_patio,
  COUNT(*) FILTER (WHERE transbordo_id IS NOT NULL) AS com_transbordo_id,
  COUNT(*) FILTER (WHERE jsonb_typeof(composicao) = 'array' AND jsonb_array_length(composicao) > 0) AS com_composicao
FROM public.t_vasilhames;

-- 3. Paridade de contagem, status, volumes e composições (Industrialização)
SELECT
  '01_vasilhames (INDUSTRIALIZACAO)' AS fonte,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE status = 'No Pátio') AS no_patio,
  COUNT(*) FILTER (WHERE status = 'Expedido') AS expedido,
  COALESCE(SUM(volume), 0) AS soma_volume_total,
  COALESCE(SUM(volume) FILTER (WHERE status = 'No Pátio'), 0) AS soma_volume_patio,
  COUNT(*) FILTER (WHERE production_id IS NOT NULL) AS com_production_id,
  COUNT(*) FILTER (WHERE original_package_qty IS NOT NULL) AS com_original_pkg_qty,
  COALESCE(SUM(jsonb_array_length(composicao)), 0) AS total_itens_composicao
FROM public."01_vasilhames"
WHERE origem = 'INDUSTRIALIZACAO'
UNION ALL
SELECT
  'ind_lista_vasilhames + ind_composicao (LEGADO)' AS fonte,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE status = 'No Pátio') AS no_patio,
  COUNT(*) FILTER (WHERE status = 'Expedido') AS expedido,
  COALESCE(SUM(volume), 0) AS soma_volume_total,
  COALESCE(SUM(volume) FILTER (WHERE status = 'No Pátio'), 0) AS soma_volume_patio,
  COUNT(*) FILTER (WHERE production_id IS NOT NULL) AS com_production_id,
  COUNT(*) FILTER (WHERE original_package_qty IS NOT NULL) AS com_original_pkg_qty,
  (
    SELECT COUNT(*)
      FROM public.ind_composicao_vasilhame o
      JOIN public.ind_lista_vasilhames iv ON iv.id = o.container_id
  ) AS total_itens_composicao
FROM public.ind_lista_vasilhames;

-- 4. Paridade de tipo_origem_cadastro para Transbordo
SELECT
  tipo_origem_cadastro,
  COUNT(*) AS total
FROM public."01_vasilhames"
WHERE origem = 'TRANSBORDO'
GROUP BY tipo_origem_cadastro
ORDER BY tipo_origem_cadastro;

-- 5. Paridade linha a linha de composicao JSONB do Transbordo (esperado: 0 divergências)
SELECT
  COUNT(*) FILTER (WHERE n.composicao IS DISTINCT FROM COALESCE(t.composicao, '[]'::jsonb)) AS div_composicao_transbordo,
  COUNT(*) FILTER (WHERE n.volume IS DISTINCT FROM COALESCE(t.volume, 0)) AS div_volume_transbordo,
  COUNT(*) FILTER (WHERE n.status IS DISTINCT FROM COALESCE(t.status, 'No Pátio')) AS div_status_transbordo
FROM public."01_vasilhames" n
FULL OUTER JOIN public.t_vasilhames t ON t.id = n.id
WHERE n.origem = 'TRANSBORDO' OR t.id IS NOT NULL;

-- 6. Paridade de somas de volume da composição Industrialização (esperado: soma igual)
SELECT
  '01_vasilhames.composicao' AS fonte,
  COUNT(*) AS total_parcelas,
  COALESCE(SUM((elem ->> 'volume_atual')::numeric), 0) AS soma_volume_atual,
  COALESCE(SUM((elem ->> 'volume_inicial')::numeric), 0) AS soma_volume_inicial
FROM public."01_vasilhames" v,
     LATERAL jsonb_array_elements(v.composicao) AS elem
WHERE v.origem = 'INDUSTRIALIZACAO'
UNION ALL
SELECT
  'ind_composicao_vasilhame (não-órfãos)' AS fonte,
  COUNT(*) AS total_parcelas,
  COALESCE(SUM(o.volume), 0) AS soma_volume_atual,
  COALESCE(SUM(o.initial_volume), 0) AS soma_volume_inicial
FROM public.ind_composicao_vasilhame o
JOIN public.ind_lista_vasilhames iv ON iv.id = o.container_id;

-- 7. Índices, Triggers e FKs apontando para 01_vasilhames
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = '01_vasilhames'
ORDER BY indexname;

SELECT trigger_name, event_manipulation, action_timing
FROM information_schema.triggers
WHERE event_object_schema = 'public'
  AND event_object_table = '01_vasilhames'
ORDER BY trigger_name;

SELECT conname, conrelid::regclass::text AS tabela_origem, pg_get_constraintdef(oid) AS definicao
FROM pg_constraint
WHERE contype = 'f'
  AND confrelid = 'public."01_vasilhames"'::regclass
ORDER BY conrelid::regclass::text, conname;

-- 8. Verificar se restou alguma função ou view referenciando tabelas legadas
SELECT p.proname AS objeto, 'function' AS tipo
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
  AND pg_get_functiondef(p.oid) ~* '\m(public\.)?(t_vasilhames|ind_lista_vasilhames|ind_composicao_vasilhame)\M'
UNION ALL
SELECT viewname AS objeto, 'view' AS tipo
FROM pg_views
WHERE schemaname = 'public'
  AND definition ~* '(t_vasilhames|ind_lista_vasilhames|ind_composicao_vasilhame)';

-- 9. Verificar publicação no Realtime
SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND tablename IN ('01_vasilhames', 't_vasilhames', 'ind_lista_vasilhames', 'ind_composicao_vasilhame')
ORDER BY tablename;
