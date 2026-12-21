-- Checklist de carregamento: UPDATE do JSONB pesado.
-- REPLICA IDENTITY FULL grava a linha antiga inteira (incluindo checklist_respostas)
-- no WAL a cada save. Com PRIMARY KEY, DEFAULT basta para o Realtime (handlers usam id).
-- Idempotente. Executar no SQL Editor do Supabase.

DO $$
BEGIN
  IF to_regclass('public.t_agendamentos_carregamento') IS NULL THEN
    RAISE NOTICE 't_agendamentos_carregamento inexistente — ignorado';
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_index i
    WHERE i.indrelid = 'public.t_agendamentos_carregamento'::regclass
      AND i.indisprimary
  ) THEN
    ALTER TABLE public.t_agendamentos_carregamento REPLICA IDENTITY DEFAULT;
  ELSE
    RAISE NOTICE 'Sem PRIMARY KEY em t_agendamentos_carregamento; REPLICA IDENTITY mantida.';
  END IF;
END $$;

SELECT pg_notify('pgrst', 'reload schema');
