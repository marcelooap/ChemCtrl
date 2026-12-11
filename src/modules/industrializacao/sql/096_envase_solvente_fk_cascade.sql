-- =============================================================================
-- 096_envase_solvente_fk_cascade.sql
-- Ajusta a FK public."01_envase_solvente".id_entrada -> public."01_estoque_produtos"(id)
-- de ON DELETE RESTRICT para ON DELETE CASCADE.
--
-- Motivo: os tanques/vasilhames de destino pertencem à entrada MP GRANEL. Com
-- RESTRICT, excluir a entrada na tela Estoque MP (RawMaterialStock.delete) falha
-- com "violates foreign key constraint" enquanto houver tanques vinculados.
-- Com CASCADE, a exclusão da entrada remove seus tanques na mesma transação.
--
-- A chave continua sendo o id sequencial (bigint) de public."01_estoque_produtos".
-- Idempotente. Executar no SQL Editor do Supabase após autorização.
-- =============================================================================

BEGIN;

ALTER TABLE public."01_envase_solvente"
  DROP CONSTRAINT IF EXISTS fk_01_envase_solvente_id_entrada;

ALTER TABLE public."01_envase_solvente"
  ADD CONSTRAINT fk_01_envase_solvente_id_entrada
  FOREIGN KEY (id_entrada)
  REFERENCES public."01_estoque_produtos"(id)
  ON DELETE CASCADE;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
