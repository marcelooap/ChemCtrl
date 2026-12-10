-- =============================================================================
-- 085_validacao_unificada_rollback.sql
-- Rollback seguro da migration 085_validacao_unificada.sql.
-- NÃO remove tabelas nem dados existentes; remove apenas a RPC, índices e
-- colunas adicionadas pela 085.
--
-- NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA.
-- =============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.aprovar_registro_validacao(text, text, text, text, text);

-- 1. 01_estoque_produtos
DROP INDEX IF EXISTS public.idx_01_estoque_produtos_validacao_pendente;
DROP INDEX IF EXISTS public.idx_01_estoque_produtos_transbordo_id;
DROP INDEX IF EXISTS public.idx_01_estoque_produtos_production_id;
DROP INDEX IF EXISTS public.idx_01_estoque_produtos_numero_op;

ALTER TABLE IF EXISTS public."01_estoque_produtos"
  DROP CONSTRAINT IF EXISTS chk_01_estoque_produtos_validacao,
  DROP CONSTRAINT IF EXISTS fk_01_estoque_produtos_transbordo_id,
  DROP COLUMN IF EXISTS validacao_meta,
  DROP COLUMN IF EXISTS transbordo_id,
  DROP COLUMN IF EXISTS production_id,
  DROP COLUMN IF EXISTS numero_op,
  DROP COLUMN IF EXISTS criado_por_nome,
  DROP COLUMN IF EXISTS validado_em,
  DROP COLUMN IF EXISTS validado_por_nome,
  DROP COLUMN IF EXISTS validado_por_id,
  DROP COLUMN IF EXISTS validacao;

-- 2. 01_vasilhames
DROP INDEX IF EXISTS public.idx_01_vasilhames_validacao_pendente;

ALTER TABLE IF EXISTS public."01_vasilhames"
  DROP CONSTRAINT IF EXISTS chk_01_vasilhames_validacao,
  DROP COLUMN IF EXISTS validacao_meta,
  DROP COLUMN IF EXISTS criado_por_nome,
  DROP COLUMN IF EXISTS validado_em,
  DROP COLUMN IF EXISTS validado_por_nome,
  DROP COLUMN IF EXISTS validado_por_id,
  DROP COLUMN IF EXISTS validacao;

-- 3. ind_transbordo_ind
DROP INDEX IF EXISTS public.idx_ind_transbordo_ind_validacao_pendente;

ALTER TABLE IF EXISTS public.ind_transbordo_ind
  DROP CONSTRAINT IF EXISTS chk_ind_transbordo_ind_validacao,
  DROP COLUMN IF EXISTS criado_por_nome,
  DROP COLUMN IF EXISTS validado_em,
  DROP COLUMN IF EXISTS validado_por_nome,
  DROP COLUMN IF EXISTS validado_por_id,
  DROP COLUMN IF EXISTS validacao;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
