-- ============================================================================
-- Painel — Realtime nas tabelas ChemFlow/Ind consumidas pelo hub
-- Garante REPLICA IDENTITY FULL + inclusão na publication supabase_realtime.
-- Idempotente. Executar no SQL Editor do Supabase.
-- ============================================================================

DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    't_transbordos',
    't_vasilhames',
    't_material_reservas',
    't_agendamentos_carregamento',
    '01_clientes',
    't_saidas',
    't_saida_leituras',
    't_transbordo_validacoes',
    't_validacao_leituras',
    'cadastro_tanka',
    'cadastro_produtos',
    'estoque_produtos',
    'ind_validacoes'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass(format('public.%I', t)) IS NULL THEN
      RAISE NOTICE 'Tabela % inexistente — ignorada', t;
      CONTINUE;
    END IF;

    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
    EXCEPTION
      WHEN undefined_table THEN
        RAISE NOTICE 'REPLICA IDENTITY: % ausente', t;
      WHEN insufficient_privilege THEN
        RAISE NOTICE 'REPLICA IDENTITY: sem privilégio em %', t;
    END;

    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION
      WHEN duplicate_object THEN
        NULL;
      WHEN undefined_object THEN
        RAISE NOTICE 'Publication supabase_realtime inexistente — criar no Dashboard';
      WHEN undefined_table THEN
        RAISE NOTICE 'ADD TABLE: % ausente', t;
      WHEN insufficient_privilege THEN
        RAISE NOTICE 'ADD TABLE: sem privilégio em %', t;
    END;
  END LOOP;
END $$;

SELECT pg_notify('pgrst', 'reload schema');
