-- ============================================================================
-- ChemCtrl — INVENTÁRIO REAL DO BANCO ATUAL (SOMENTE LEITURA)
-- ============================================================================
-- Finalidade:
--   Auditoria estrutural e de segurança do projeto Supabase ATUAL (produção).
--   Contém EXCLUSIVAMENTE comandos SELECT. NÃO cria, altera, exclui ou bloqueia
--   nenhum objeto, dado, permissão, sequence ou política.
--
-- Como executar no SQL Editor do Supabase:
--   O SQL Editor exibe apenas o resultado do último SELECT quando múltiplas
--   consultas são rodadas juntas. Selecione e execute CADA BLOCO [1.xx]
--   individualmente (Ctrl+Enter sobre o bloco selecionado).
-- ============================================================================


-- ============================================================================
-- [1.01] Tabelas do schema public, proprietários, RLS e FORCE RLS
-- ============================================================================
SELECT
  t.tablename AS tabela,
  t.tableowner AS proprietario,
  t.hasindexes AS tem_indices,
  t.hastriggers AS tem_triggers,
  t.rowsecurity AS rls_ativo,
  c.relforcerowsecurity AS force_rls,
  obj_description(c.oid, 'pg_class') AS comentario
FROM pg_tables t
JOIN pg_namespace n
  ON n.nspname = t.schemaname
JOIN pg_class c
  ON c.relname = t.tablename
  AND c.relnamespace = n.oid
WHERE t.schemaname = 'public'
ORDER BY t.tablename;


-- ============================================================================
-- [1.02] Contagens estimadas e tamanho físico das tabelas (instantâneo)
-- ============================================================================
SELECT
  s.relname AS tabela,
  s.n_live_tup AS registros_estimados,
  s.n_dead_tup AS tuplas_mortas,
  s.last_analyze,
  s.last_autoanalyze,
  pg_size_pretty(pg_total_relation_size(s.relid)) AS tamanho_total,
  pg_size_pretty(pg_relation_size(s.relid)) AS tamanho_dados,
  pg_size_pretty(pg_indexes_size(s.relid)) AS tamanho_indices
FROM pg_stat_user_tables s
WHERE s.schemaname = 'public'
ORDER BY pg_total_relation_size(s.relid) DESC, s.relname;


-- ============================================================================
-- [1.03] Colunas, tipos, precisão numérica, escala, defaults e colunas geradas
-- ============================================================================
SELECT
  c.table_name AS tabela,
  c.ordinal_position AS pos,
  c.column_name AS coluna,
  c.data_type AS tipo_sql,
  c.udt_name AS tipo_pg,
  c.character_maximum_length AS tam_max_texto,
  c.numeric_precision AS precisao_num,
  c.numeric_scale AS escala_num,
  c.is_nullable AS permite_nulo,
  c.column_default AS valor_padrao,
  c.is_identity AS eh_identity,
  c.is_generated AS eh_gerada,
  c.generation_expression AS expressao_gerada
FROM information_schema.columns c
JOIN information_schema.tables t
  ON t.table_schema = c.table_schema
  AND t.table_name = c.table_name
WHERE c.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
ORDER BY c.table_name, c.ordinal_position;


-- ============================================================================
-- [1.04] Chaves primárias (PRIMARY KEY) via pg_constraint (sem duplicidade)
-- ============================================================================
SELECT
  c.relname AS tabela,
  con.conname AS constraint_pk,
  string_agg(a.attname, ', ' ORDER BY u.ord) AS colunas_pk,
  string_agg(format_type(a.atttypid, a.atttypmod), ', ' ORDER BY u.ord) AS tipos_pk
FROM pg_constraint con
JOIN pg_class c
  ON c.oid = con.conrelid
JOIN pg_namespace n
  ON n.oid = c.relnamespace
JOIN unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
  ON true
JOIN pg_attribute a
  ON a.attrelid = c.oid
  AND a.attnum = u.attnum
WHERE n.nspname = 'public'
  AND con.contype = 'p'
GROUP BY c.relname, con.conname
ORDER BY c.relname;


-- ============================================================================
-- [1.05] Chaves estrangeiras (FOREIGN KEY) via pg_constraint (suporta FKs compostas)
-- ============================================================================
SELECT
  src.relname AS tabela_origem,
  string_agg(a_src.attname, ', ' ORDER BY u.ord) AS colunas_origem,
  dst.relname AS tabela_destino,
  string_agg(a_dst.attname, ', ' ORDER BY u.ord) AS colunas_destino,
  CASE con.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE con.confdeltype::text
  END AS on_delete,
  CASE con.confupdtype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE con.confupdtype::text
  END AS on_update,
  con.conname AS constraint_fk,
  con.convalidated AS validada
