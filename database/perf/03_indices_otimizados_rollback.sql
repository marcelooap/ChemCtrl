-- =============================================================================
-- ChemCtrl — Rollback da Etapa 8 (`03_indices_otimizados.sql`)
-- =============================================================================
-- Executar fora de transação explícita (DROP INDEX CONCURRENTLY).
-- =============================================================================

DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_estoque_produtos_created_id_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_estoque_produtos_origem_created_id_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_estoque_produtos_origem_cliente;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_estoque_produtos_legacy_mp_id;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_lista_producoes_created_id_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_lista_producoes_status_created_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_01_lista_producoes_status_end_time;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_saidas_painel_nao_cancelado;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_saidas_cliente_created_desc;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_agendamentos_status_data_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_agendamentos_status_data_carreg_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_agendamentos_saida_id;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_transbordos_data_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_transbordos_cliente_data_desc;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_vasilhames_status_fracionado;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_vasilhames_cliente_status;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_material_reservas_status_chave;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_material_reservas_saida_id;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_t_transbordo_validacoes_status_created_desc;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_ind_lista_vasilhames_status_created_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_ind_lista_vasilhames_production_id;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_resultados_cq_created_id_desc;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_resultados_cq_production_id;
