-- =============================================================================
-- PROPOSTA (NÃO APLICADA AUTOMATICAMENTE)
-- Migration: registrar módulo Filtração em perfil_modulos / permissoes
-- =============================================================================
-- Pré-requisito: revisar e autorizar explicitamente antes de executar no Supabase.
--
-- O que esta migration faz:
-- 1) Amplia o CHECK de perfil_modulos para aceitar 'filtracao'
-- 2) Atualiza replace_profile_modules para permitir gravar 'filtracao'
-- 3) Insere a chave module.filtracao em permissoes
-- 4) Concede o módulo Filtração aos perfis que já possuem Convencional (transbordo),
--    para manter o acesso operacional após a transferência da tela
-- 5) (Schema v2) Insere em modulos(codigo) se a tabela existir
--
-- O que NÃO faz:
-- - Não altera tabelas de negócio (t_filtracoes, t_elementos_filtrantes, etc.)
-- - Não renomeia o ID técnico 'transbordo'
-- - Não remove permissões existentes (tb_filtracao.*)
-- =============================================================================

-- 1) CHECK constraint em perfil_modulos
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'perfil_modulos'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%modulo%'
  LIMIT 1;

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE perfil_modulos DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE perfil_modulos
    ADD CONSTRAINT perfil_modulos_modulo_check
    CHECK (modulo IN ('industrializacao', 'transbordo', 'filtracao'));
END $$;

-- 2) replace_profile_modules — inclui filtracao em v_allowed
CREATE OR REPLACE FUNCTION replace_profile_modules(p_perfil_id text, p_modules jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perfil record;
  v_keys text[];
  k text;
  v_allowed text[] := ARRAY['industrializacao', 'transbordo', 'filtracao'];
BEGIN
  PERFORM _rbac_require_profiles_edit();

  SELECT * INTO v_perfil FROM perfis WHERE id = p_perfil_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Perfil não encontrado');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT value), ARRAY[]::text[]) INTO v_keys
  FROM jsonb_array_elements_text(COALESCE(p_modules, '[]'::jsonb)) AS value
  WHERE value = ANY (v_allowed);

  DELETE FROM perfil_modulos WHERE perfil_id = p_perfil_id;
  FOREACH k IN ARRAY COALESCE(v_keys, ARRAY[]::text[]) LOOP
    INSERT INTO perfil_modulos (perfil_id, modulo) VALUES (p_perfil_id, k)
    ON CONFLICT DO NOTHING;
  END LOOP;

  PERFORM _rbac_audit(p_perfil_id, 'replace_modules', jsonb_build_object(
    'modules', to_jsonb(COALESCE(v_keys, ARRAY[]::text[]))
  ));

  PERFORM _rbac_invalidate_profile_sessions(p_perfil_id);

  RETURN jsonb_build_object(
    'success', true,
    'modules', to_jsonb(COALESCE(get_profile_module_keys(p_perfil_id), ARRAY[]::text[]))
  );
END;
$$;

GRANT EXECUTE ON FUNCTION replace_profile_modules(text, jsonb) TO anon;

-- 3) Seed da permissão module.filtracao (idempotente)
INSERT INTO permissoes (id, modulo, tela, acao, codigo, descricao)
VALUES (
  'module.filtracao',
  'filtracao',
  NULL,
  'access',
  'module.filtracao',
  'Acesso ao módulo Filtração'
)
ON CONFLICT (id) DO NOTHING;

-- 4) Backfill: quem já tem Convencional (transbordo) recebe Filtração
INSERT INTO perfil_modulos (perfil_id, modulo)
SELECT pm.perfil_id, 'filtracao'
FROM perfil_modulos pm
WHERE pm.modulo = 'transbordo'
  AND NOT EXISTS (
    SELECT 1
    FROM perfil_modulos x
    WHERE x.perfil_id = pm.perfil_id
      AND x.modulo = 'filtracao'
  )
ON CONFLICT DO NOTHING;

-- 5) Schema v2 (se existir tabela modulos)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'modulos'
  ) THEN
    INSERT INTO modulos (codigo, nome, ativo)
    VALUES ('filtracao', 'Filtração', true)
    ON CONFLICT (codigo) DO NOTHING;
  END IF;
END $$;
