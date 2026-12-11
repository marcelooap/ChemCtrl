-- =============================================================================
-- 090b_hotfix_has_valid_app_session.sql
-- Corrige public.has_valid_app_session() para validar public.sessions.session_id
-- (em vez de s.id), alinhado à estrutura real da tabela sessions e a
-- has_valid_storage_session().
-- Execute imediatamente no SQL Editor do Supabase.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.has_valid_app_session()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH hdr AS (
    SELECT NULLIF(
      btrim(
        COALESCE(
          NULLIF(current_setting('request.header.x-session-id', true), ''),
          (
            CASE
              WHEN NULLIF(current_setting('request.headers', true), '') IS NOT NULL
              THEN NULLIF(current_setting('request.headers', true), '')::jsonb ->> 'x-session-id'
              ELSE NULL
            END
          )
        )
      ),
      ''
    ) AS session_id
  )
  SELECT EXISTS (
    SELECT 1
    FROM public.sessions s
    CROSS JOIN hdr
    WHERE hdr.session_id IS NOT NULL
      AND s.session_id = hdr.session_id
      AND (s.expires_at IS NULL OR s.expires_at > now())
  );
$$;

GRANT EXECUTE ON FUNCTION public.has_valid_app_session() TO anon, authenticated;