FROM pg_constraint con
JOIN pg_class src
  ON src.oid = con.conrelid
JOIN pg_namespace n_src
  ON n_src.oid = src.relnamespace
JOIN pg_class dst
  ON dst.oid = con.confrelid
JOIN unnest(con.conkey, con.confkey) WITH ORDINALITY AS u(src_attnum, dst_attnum, ord)
  ON true
JOIN pg_attribute a_src
  ON a_src.attrelid = src.oid
  AND a_src.attnum = u.src_attnum
JOIN pg_attribute a_dst
  ON a_dst.attrelid = dst.oid
  AND a_dst.attnum = u.dst_attnum
WHERE n_src.nspname = 'public'
  AND con.contype = 'f'
GROUP BY src.relname, dst.relname, con.confdeltype, con.confupdtype, con.conname, con.convalidated
ORDER BY src.relname, con.conname;


-- ============================================================================
-- [1.06] Constraints CHECK reais (via pg_constraint; exclui ruído NOT NULL)
-- ============================================================================
SELECT
  c.relname AS tabela,
  con.conname AS constraint_check,
  pg_get_constraintdef(con.oid) AS definicao,
  con.convalidated AS validada
FROM pg_constraint con
JOIN pg_class c
  ON c.oid = con.conrelid
JOIN pg_namespace n
  ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND con.contype = 'c'
ORDER BY c.relname, con.conname;


-- ============================================================================
-- [1.07] Constraints UNIQUE explícitas (ver também [1.08] para índices únicos)
-- ============================================================================
SELECT
  c.relname AS tabela,
  con.conname AS constraint_unique,
  string_agg(a.attname, ', ' ORDER BY u.ord) AS colunas,
  pg_get_constraintdef(con.oid) AS definicao
FROM pg_constraint con
JOIN pg_class c
  ON c.oid = con.conrelid
JOIN pg_namespace n
  ON n.oid = c.relnamespace
JOIN unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
  ON true
JOIN pg_attribute a
  ON a.attrelid = c.oid
  AND a.attnum = u.attnum
WHERE n.nspname = 'public'
  AND con.contype = 'u'
GROUP BY c.relname, con.conname, con.oid
ORDER BY c.relname, con.conname;


-- ============================================================================
-- [1.08] Todos os índices (inclusive índices únicos, parciais, GIN e uso)
-- ============================================================================
SELECT
  t.relname AS tabela,
  i.relname AS indice,
  ix.indisprimary AS eh_pk,
  ix.indisunique AS eh_unico,
  ix.indisvalid AS valido,
  (ix.indpred IS NOT NULL) AS eh_parcial,
  COALESCE(st.idx_scan, 0) AS qtd_scans,
  pg_size_pretty(pg_relation_size(i.oid)) AS tamanho,
  pg_get_indexdef(i.oid) AS definicao
FROM pg_index ix
JOIN pg_class t
  ON t.oid = ix.indrelid
JOIN pg_class i
  ON i.oid = ix.indexrelid
JOIN pg_namespace n
  ON n.oid = t.relnamespace
LEFT JOIN pg_stat_user_indexes st
  ON st.indexrelid = i.oid
WHERE n.nspname = 'public'
ORDER BY t.relname, ix.indisprimary DESC, ix.indisunique DESC, i.relname;


-- ============================================================================
-- [1.09a] Policies RLS ativas no schema public
-- ============================================================================
SELECT
  p.tablename AS tabela,
  p.policyname AS policy,
  p.permissive AS modo,
  p.roles,
  p.cmd AS comando,
  p.qual AS using_expr,
  p.with_check AS with_check_expr
FROM pg_policies p
WHERE p.schemaname = 'public'
ORDER BY p.tablename, p.policyname;


