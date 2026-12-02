-- ============================================================
-- Hotfix: timeout (544 DatabaseTimeout) no upload Storage fotos-cq
--
-- get_current_session() materializa a linha inteira de sessions em JSONB
-- em cada INSERT/SELECT em storage.objects — sob carga ou foto grande isso
-- contribui para statement timeout no pool do Storage API.
--
-- has_valid_storage_session() faz apenas EXISTS + índice em session_id.
-- Mesma regra de segurança: só quem tem x-session-id ativo grava/lê.
--
-- Execute no: Supabase Dashboard → SQL Editor
-- ============================================================

CREATE OR REPLACE FUNCTION has_valid_storage_session()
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
    FROM sessions s
    CROSS JOIN hdr
    WHERE hdr.session_id IS NOT NULL
      AND s.session_id = hdr.session_id
      AND s.expires_at > now()
  );
$$;

GRANT EXECUTE ON FUNCTION has_valid_storage_session() TO anon;
GRANT EXECUTE ON FUNCTION has_valid_storage_session() TO authenticated;

DROP POLICY IF EXISTS "fotos_cq_upload" ON storage.objects;
DROP POLICY IF EXISTS "fotos_cq_read" ON storage.objects;

CREATE POLICY "fotos_cq_upload" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'fotos-cq' AND has_valid_storage_session()
  );

CREATE POLICY "fotos_cq_read" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'fotos-cq' AND has_valid_storage_session()
  );