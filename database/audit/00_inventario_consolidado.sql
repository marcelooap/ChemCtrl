-- ============================================================================
-- ChemCtrl — INVENTÁRIO CONSOLIDADO DO BANCO ATUAL (SOMENTE LEITURA)
-- ============================================================================
-- Finalidade:
--   Executar em UMA ÚNICA consulta SELECT todos os 22 blocos de inventário do
--   arquivo database/audit/00_inventario_somente_leitura.sql ([1.01] a [1.21],
--   incluindo [1.09a] e [1.09b]), retornando um resultado tabular único com os
--   dados completos de cada linha em JSONB — pronto para exportação em CSV no
--   SQL Editor do Supabase.
--
-- Garantias de segurança e resiliência:
--   - Exclusivamente SELECT e consultas de catálogo (sem DDL, DML, DCL ou DO).
--   - NÃO cria, altera, exclui ou bloqueia nenhum objeto, dado ou sequence.
--   - Valida no catálogo (pg_class / pg_namespace / pg_attribute) a existência
--     de tabelas e colunas antes de executar cada bloco via pg_catalog.query_to_xml
--     e xmltable. Se um objeto/coluna não existir, apenas o bloco afetado retorna
--     status = 'INDISPONIVEL_OBJETO_AUSENTE', sem interromper o relatório.
--
-- Como executar no SQL Editor do Supabase:
--   1. Cole todo o conteúdo deste arquivo em uma nova aba do SQL Editor.
--   2. Clique em "Run" (ou Ctrl+Enter) — NÃO é necessário selecionar blocos.
--   3. No painel de resultados, clique em "Export" -> "Download CSV" (ou JSON).
-- ============================================================================

