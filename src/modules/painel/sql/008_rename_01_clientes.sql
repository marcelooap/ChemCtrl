-- =============================================================================
-- 008_rename_01_clientes.sql
-- Renomeia public.t_clientes -> public."01_clientes", sincroniza todos os
-- clientes já utilizados nas tabelas de Transbordo e Industrialização,
-- atualiza funções/RPCs do schema public e garante publicação no Realtime.
--
-- Idempotente. Aplicar no SQL Editor do Supabase.
-- =============================================================================

BEGIN;

-- 1. Renomear tabela t_clientes -> "01_clientes"
DO $$
BEGIN
  IF to_regclass('public.t_clientes') IS NOT NULL
     AND to_regclass('public."01_clientes"') IS NULL THEN
    ALTER TABLE public.t_clientes RENAME TO "01_clientes";
  END IF;
END $$;

-- 2. Índice para busca case-insensitive por nome
DO $$
BEGIN
  IF to_regclass('public."01_clientes"') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_01_clientes_nome_lower
      ON public."01_clientes" (lower(btrim(nome)));
  END IF;
END $$;

-- 3. Backfill de clientes já cadastrados/utilizados em Transbordo e Industrialização
DO $$
BEGIN
  IF to_regclass('public."01_clientes"') IS NOT NULL THEN
    CREATE TEMP TABLE IF NOT EXISTS _tmp_clientes_backfill (
      nome text NOT NULL
    ) ON COMMIT DROP;

    TRUNCATE _tmp_clientes_backfill;

    IF to_regclass('public."01_cadastro_produtos"') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(cliente_nome)
      FROM public."01_cadastro_produtos"
      WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> '';
    END IF;

    IF to_regclass('public."01_cadastro_tanka"') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(cliente_nome)
      FROM public."01_cadastro_tanka"
      WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> '';
    END IF;

    IF to_regclass('public."01_receitas"') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(client)
      FROM public."01_receitas"
      WHERE client IS NOT NULL AND btrim(client) <> '';
    END IF;

    IF to_regclass('public."01_estoque_produtos"') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(cliente_nome)
      FROM public."01_estoque_produtos"
      WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> '';
    END IF;

    IF to_regclass('public."01_lista_producoes"') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(client)
      FROM public."01_lista_producoes"
      WHERE client IS NOT NULL AND btrim(client) <> '';
    END IF;

    IF to_regclass('public."01_vasilhames"') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(cliente_nome)
      FROM public."01_vasilhames"
      WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> '';
    END IF;

    IF to_regclass('public.t_saidas') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(cliente_nome)
      FROM public.t_saidas
      WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> '';
    END IF;

    IF to_regclass('public.t_transbordos') IS NOT NULL THEN
      INSERT INTO _tmp_clientes_backfill (nome)
      SELECT DISTINCT btrim(cliente_nome)
      FROM public.t_transbordos
      WHERE cliente_nome IS NOT NULL AND btrim(cliente_nome) <> '';
    END IF;

    INSERT INTO public."01_clientes" (nome)
    SELECT DISTINCT ON (lower(btrim(src.nome))) btrim(src.nome)
    FROM _tmp_clientes_backfill src
    WHERE NOT EXISTS (
      SELECT 1
      FROM public."01_clientes" c
      WHERE lower(btrim(c.nome)) = lower(btrim(src.nome))
    )
    ORDER BY lower(btrim(src.nome)), btrim(src.nome);
  END IF;
END $$;

-- 4. Atualizar funções/RPCs do schema public que referenciam t_clientes
DO $$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND pg_get_functiondef(p.oid) ~* '\m(public\.)?t_clientes\M'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;

    v_new := regexp_replace(v_new, '\mpublic\.t_clientes\M', 'public."01_clientes"', 'gi');
    v_new := regexp_replace(v_new, '(\m(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+)t_clientes\M', '\1"01_clientes"', 'gi');

    IF v_new IS DISTINCT FROM v_def THEN
      EXECUTE v_new;
      RAISE NOTICE '008: função atualizada -> %', r.proname;
    END IF;
  END LOOP;
END $$;

-- 5. Garantir publicação no Realtime
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND to_regclass('public."01_clientes"') IS NOT NULL THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_clientes";
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
