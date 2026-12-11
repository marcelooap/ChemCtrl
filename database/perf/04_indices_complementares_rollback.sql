-- Rollback de 04_indices_complementares_sql_editor.sql (seguro: apenas remove índices de performance).
DROP INDEX IF EXISTS public.idx_01_vasilhames_composicao_gin;
DROP INDEX IF EXISTS public.idx_t_agendamentos_status_saida_id;
