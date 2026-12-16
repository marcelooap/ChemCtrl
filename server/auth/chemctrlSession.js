import { AuthError } from '../errors.js';
import { isProductionSupabaseTarget } from '../supabaseGuard.js';

const ADMIN_SLUG = 'administrador';
const ADMIN_PROFILE_ID = 'perfil_administrador';

/**
 * @param {unknown} payload
 */
export function normalizeValidatedSession(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const record = /** @type {Record<string, any>} */ (payload);
  const user = record.user && typeof record.user === 'object' ? record.user : record;
  const sessionId = typeof record.session_id === 'string' ? record.session_id : '';
  const userId = typeof user.user_id === 'string'
    ? user.user_id
    : typeof user.id === 'string'
      ? user.id
      : '';

  if (!sessionId || !userId) return null;

  return {
    sessionId,
    userId,
    status: typeof user.status === 'string' ? user.status : '',
    nivelAcesso: typeof user.nivel_acesso === 'string' ? user.nivel_acesso : '',
    perfilId: typeof user.perfil_id === 'string' ? user.perfil_id : user.perfil?.id || '',
    perfilSlug: typeof user.perfil?.slug === 'string' ? user.perfil.slug : '',
  };
}

/**
 * @param {ReturnType<typeof normalizeValidatedSession>} session
 */
export function isAdminSession(session) {
  if (!session) return false;
  if (session.status && session.status !== 'Ativo') return false;

  const nivel = session.nivelAcesso
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

  return (
    session.perfilSlug === ADMIN_SLUG ||
    session.perfilId === ADMIN_PROFILE_ID ||
    nivel === 'administrador'
  );
}

/**
 * @param {{
 *   supabaseUrl: string,
 *   supabaseAnonKey: string,
 *   fetchImpl?: typeof fetch,
 * }} config
 * @param {string} sessionId
 */
export async function validateChemCtrlSession(config, sessionId) {
  if (!sessionId) {
    throw new AuthError('session_required', 401);
  }

  if (
    isProductionSupabaseTarget(config.supabaseUrl) ||
    isProductionSupabaseTarget(config.supabaseAnonKey)
  ) {
    throw new AuthError('production_supabase_blocked', 503);
  }

  const fetchImpl = config.fetchImpl || fetch;
  const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/validate_session`, {
    method: 'POST',
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${config.supabaseAnonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_session_id: sessionId }),
  });

  if (!response.ok) {
    throw new AuthError('session_invalid', 401);
  }

  const payload = await response.json().catch(() => null);
  const session = normalizeValidatedSession(payload);
  if (!session || session.sessionId !== sessionId) {
    throw new AuthError('session_invalid', 401);
  }
  if (!isAdminSession(session)) {
    throw new AuthError('admin_required', 403);
  }

  return session;
}