-- ============================================================================
-- [1.09b] Diagnóstico de cobertura RLS (USING + WITH CHECK, por comando e modo)
-- ============================================================================
-- Classifica apenas policies PERMISSIVE voltadas a anon/public; policies
-- RESTRICTIVE nunca concedem acesso isoladamente (apenas restringem).
-- Em PostgreSQL, para UPDATE/ALL com WITH CHECK NULL, USING também atua como
-- WITH CHECK.
WITH pol_avaliadas AS (
  SELECT
    p.schemaname,
    p.tablename,
    p.policyname,
    p.permissive,
    p.cmd,
    ('anon' = ANY(p.roles) OR 'public' = ANY(p.roles)) AS atinge_anon_ou_public,
    (
      btrim(regexp_replace(COALESCE(p.qual, ''), '[()\s]', '', 'g')) = 'true'
    ) AS using_true,
    (
      btrim(regexp_replace(COALESCE(p.with_check, ''), '[()\s]', '', 'g')) = 'true'
    ) AS with_check_true,
    (p.with_check IS NULL) AS with_check_nulo
  FROM pg_policies p
  WHERE p.schemaname = 'public'
),
pol_abertas AS (
  SELECT
    pa.*,
    (
      pa.permissive = 'PERMISSIVE'
      AND pa.atinge_anon_ou_public
      AND (
        (pa.cmd IN ('ALL', 'SELECT', 'UPDATE', 'DELETE') AND pa.using_true)
        OR (pa.cmd IN ('ALL', 'INSERT', 'UPDATE') AND pa.with_check_true)
        OR (pa.cmd IN ('ALL', 'UPDATE') AND pa.with_check_nulo AND pa.using_true)
      )
    ) AS permissiva_aberta_anon
  FROM pol_avaliadas pa
)
SELECT
  t.tablename AS tabela,
  t.rowsecurity AS rls_ativo,
  COUNT(pa.policyname) FILTER (WHERE pa.permissive = 'PERMISSIVE') AS qtd_policies_permissive,
  COUNT(pa.policyname) FILTER (WHERE pa.permissive = 'RESTRICTIVE') AS qtd_policies_restrictive,
  COALESCE(
    string_agg(
      DISTINCT format(
        '%s (%s%s)',
        pa.cmd,
        CASE WHEN pa.using_true THEN 'USING=true' ELSE '' END,
        CASE
          WHEN pa.with_check_true THEN CASE WHEN pa.using_true THEN '+WITH_CHECK=true' ELSE 'WITH_CHECK=true' END
          WHEN pa.with_check_nulo AND pa.using_true AND pa.cmd IN ('ALL', 'UPDATE') THEN '+WITH_CHECK=herda_USING'
          ELSE ''
        END
      ),
      ', '
    ) FILTER (WHERE pa.permissiva_aberta_anon),
    ''
  ) AS comandos_abertos_anon,
  CASE
    WHEN NOT t.rowsecurity THEN 'ALERTA: RLS DESATIVADO'
    WHEN COUNT(pa.policyname) = 0 THEN 'RLS ATIVO SEM POLICIES (DENY-ALL para anon/auth)'
    WHEN COUNT(pa.policyname) FILTER (WHERE pa.permissive = 'PERMISSIVE') = 0
      THEN 'RLS ATIVO SOMENTE COM POLICIES RESTRICTIVE (DENY-ALL efetivo)'
    WHEN bool_or(pa.permissiva_aberta_anon)
      AND COUNT(pa.policyname) FILTER (WHERE pa.permissive = 'RESTRICTIVE') > 0
      THEN 'ATENCAO: POLICY PERMISSIVA PARA ANON (MITIGADA POR RESTRICTIVE — VERIFICAR)'
    WHEN bool_or(pa.permissiva_aberta_anon)
      THEN 'ATENCAO: POLICY PERMISSIVA ABERTA PARA ANON'
    ELSE 'OK / COM POLICIES RESTRITIVAS'
  END AS diagnostico_rls
FROM pg_tables t
LEFT JOIN pol_abertas pa
  ON pa.schemaname = t.schemaname
  AND pa.tablename = t.tablename
WHERE t.schemaname = 'public'
GROUP BY t.tablename, t.rowsecurity
ORDER BY diagnostico_rls, t.tablename;


