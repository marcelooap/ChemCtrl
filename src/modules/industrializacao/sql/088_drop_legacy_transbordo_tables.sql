-- =============================================================================
-- 088_drop_legacy_transbordo_tables.sql
-- Exclusão física das tabelas legadas de transbordo:
--   - public.t_transbordos
--   - public.ind_transbordo_ind
--
-- ATENÇÃO — NÃO EXECUTAR enquanto a branch main (produção) usar essas tabelas.
-- Executar somente depois de:
--   1) main-teste publicado em produção (nenhum sistema gravando nas tabelas legadas);
--   2) 087e reexecutado após a virada e validação 087 com todas as linhas ok = true;
--   3) backup (export CSV) de t_transbordos e ind_transbordo_ind guardado;
--   4) autorização explícita.
--
-- Após este script, 087_01_transbordos_e_01_expedicao_rollback.sql deixa de
-- funcionar (depende das tabelas legadas).
--
-- Trava: o script só roda se a linha abaixo for alterada de 'NAO' para 'SIM'.
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL chemctrl.confirmo_exclusao_transbordos_legados = 'NAO';

DO $$
DECLARE
  v_faltando_tb   integer;
  v_divergente_tb integer;
  v_faltando_ind  integer;
  v_fks           text;
  v_funcoes       text;
BEGIN
  IF current_setting('chemctrl.confirmo_exclusao_transbordos_legados', true) IS DISTINCT FROM 'SIM' THEN
    RAISE EXCEPTION '088: exclusão não confirmada. Altere a linha SET LOCAL chemctrl.confirmo_exclusao_transbordos_legados para ''SIM''.';
  END IF;

  IF to_regclass('public.t_transbordos') IS NULL AND to_regclass('public.ind_transbordo_ind') IS NULL THEN
    RAISE EXCEPTION '088: tabelas legadas já foram excluídas.';
  END IF;

  IF to_regclass('public."01_transbordos"') IS NULL OR to_regclass('public."01_expedicao"') IS NULL THEN
    RAISE EXCEPTION '088: tabelas novas não existem. Migração 087 não aplicada.';
  END IF;

  -- 1. Todo registro de t_transbordos existe e está igual em 01_transbordos
  IF to_regclass('public.t_transbordos') IS NOT NULL THEN
    SELECT count(*) INTO v_faltando_tb
      FROM public.t_transbordos t
     WHERE NOT EXISTS (
       SELECT 1 FROM public."01_transbordos" n
        WHERE n.id::text = t.id::text AND n.origem_modulo = 'TRANSBORDO'
     );

    IF v_faltando_tb > 0 THEN
      RAISE EXCEPTION '088: % registros de t_transbordos não estão em 01_transbordos. Rode o 087e.', v_faltando_tb;
    END IF;

    SELECT count(*) INTO v_divergente_tb
      FROM public.t_transbordos t
      JOIN public."01_transbordos" n ON n.id::text = t.id::text
     WHERE n.massa_total IS DISTINCT FROM COALESCE(NULLIF(replace(btrim(t.massa_total::text), ',', '.'), '')::numeric, 0)
        OR n.volume_total IS DISTINCT FROM COALESCE(NULLIF(replace(btrim(t.volume_total::text), ',', '.'), '')::numeric, 0)
        OR n.operador_usuario_id IS DISTINCT FROM NULLIF(btrim(t.operador_usuario_id::text), '');

    IF v_divergente_tb > 0 THEN
      RAISE EXCEPTION '088: % registros de t_transbordos diferentes de 01_transbordos (massa, volume ou operador). Rode o 087e.', v_divergente_tb;
    END IF;
  END IF;

  -- 2. Todo registro de ind_transbordo_ind virou transbordo ou expedição
  IF to_regclass('public.ind_transbordo_ind') IS NOT NULL THEN
    SELECT count(*) INTO v_faltando_ind
      FROM public.ind_transbordo_ind i
     WHERE NOT EXISTS (
             SELECT 1 FROM public."01_transbordos" n
              WHERE n.id::text = i.id::text AND n.origem_modulo = 'INDUSTRIALIZACAO'
           )
       AND NOT EXISTS (
             SELECT 1 FROM public."01_expedicao" e
              WHERE e.id::text = i.id::text OR e.transbordo_id::text = i.id::text
           );

    IF v_faltando_ind > 0 THEN
      RAISE EXCEPTION '088: % registros de ind_transbordo_ind não estão em 01_transbordos nem em 01_expedicao.', v_faltando_ind;
    END IF;
  END IF;

  -- 3. Nenhuma FK de outra tabela aponta para as legadas
  SELECT string_agg(conrelid::regclass::text || '.' || conname, ', ')
    INTO v_fks
    FROM pg_constraint
   WHERE contype = 'f'
     AND confrelid IN (
       SELECT oid FROM pg_class
        WHERE oid IN (to_regclass('public.t_transbordos'), to_regclass('public.ind_transbordo_ind'))
     )
     AND conrelid NOT IN (
       SELECT oid FROM pg_class
        WHERE oid IN (to_regclass('public.t_transbordos'), to_regclass('public.ind_transbordo_ind'))
     );

  IF v_fks IS NOT NULL THEN
    RAISE EXCEPTION '088: FKs ainda apontam para as tabelas legadas: %. Rode o 087b.', v_fks;
  END IF;

  -- 4. Nenhuma função do banco (exceto triggers das próprias legadas) usa as tabelas
  SELECT string_agg(DISTINCT p.proname, ', ')
    INTO v_funcoes
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prokind = 'f'
     AND pg_get_functiondef(p.oid) ~* '(t_transbordos|ind_transbordo_ind)'
     AND NOT EXISTS (
       SELECT 1 FROM pg_trigger tg
        WHERE tg.tgfoid = p.oid
          AND tg.tgrelid IN (
            SELECT oid FROM pg_class
             WHERE oid IN (to_regclass('public.t_transbordos'), to_regclass('public.ind_transbordo_ind'))
          )
     );

  IF v_funcoes IS NOT NULL THEN
    RAISE EXCEPTION '088: funções do banco ainda usam as tabelas legadas: %. Atualize-as antes de excluir.', v_funcoes;
  END IF;
