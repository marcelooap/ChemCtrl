-- =============================================================================
-- 085_validacao_unificada_auditoria.sql
-- Auditoria SOMENTE LEITURA das tabelas legadas de validação antes da migração:
--   - public.ind_validacoes
--   - public.t_transbordo_validacoes
-- E diagnóstico das tabelas centrais alvo:
--   - public."01_estoque_produtos"
--   - public."01_vasilhames"
--   - public.ind_transbordo_ind
--
-- Seguro para execução no SQL Editor do Supabase (apenas SELECTs).
-- =============================================================================

-- 1. Resumo quantitativo de ind_validacoes (se existir)
SELECT
  'ind_validacoes' AS tabela,
  status,
  tipo,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE validado_por_id IS NOT NULL) AS com_validado_por,
  COUNT(*) FILTER (WHERE validado_em IS NOT NULL) AS com_validado_em,
  MIN(created_date) AS primeiro_registro,
  MAX(created_date) AS ultimo_registro
FROM public.ind_validacoes
GROUP BY status, tipo
ORDER BY status, tipo;

-- 2. Resumo quantitativo de t_transbordo_validacoes (se existir)
SELECT
  't_transbordo_validacoes' AS tabela,
  status,
  tipo,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE validado_por_id IS NOT NULL) AS com_validado_por,
  COUNT(*) FILTER (WHERE validado_em IS NOT NULL) AS com_validado_em,
  MIN(created_at) AS primeiro_registro,
  MAX(created_at) AS ultimo_registro
FROM public.t_transbordo_validacoes
GROUP BY status, tipo
ORDER BY status, tipo;

-- 3. Pendências abertas em ind_validacoes (exigem tratamento antes de descontinuar)
SELECT
  id,
  numero,
  tipo,
  status,
  data,
  cliente_nome,
  produto_codigo,
  produto_nome,
  lote,
  quantidade,
  unidade_medida,
  origem_tipo,
  criado_por_nome,
  created_date
FROM public.ind_validacoes
WHERE status <> 'validado'
ORDER BY created_date DESC;

-- 4. Pendências abertas em t_transbordo_validacoes (exigem tratamento antes de descontinuar)
SELECT
  id,
  numero,
  tipo,
  status,
  data,
  cliente_nome,
  produto_codigo,
  produto_nome,
  lote,
  quantidade,
  unidade_medida,
  origem_tipo,
  criado_por_nome,
  created_at
FROM public.t_transbordo_validacoes
WHERE status <> 'validado'
ORDER BY created_at DESC;

-- 5. Dependências (FKs, views, triggers e funções) que referenciam as tabelas legadas
SELECT
  'constraint' AS tipo_dependencia,
  conrelid::regclass::text AS objeto,
  conname AS nome,
  pg_get_constraintdef(oid) AS definicao
FROM pg_constraint
WHERE confrelid IN (
  to_regclass('public.ind_validacoes'),
  to_regclass('public.t_transbordo_validacoes')
)
UNION ALL
SELECT
  'function' AS tipo_dependencia,
  n.nspname || '.' || p.proname AS objeto,
  p.proname AS nome,
  'Referencia tabela legada' AS definicao
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
  AND (
    pg_get_functiondef(p.oid) ~* '\mind_validacoes\M'
    OR pg_get_functiondef(p.oid) ~* '\mt_transbordo_validacoes\M'
  )
UNION ALL
SELECT
  'view' AS tipo_dependencia,
  schemaname || '.' || viewname AS objeto,
  viewname AS nome,
  'Referencia tabela legada' AS definicao
FROM pg_views
WHERE schemaname = 'public'
  AND (
    definition ~* '\mind_validacoes\M'
    OR definition ~* '\mt_transbordo_validacoes\M'
  );

-- 6. Verificar estado atual das colunas nas tabelas centrais
SELECT
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('01_estoque_produtos', '01_vasilhames', 'ind_transbordo_ind')
  AND column_name IN (
    'validacao',
    'validado_por_id',
    'validado_por_nome',
    'validado_em',
    'criado_por_nome',
    'numero_op',
    'production_id',
    'transbordo_id',
    'validacao_meta'
  )
ORDER BY table_name, column_name;