-- ============================================================================
-- [1.10] Funções e Procedures do schema public (assinatura, SD, search_path)
-- ============================================================================
SELECT
  p.proname AS nome,
  CASE p.prokind
    WHEN 'f' THEN 'FUNCTION'
    WHEN 'p' THEN 'PROCEDURE'
    WHEN 'a' THEN 'AGGREGATE'
    WHEN 'w' THEN 'WINDOW'
    ELSE p.prokind::text
  END AS tipo,
  pg_get_function_identity_arguments(p.oid) AS argumentos,
  CASE WHEN p.prokind = 'p' THEN NULL ELSE pg_get_function_result(p.oid) END AS retorno,
  p.prosecdef AS security_definer,
  CASE p.provolatile
    WHEN 'i' THEN 'IMMUTABLE'
    WHEN 's' THEN 'STABLE'
    WHEN 'v' THEN 'VOLATILE'
  END AS volatilidade,
  p.proconfig AS configuracoes_funcao
FROM pg_proc p
JOIN pg_namespace n
  ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
ORDER BY p.proname, argumentos;


-- ============================================================================
-- [1.11] Permissões de execução (EXECUTE) de funções/procedures (PUBLIC/anon/auth)
-- ============================================================================
-- Em PostgreSQL, PUBLIC não é uma role comum (grantee = 0 em aclexplode).
-- Quando p.proacl IS NULL, a ACL padrão de funções/procedures concede EXECUTE
-- a PUBLIC (o que é herdado por anon e authenticated).
SELECT
  p.proname AS nome,
  CASE p.prokind WHEN 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END AS tipo,
  pg_get_function_identity_arguments(p.oid) AS argumentos,
  p.prosecdef AS security_definer,
  (p.proacl IS NULL) AS usa_acl_padrao_public,
  (
    p.proacl IS NULL
    OR EXISTS (
      SELECT 1
      FROM aclexplode(p.proacl) a
      WHERE a.grantee = 0
        AND a.privilege_type = 'EXECUTE'
    )
  ) AS public_exec,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec_efetivo,
  EXISTS (
    SELECT 1
    FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
    JOIN pg_roles r ON r.oid = a.grantee
    WHERE r.rolname = 'anon'
      AND a.privilege_type = 'EXECUTE'
  ) AS anon_grant_direto,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_exec_efetivo,
  EXISTS (
    SELECT 1
    FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
    JOIN pg_roles r ON r.oid = a.grantee
    WHERE r.rolname = 'authenticated'
      AND a.privilege_type = 'EXECUTE'
  ) AS authenticated_grant_direto,
  p.proacl::text AS acl_bruta
FROM pg_proc p
JOIN pg_namespace n
  ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
ORDER BY p.prosecdef DESC, anon_exec_efetivo DESC, public_exec DESC, p.proname, argumentos;


-- ============================================================================
-- [1.12] GRANTs de tabelas no schema public (PUBLIC / anon / authenticated / service_role)
-- ============================================================================
SELECT
  g.table_name AS tabela,
  g.grantee AS role_destinataria,
  string_agg(g.privilege_type, ', ' ORDER BY g.privilege_type) AS privilegios
FROM information_schema.role_table_grants g
WHERE g.table_schema = 'public'
  AND g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY g.table_name, g.grantee
ORDER BY g.table_name, g.grantee;


-- ============================================================================
-- [1.13] GRANTs de colunas no schema public (verifica exposição de senha/senha_hash)
-- ============================================================================
SELECT
  cp.table_name AS tabela,
  cp.column_name AS coluna,
  cp.grantee AS role_destinataria,
  string_agg(cp.privilege_type, ', ' ORDER BY cp.privilege_type) AS privilegios
FROM information_schema.column_privileges cp
WHERE cp.table_schema = 'public'
  AND cp.grantee IN ('PUBLIC', 'anon', 'authenticated')
GROUP BY cp.table_name, cp.column_name, cp.grantee
ORDER BY cp.table_name, cp.grantee, cp.column_name;


-- ============================================================================
-- [1.14] Views e Materialized Views no schema public
-- ============================================================================
SELECT
  'VIEW' AS tipo,
  v.viewname AS nome,
  v.viewowner AS proprietario,
  v.definition AS definicao
FROM pg_views v
WHERE v.schemaname = 'public'
UNION ALL
SELECT
  'MATERIALIZED VIEW' AS tipo,
  mv.matviewname AS nome,
  mv.matviewowner AS proprietario,
  mv.definition AS definicao
FROM pg_matviews mv
WHERE mv.schemaname = 'public'
ORDER BY tipo, nome;


