-- =============================================================================
-- 090c_hotfix_hash_password_gen_salt.sql
--
-- Corrige dois problemas na tela Usuários:
-- 1) 42883 function gen_salt(unknown, integer) does not exist ao salvar senha
-- 2) Coluna SENHA mostra "—" após "Mostrar Senhas" (texto era limpo + sem GRANT)
--
-- Comportamento desejado (admin interno):
-- - Gera senha_hash (bcrypt) para login
-- - MANTÉM a senha em texto na coluna "senha" para exibição na listagem
-- - Nunca expõe senha_hash via SELECT
--
-- Execute imediatamente no SQL Editor do Supabase.
-- Idempotente.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- Trigger único de hash: bcrypt + mantém texto em "senha"
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_ind_lista_usuarios_hash_password()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NEW.senha IS NOT NULL AND length(trim(NEW.senha)) > 0 THEN
    -- Já veio como bcrypt: usa como hash e não exibe o hash na coluna senha
    IF NEW.senha ~ '^\$2[aby]\$[0-9]{2}\$' THEN
      NEW.senha_hash := NEW.senha;
      IF TG_OP = 'UPDATE' THEN
        NEW.senha := OLD.senha;
      ELSE
        NEW.senha := NULL;
      END IF;
    ELSE
      NEW.senha_hash := extensions.crypt(
        trim(NEW.senha),
        extensions.gen_salt('bf'::text, 10)
      );
      -- Mantém texto puro para "Mostrar Senhas" (somente admins via RLS)
      NEW.senha := trim(NEW.senha);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Salvar sem alterar senha: preserva hash e texto atuais
    NEW.senha_hash := COALESCE(NEW.senha_hash, OLD.senha_hash);
    IF NEW.senha IS NULL OR btrim(NEW.senha) = '' THEN
      NEW.senha := OLD.senha;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ind_lista_usuarios_hash_password ON public.ind_lista_usuarios;
CREATE TRIGGER trg_ind_lista_usuarios_hash_password
  BEFORE INSERT OR UPDATE OF senha ON public.ind_lista_usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_ind_lista_usuarios_hash_password();

-- Evita segundo trigger legado que limpava senha / quebrava gen_salt
DROP TRIGGER IF EXISTS manage_usuarios_trigger ON public.ind_lista_usuarios;

CREATE OR REPLACE FUNCTION public.manage_usuarios()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  -- Compatibilidade: mesma regra do trigger principal (caso alguém reative o legado)
  IF NEW.senha IS NOT NULL AND length(trim(NEW.senha)) > 0 THEN
    IF NEW.senha ~ '^\$2[aby]\$[0-9]{2}\$' THEN
      NEW.senha_hash := NEW.senha;
      IF TG_OP = 'UPDATE' THEN
        NEW.senha := OLD.senha;
      ELSE
        NEW.senha := NULL;
      END IF;
    ELSE
      NEW.senha_hash := extensions.crypt(
        trim(NEW.senha),
        extensions.gen_salt('bf'::text, 10)
      );
      NEW.senha := trim(NEW.senha);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.senha_hash := COALESCE(NEW.senha_hash, OLD.senha_hash);
    IF NEW.senha IS NULL OR btrim(NEW.senha) = '' THEN
      NEW.senha := OLD.senha;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Libera SELECT da coluna senha (texto) — NÃO libera senha_hash
-- ---------------------------------------------------------------------------
REVOKE SELECT ON public.ind_lista_usuarios FROM anon, authenticated;
GRANT SELECT (
  id, created_date, updated_date, created_by_id,
  nome_completo, usuario, senha, nivel_acesso, status,
  cargo, tipo, cliente, criado_por, preferred_language, perfil_id
) ON public.ind_lista_usuarios TO anon, authenticated;

-- Escrita de senha (trigger gera o hash)
GRANT INSERT (
  id, created_date, updated_date, created_by_id,
  nome_completo, usuario, senha, nivel_acesso, status,
  cargo, tipo, cliente, criado_por, preferred_language, perfil_id
) ON public.ind_lista_usuarios TO anon, authenticated;

GRANT UPDATE (
  id, created_date, updated_date, created_by_id,
  nome_completo, usuario, senha, nivel_acesso, status,
  cargo, tipo, cliente, criado_por, preferred_language, perfil_id
) ON public.ind_lista_usuarios TO anon, authenticated;

SELECT pg_notify('pgrst', 'reload schema');
