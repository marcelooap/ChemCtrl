import { AuthConfigError } from './errors.js';

export const PRODUCTION_SUPABASE_PROJECT_REF = 'cpzibnwytukcgxeamfhp';

/**
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeSupabaseUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
}

/**
 * @param {string} token
 * @returns {string}
 */
function readJwtProjectRef(token) {
  if (!token || typeof token !== 'string') return '';
  const parts = token.split('.');
  if (parts.length < 2) return '';
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(json);
    return typeof payload?.ref === 'string' ? payload.ref : '';
  } catch {
    return '';
  }
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isProductionSupabaseTarget(value) {
  if (!value || typeof value !== 'string') return false;
  const text = value.trim();
  if (!text) return false;
  if (text.toLowerCase().includes(PRODUCTION_SUPABASE_PROJECT_REF)) return true;
  return readJwtProjectRef(text) === PRODUCTION_SUPABASE_PROJECT_REF;
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ url: string, anonKey: string }}
 */
export function readServerSupabaseConfig(env = process.env) {
  const url = normalizeSupabaseUrl(env.SUPABASE_URL || '');
  const anonKey = typeof env.SUPABASE_ANON_KEY === 'string' ? env.SUPABASE_ANON_KEY.trim() : '';

  if (!url || !anonKey) {
    throw new AuthConfigError('supabase_configuration_unavailable');
  }

  if (isProductionSupabaseTarget(url) || isProductionSupabaseTarget(anonKey)) {
    throw new AuthConfigError('production_supabase_blocked');
  }

  return { url, anonKey };
}
