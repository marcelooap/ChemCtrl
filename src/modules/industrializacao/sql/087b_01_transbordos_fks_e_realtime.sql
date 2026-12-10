-- =============================================================================
-- 087b_01_transbordos_fks_e_realtime.sql
-- PARTE 2 de 3 — Redirecionamento das FKs dependentes para public."01_transbordos"
-- e inclusão das novas tabelas na publicação supabase_realtime.
--
-- Pré-requisito: 087a_01_transbordos_e_01_expedicao_tabelas_e_dados.sql aplicado.
-- Idempotente: pode ser reexecutado com segurança.
-- Cada tabela é tratada em um único bloco autoverificável; qualquer falha
-- aborta com mensagem explícita (nada fica pela metade).
-- =============================================================================

SET lock_timeout = '10s';

-- 0. Pré-requisitos
DO $$
BEGIN
  IF to_regclass('public."01_transbordos"') IS NULL THEN
    RAISE EXCEPTION '087b: public."01_transbordos" não existe. Execute primeiro o 087a.';
  END IF;
  IF to_regclass('public."01_expedicao"') IS NULL THEN
    RAISE EXCEPTION '087b: public."01_expedicao" não existe. Execute primeiro o 087a.';
  END IF;
END $$;

-- 1. Helper temporário: redireciona a FK <tabela>.transbordo_id para 01_transbordos(id)
CREATE OR REPLACE FUNCTION pg_temp.redirect_transbordo_fk(p_table text, p_constraint text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_rel     regclass := to_regclass(p_table);
  v_legacy  regclass := to_regclass('public.t_transbordos');
  v_con     record;
  v_orphans bigint;
BEGIN
  IF v_rel IS NULL THEN
    RETURN format('%s: tabela inexistente (ignorada)', p_table);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
     WHERE attrelid = v_rel AND attname = 'transbordo_id' AND NOT attisdropped
  ) THEN
    RETURN format('%s: sem coluna transbordo_id (ignorada)', p_table);
  END IF;

  EXECUTE format(
    'SELECT count(*) FROM %s x WHERE x.transbordo_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public."01_transbordos" t WHERE t.id = x.transbordo_id)',
    v_rel
  ) INTO v_orphans;

  IF v_orphans > 0 THEN
    RAISE EXCEPTION '087b: % registros em % referenciam transbordo_id inexistente em 01_transbordos.',
      v_orphans, p_table;
  END IF;

  IF v_legacy IS NOT NULL THEN
    FOR v_con IN
      SELECT conname FROM pg_constraint
       WHERE conrelid = v_rel AND contype = 'f' AND confrelid = v_legacy
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', v_rel, v_con.conname);
    END LOOP;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = v_rel AND conname = p_constraint
  ) THEN
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (transbordo_id)
         REFERENCES public."01_transbordos"(id) ON DELETE SET NULL',
      v_rel, p_constraint
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = v_rel AND conname = p_constraint AND convalidated
  ) THEN
    EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', v_rel, p_constraint);
  END IF;

  RETURN format('%s: FK %s -> 01_transbordos OK', p_table, p_constraint);
END;
$$;

-- 2. Redirecionamento (cada SELECT roda em sua própria transação curta)
SELECT pg_temp.redirect_transbordo_fk('public."01_vasilhames"',       'fk_01_vasilhames_01_transbordos');
SELECT pg_temp.redirect_transbordo_fk('public."01_estoque_produtos"', 'fk_01_estoque_produtos_01_transbordos');
SELECT pg_temp.redirect_transbordo_fk('public.t_filtracoes',          'fk_t_filtracoes_01_transbordos');

-- 3. Publicação supabase_realtime
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = '01_transbordos'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_transbordos";
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = '01_expedicao'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public."01_expedicao";
    END IF;
  END IF;
END $$;

RESET lock_timeout;

SELECT pg_notify('pgrst', 'reload schema');

-- 4. Conferência final (deve listar as 3 FKs apontando para 01_transbordos, todas validadas)
SELECT conrelid::regclass AS tabela,
       conname            AS constraint_fk,
       confrelid::regclass AS referencia,
       convalidated       AS validada
  FROM pg_constraint
 WHERE contype = 'f'
   AND conname IN (
     'fk_01_vasilhames_01_transbordos',
     'fk_01_estoque_produtos_01_transbordos',
     'fk_t_filtracoes_01_transbordos'
   )
 ORDER BY 1;