END $$;

-- Funções de trigger usadas apenas pelas tabelas legadas (ficariam órfãs)
CREATE TEMP TABLE _tmp_088_trigger_fns ON COMMIT DROP AS
SELECT DISTINCT tg.tgfoid AS fn_oid, tg.tgfoid::regprocedure::text AS assinatura
  FROM pg_trigger tg
 WHERE NOT tg.tgisinternal
   AND tg.tgrelid IN (
     SELECT oid FROM pg_class
      WHERE oid IN (to_regclass('public.t_transbordos'), to_regclass('public.ind_transbordo_ind'))
   )
   AND NOT EXISTS (
     SELECT 1 FROM pg_trigger o
      WHERE o.tgfoid = tg.tgfoid
        AND o.tgrelid NOT IN (
          SELECT oid FROM pg_class
           WHERE oid IN (to_regclass('public.t_transbordos'), to_regclass('public.ind_transbordo_ind'))
        )
   );

-- RESTRICT: aborta se houver views ou outros objetos dependentes
DROP TABLE IF EXISTS public.t_transbordos RESTRICT;
DROP TABLE IF EXISTS public.ind_transbordo_ind RESTRICT;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT assinatura FROM _tmp_088_trigger_fns LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s RESTRICT', r.assinatura);
  END LOOP;
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;

SELECT
  to_regclass('public.t_transbordos') IS NULL       AS t_transbordos_excluida,
  to_regclass('public.ind_transbordo_ind') IS NULL  AS ind_transbordo_ind_excluida,
  (SELECT count(*) FROM public."01_transbordos")    AS total_01_transbordos,
  (SELECT count(*) FROM public."01_expedicao")      AS total_01_expedicao;