-- ============================================================================
-- [1.15] Triggers ativos no schema public (via pg_trigger, sem duplicar eventos)
-- ============================================================================
SELECT
  c.relname AS tabela,
  tg.tgname AS trigger_nome,
  CASE tg.tgenabled
    WHEN 'O' THEN 'ENABLED'
    WHEN 'D' THEN 'DISABLED'
    WHEN 'R' THEN 'REPLICA'
    WHEN 'A' THEN 'ALWAYS'
    ELSE tg.tgenabled::text
  END AS estado,
  p.proname AS funcao_chamada,
  pg_get_triggerdef(tg.oid) AS definicao
FROM pg_trigger tg
JOIN pg_class c
  ON c.oid = tg.tgrelid
JOIN pg_namespace n
  ON n.oid = c.relnamespace
JOIN pg_proc p
  ON p.oid = tg.tgfoid
WHERE n.nspname = 'public'
  AND NOT tg.tgisinternal
ORDER BY c.relname, tg.tgname;


-- ============================================================================
-- [1.16] Sequences no schema public e estado atual (last_value sem incrementar)
-- ============================================================================
SELECT
  s.sequencename AS sequence_nome,
  s.sequenceowner AS proprietario,
  s.data_type AS tipo,
  s.start_value,
  s.min_value,
  s.max_value,
  s.increment_by,
  s.cycle,
  s.last_value AS ultimo_valor_emitido
FROM pg_sequences s
WHERE s.schemaname = 'public'
ORDER BY s.sequencename;


-- ============================================================================
-- [1.17] Publicações Realtime (supabase_realtime) e REPLICA IDENTITY
-- ============================================================================
SELECT
  pt.pubname AS publicacao,
  pt.tablename AS tabela,
  CASE c.relreplident
    WHEN 'd' THEN 'DEFAULT (PK)'
    WHEN 'n' THEN 'NOTHING'
    WHEN 'f' THEN 'FULL'
    WHEN 'i' THEN 'INDEX'
    ELSE c.relreplident::text
  END AS replica_identity
FROM pg_publication_tables pt
JOIN pg_namespace n
  ON n.nspname = pt.schemaname
JOIN pg_class c
  ON c.relname = pt.tablename
  AND c.relnamespace = n.oid
WHERE pt.pubname = 'supabase_realtime'
ORDER BY pt.tablename;


-- ============================================================================
-- [1.18] Storage — Buckets configurados no projeto Supabase
-- ============================================================================
SELECT
  b.id AS bucket_id,
  b.name AS nome,
  b.public AS eh_publico,
  b.file_size_limit AS limite_bytes,
  b.allowed_mime_types AS mime_types_permitidos,
  b.created_at,
  b.updated_at
FROM storage.buckets b
ORDER BY b.name;


-- ============================================================================
-- [1.19] Storage — Policies RLS em storage.objects e storage.buckets
-- ============================================================================
SELECT
  p.tablename AS tabela_storage,
  p.policyname AS policy,
  p.permissive AS modo,
  p.roles,
  p.cmd AS comando,
  p.qual AS using_expr,
  p.with_check AS with_check_expr
FROM pg_policies p
WHERE p.schemaname = 'storage'
ORDER BY p.tablename, p.policyname;


-- ============================================================================
-- [1.20] Dependências relevantes entre objetos no schema public
-- ============================================================================
SELECT DISTINCT
  d.deptype AS tipo_dependencia,
  dep.type AS dependente_tipo,
  dep.identity AS objeto_dependente,
  ref.type AS referenciado_tipo,
  ref.identity AS objeto_referenciado
FROM pg_depend d
CROSS JOIN LATERAL pg_identify_object(d.classid, d.objid, d.objsubid) AS dep
CROSS JOIN LATERAL pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid) AS ref
WHERE d.deptype IN ('n', 'a')
  AND (dep.schema = 'public' OR ref.schema = 'public')
  AND d.classid IN (
    'pg_class'::regclass,
    'pg_rewrite'::regclass,
    'pg_trigger'::regclass,
    'pg_constraint'::regclass,
    'pg_attrdef'::regclass,
    'pg_proc'::regclass
  )
  AND d.refclassid IN (
    'pg_class'::regclass,
    'pg_proc'::regclass
  )
ORDER BY objeto_referenciado, objeto_dependente;


-- ============================================================================
-- [1.21] Distribuição de modulo_origem em t_saidas (compatibilidade legada)
-- ============================================================================
SELECT
  modulo_origem,
  status,
  COUNT(*)::bigint AS total
FROM t_saidas
GROUP BY modulo_origem, status
ORDER BY total DESC, modulo_origem, status;
