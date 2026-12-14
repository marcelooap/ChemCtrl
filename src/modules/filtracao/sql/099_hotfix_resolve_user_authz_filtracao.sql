-- =============================================================================
-- Hotfix: _resolve_user_authz reconhece module.filtracao
-- =============================================================================
-- Problema: usuários com linhas em usuario_permissoes tinham módulos derivados
-- apenas de module.industrializacao / module.transbordo. O backfill em
-- perfil_modulos era ignorado nesse caminho — o card Filtração não aparecia.
--
-- Esta migration:
-- 1) Atualiza _resolve_user_authz para mapear module.filtracao
-- 2) Concede module.filtracao a quem já tem module.transbordo em usuario_permissoes
-- =============================================================================

CREATE OR REPLACE FUNCTION _resolve_user_authz(p_user_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_rows boolean := false;
  v_permissions jsonb := '[]'::jsonb;
  v_modules text[] := ARRAY[]::text[];
  v_perfil_id text;
  v_tipo text;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM usuario_permissoes up WHERE up.usuario_id = p_user_id
  ) INTO v_has_rows;

  IF v_has_rows THEN
    SELECT COALESCE(jsonb_agg(p.codigo ORDER BY p.codigo), '[]'::jsonb)
    INTO v_permissions
    FROM usuario_permissoes up
    JOIN permissoes p ON p.id = up.permissao_id
    WHERE up.usuario_id = p_user_id
      AND COALESCE(p.ativo, true);

    SELECT COALESCE(array_agg(m ORDER BY m), ARRAY[]::text[])
    INTO v_modules
    FROM (
      SELECT DISTINCT
        CASE
          WHEN p.codigo = 'module.industrializacao' THEN 'industrializacao'
          WHEN p.codigo = 'module.transbordo' THEN 'transbordo'
          WHEN p.codigo = 'module.filtracao' THEN 'filtracao'
          ELSE NULL
        END AS m
      FROM usuario_permissoes up
      JOIN permissoes p ON p.id = up.permissao_id
      WHERE up.usuario_id = p_user_id
        AND p.codigo IN (
          'module.industrializacao',
          'module.transbordo',
          'module.filtracao'
        )
    ) x
    WHERE m IS NOT NULL;

    RETURN jsonb_build_object(
      'permissions', COALESCE(v_permissions, '[]'::jsonb),
      'modules', to_jsonb(COALESCE(v_modules, ARRAY[]::text[]))
    );
  END IF;

  SELECT u.perfil_id, COALESCE(u.tipo, 'interno')
  INTO v_perfil_id, v_tipo
  FROM ind_lista_usuarios u
  WHERE u.id = p_user_id
  LIMIT 1;

  IF v_tipo = 'externo' THEN
    RETURN jsonb_build_object(
      'permissions', '["client_portal.view"]'::jsonb,
      'modules', '[]'::jsonb
    );
  END IF;

  IF v_perfil_id IS NOT NULL THEN
    v_permissions := get_profile_permission_keys(v_perfil_id);
    v_modules := get_profile_module_keys(v_perfil_id);
  END IF;

  RETURN jsonb_build_object(
    'permissions', COALESCE(v_permissions, '[]'::jsonb),
    'modules', to_jsonb(COALESCE(v_modules, ARRAY[]::text[]))
  );
END;
$$;

-- Garante a permissão no catálogo (idempotente)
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

-- Quem já tem Convencional em usuario_permissoes recebe Filtração
INSERT INTO usuario_permissoes (usuario_id, permissao_id)
SELECT DISTINCT up.usuario_id, 'module.filtracao'
FROM usuario_permissoes up
WHERE up.permissao_id = 'module.transbordo'
  AND NOT EXISTS (
    SELECT 1
    FROM usuario_permissoes x
    WHERE x.usuario_id = up.usuario_id
      AND x.permissao_id = 'module.filtracao'
  );

SELECT pg_notify('pgrst', 'reload schema');
