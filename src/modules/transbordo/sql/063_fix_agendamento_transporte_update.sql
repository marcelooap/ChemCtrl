-- Transporte do agendamento — o PATCH com retorno de objeto único falha com
-- "Cannot coerce the result to a single JSON object" quando o UPDATE não
-- devolve exatamente 1 linha.
--
-- Causas cobertas aqui:
--   1. Policy de UPDATE diferente da de SELECT (0 linhas, sem erro do Postgres).
--   2. Trigger de updated_at ausente ou substituído.
--   3. PK ausente em id, fazendo o mesmo id aparecer mais de uma vez.
--
-- Idempotente. Executar no SQL Editor do Supabase.

BEGIN;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.t_agendamentos_carregamento
  TO anon, authenticated;

-- Uma única policy FOR ALL. SELECT e UPDATE passam pelo mesmo critério.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 't_agendamentos_carregamento'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.t_agendamentos_carregamento',
      r.policyname
    );
  END LOOP;
END $$;

ALTER TABLE public.t_agendamentos_carregamento ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_session_t_agendamentos_carregamento
  ON public.t_agendamentos_carregamento;

CREATE POLICY rls_session_t_agendamentos_carregamento
  ON public.t_agendamentos_carregamento
  FOR ALL
  TO anon, authenticated
  USING (public.has_valid_app_session())
  WITH CHECK (public.has_valid_app_session());

CREATE OR REPLACE FUNCTION public.t_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS t_agendamentos_carregamento_set_updated_at
  ON public.t_agendamentos_carregamento;

CREATE TRIGGER t_agendamentos_carregamento_set_updated_at
  BEFORE UPDATE ON public.t_agendamentos_carregamento
  FOR EACH ROW
  EXECUTE FUNCTION public.t_set_updated_at();

-- PK só se id ainda não for único. Duplicata existente não pode receber PK
-- sem perder histórico; nesse caso o app atualiza todas as linhas daquele id.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.t_agendamentos_carregamento'::regclass
      AND contype = 'p'
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.t_agendamentos_carregamento
    GROUP BY id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 't_agendamentos_carregamento.id tem duplicatas; PK não criada.';
    RETURN;
  END IF;

  ALTER TABLE public.t_agendamentos_carregamento
    ADD PRIMARY KEY (id);
END $$;

SELECT pg_notify('pgrst', 'reload schema');

COMMIT;