WITH
consultas (ordem, secao, titulo, req_tabelas, req_colunas, sql_query) AS (
  VALUES
    (
      1,
      '[1.01]',
      'Tabelas do schema public, proprietários, RLS e FORCE RLS',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q101$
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
      ORDER BY t.tablename
      $q101$
    ),
    (
      2,
      '[1.02]',
      'Contagens estimadas e tamanho físico das tabelas (instantâneo)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q102$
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
      ORDER BY pg_total_relation_size(s.relid) DESC, s.relname
      $q102$
    ),
    (
      3,
      '[1.03]',
      'Colunas, tipos, precisão numérica, escala, defaults e colunas geradas',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q103$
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
      ORDER BY c.table_name, c.ordinal_position
      $q103$
    ),
    (
      4,
      '[1.04]',
      'Chaves primárias (PRIMARY KEY) via pg_constraint (sem duplicidade)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q104$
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
      ORDER BY c.relname
      $q104$
    ),
    (
      5,
      '[1.05]',
      'Chaves estrangeiras (FOREIGN KEY) via pg_constraint (suporta FKs compostas)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q105$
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
      ORDER BY src.relname, con.conname
      $q105$
    ),
    (
      6,
      '[1.06]',
      'Constraints CHECK reais (via pg_constraint; exclui ruído NOT NULL)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q106$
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
      ORDER BY c.relname, con.conname
      $q106$
    ),
    (
      7,
      '[1.07]',
      'Constraints UNIQUE explícitas (ver também [1.08] para índices únicos)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q107$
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
      ORDER BY c.relname, con.conname
      $q107$
    ),
    (
      8,
      '[1.08]',
      'Todos os índices (inclusive índices únicos, parciais, GIN e uso)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q108$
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
      ORDER BY t.relname, ix.indisprimary DESC, ix.indisunique DESC, i.relname
      $q108$
    ),
    (
      9,
      '[1.09a]',
      'Policies RLS ativas no schema public',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q109a$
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
      ORDER BY p.tablename, p.policyname
      $q109a$
    ),
    (
      10,
      '[1.09b]',
      'Diagnóstico de cobertura RLS (USING + WITH CHECK, por comando e modo)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q109b$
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
      ORDER BY diagnostico_rls, t.tablename
      $q109b$
    ),
    (
      11,
      '[1.10]',
      'Funções e Procedures do schema public (assinatura, SD, search_path)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q110$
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
      ORDER BY p.proname, argumentos
      $q110$
    ),
    (
      12,
      '[1.11]',
      'Permissões de execução (EXECUTE) de funções/procedures (PUBLIC/anon/auth)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q111$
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
        CASE
          WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
            THEN has_function_privilege('anon', p.oid, 'EXECUTE')
          ELSE NULL
        END AS anon_exec_efetivo,
        EXISTS (
          SELECT 1
          FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
          JOIN pg_roles r ON r.oid = a.grantee
          WHERE r.rolname = 'anon'
            AND a.privilege_type = 'EXECUTE'
        ) AS anon_grant_direto,
        CASE
          WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
            THEN has_function_privilege('authenticated', p.oid, 'EXECUTE')
          ELSE NULL
        END AS authenticated_exec_efetivo,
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
      ORDER BY p.prosecdef DESC, anon_exec_efetivo DESC NULLS LAST, public_exec DESC, p.proname, argumentos
      $q111$
    ),
    (
      13,
      '[1.12]',
      'GRANTs de tabelas no schema public (PUBLIC / anon / authenticated / service_role)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q112$
      SELECT
        g.table_name AS tabela,
        g.grantee AS role_destinataria,
        string_agg(g.privilege_type, ', ' ORDER BY g.privilege_type) AS privilegios
      FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public'
        AND g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
      GROUP BY g.table_name, g.grantee
      ORDER BY g.table_name, g.grantee
      $q112$
    ),
    (
      14,
      '[1.13]',
      'GRANTs de colunas no schema public (verifica exposição de senha/senha_hash)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q113$
      SELECT
        cp.table_name AS tabela,
        cp.column_name AS coluna,
        cp.grantee AS role_destinataria,
        string_agg(cp.privilege_type, ', ' ORDER BY cp.privilege_type) AS privilegios
      FROM information_schema.column_privileges cp
      WHERE cp.table_schema = 'public'
        AND cp.grantee IN ('PUBLIC', 'anon', 'authenticated')
      GROUP BY cp.table_name, cp.column_name, cp.grantee
      ORDER BY cp.table_name, cp.grantee, cp.column_name
      $q113$
    ),
    (
      15,
      '[1.14]',
      'Views e Materialized Views no schema public',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q114$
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
      ORDER BY tipo, nome
      $q114$
    ),
    (
      16,
      '[1.15]',
      'Triggers ativos no schema public (via pg_trigger, sem duplicar eventos)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q115$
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
      ORDER BY c.relname, tg.tgname
      $q115$
    ),
    (
      17,
      '[1.16]',
      'Sequences no schema public e estado atual (last_value sem incrementar)',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q116$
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
      ORDER BY s.sequencename
      $q116$
    ),
    (
      18,
      '[1.17]',
      'Publicações Realtime (supabase_realtime) e REPLICA IDENTITY',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q117$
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
      ORDER BY pt.tablename
      $q117$
    ),
    (
      19,
      '[1.18]',
      'Storage — Buckets configurados no projeto Supabase',
      ARRAY['storage.buckets']::text[],
      ARRAY[
        'storage.buckets.id',
        'storage.buckets.name',
        'storage.buckets.public',
        'storage.buckets.file_size_limit',
        'storage.buckets.allowed_mime_types',
        'storage.buckets.created_at',
        'storage.buckets.updated_at'
      ]::text[],
      $q118$
      SELECT
        b.id AS bucket_id,
        b.name AS nome,
        b.public AS eh_publico,
        b.file_size_limit AS limite_bytes,
        b.allowed_mime_types AS mime_types_permitidos,
        b.created_at,
        b.updated_at
      FROM storage.buckets b
      ORDER BY b.name
      $q118$
    ),
    (
      20,
      '[1.19]',
      'Storage — Policies RLS em storage.objects e storage.buckets',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q119$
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
      ORDER BY p.tablename, p.policyname
      $q119$
    ),
    (
      21,
      '[1.20]',
      'Dependências relevantes entre objetos no schema public',
      ARRAY[]::text[],
      ARRAY[]::text[],
      $q120$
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
      ORDER BY objeto_referenciado, objeto_dependente
      $q120$
    ),
    (
      22,
      '[1.21]',
      'Distribuição de modulo_origem em t_saidas (compatibilidade legada)',
      ARRAY['public.t_saidas']::text[],
      ARRAY[
        'public.t_saidas.modulo_origem',
        'public.t_saidas.status'
      ]::text[],
      $q121$
      SELECT
        modulo_origem,
        status,
        COUNT(*)::bigint AS total
      FROM public.t_saidas
      GROUP BY modulo_origem, status
      ORDER BY total DESC, modulo_origem, status
      $q121$
    )
),
validacao AS MATERIALIZED (
  SELECT
    c.ordem,
    c.secao,
    c.titulo,
    c.sql_query,
    COALESCE((
      SELECT array_agg(req_t ORDER BY req_t)
      FROM unnest(c.req_tabelas) AS req_t
      WHERE to_regclass(req_t) IS NULL
    ), ARRAY[]::text[]) AS tabelas_ausentes,
    COALESCE((
      SELECT array_agg(req_c ORDER BY req_c)
      FROM unnest(c.req_colunas) AS req_c
      WHERE to_regclass(split_part(req_c, '.', 1) || '.' || split_part(req_c, '.', 2)) IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM pg_attribute a
          JOIN pg_class cl ON cl.oid = a.attrelid
          JOIN pg_namespace ns ON ns.oid = cl.relnamespace
          WHERE ns.nspname = split_part(req_c, '.', 1)
            AND cl.relname = split_part(req_c, '.', 2)
            AND a.attname = split_part(req_c, '.', 3)
            AND a.attnum > 0
            AND NOT a.attisdropped
        )
    ), ARRAY[]::text[]) AS colunas_ausentes
  FROM consultas c
),
executadas AS MATERIALIZED (
  SELECT
    v.ordem,
    v.secao,
    v.titulo,
    v.tabelas_ausentes,
    v.colunas_ausentes,
    (cardinality(v.tabelas_ausentes) = 0 AND cardinality(v.colunas_ausentes) = 0) AS objetos_ok,
    CASE
      WHEN cardinality(v.tabelas_ausentes) = 0 AND cardinality(v.colunas_ausentes) = 0 THEN
        pg_catalog.query_to_xml(
          'SELECT row_number() OVER ()::bigint AS _rn, to_jsonb(_r)::text AS _j FROM (' || v.sql_query || ') AS _r',
          false,
          false,
          ''
        )
      ELSE NULL::xml
    END AS xml_resultado
  FROM validacao v
),
linhas_extraidas AS MATERIALIZED (
  SELECT
    e.ordem,
    x.linha_num,
    x.row_json::jsonb AS dados
  FROM executadas e
  CROSS JOIN LATERAL xmltable(
    '/table/row'
    PASSING e.xml_resultado
    COLUMNS
      linha_num bigint PATH '_rn',
      row_json text PATH '_j'
  ) AS x
  WHERE e.objetos_ok
    AND e.xml_resultado IS NOT NULL
),
contagem_por_secao AS (
  SELECT
    e.ordem,
    COUNT(l.linha_num)::bigint AS total_linhas
  FROM executadas e
  LEFT JOIN linhas_extraidas l ON l.ordem = e.ordem
  GROUP BY e.ordem
)
SELECT
  e.secao,
  e.titulo,
  CASE
    WHEN NOT e.objetos_ok THEN 'INDISPONIVEL_OBJETO_AUSENTE'
    WHEN c.total_linhas = 0 THEN 'OK_SEM_REGISTROS'
    ELSE 'REGISTRO'
  END AS status,
  COALESCE(l.linha_num, 0)::bigint AS linha_num,
  c.total_linhas,
  CASE
    WHEN NOT e.objetos_ok THEN jsonb_build_object(
      'motivo', 'Tabela(s) ou coluna(s) obrigatoria(s) ausente(s) neste banco',
      'tabelas_ausentes', to_jsonb(e.tabelas_ausentes),
      'colunas_ausentes', to_jsonb(e.colunas_ausentes)
    )
    WHEN c.total_linhas = 0 THEN '{}'::jsonb
    ELSE l.dados
  END AS dados
FROM executadas e
JOIN contagem_por_secao c ON c.ordem = e.ordem
LEFT JOIN linhas_extraidas l ON l.ordem = e.ordem
ORDER BY e.ordem, COALESCE(l.linha_num, 0);
