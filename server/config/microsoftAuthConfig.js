import { AuthConfigError } from '../errors.js';
import { readServerSupabaseConfig } from '../supabaseGuard.js';

export const MICROSOFT_CALLBACK_PATH = '/api/auth/microsoft/callback';
export const MICROSOFT_SCOPES = 'openid profile offline_access User.Read Files.ReadWrite';
export const OAUTH_STATE_TTL_SEC = 600;
export const ACCESS_TOKEN_SKEW_MS = 60_000;

const REQUIRED_ENV = [
  'MICROSOFT_TENANT_ID',
  'MICROSOFT_CLIENT_ID',
  'MICROSOFT_CLIENT_SECRET',
  'MICROSOFT_REDIRECT_URI',
  'MICROSOFT_ALLOWED_ACCOUNT_ID',
  'TOKEN_ENCRYPTION_KEY',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
];

/**
 * @param {string} raw
 * @returns {Buffer}
 */
export function parseEncryptionKey(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new AuthConfigError('encryption_key_unavailable');
  }

  let key;
  try {
    key = Buffer.from(raw.trim(), 'base64');
  } catch {
    throw new AuthConfigError('encryption_key_invalid');
  }

  if (key.length !== 32) {
    throw new AuthConfigError('encryption_key_invalid');
  }

  return key;
}

/**
 * @param {string} redirectUri
 * @returns {URL}
 */
function parseRedirectUri(redirectUri) {
  let url;
  try {
    url = new URL(redirectUri);
  } catch {
    throw new AuthConfigError('redirect_uri_invalid');
  }

  const localHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHost)) {
    throw new AuthConfigError('redirect_uri_invalid');
  }
  if (url.pathname !== MICROSOFT_CALLBACK_PATH) {
    throw new AuthConfigError('redirect_uri_invalid');
  }
  if (url.search || url.hash) {
    throw new AuthConfigError('redirect_uri_invalid');
  }

  return url;
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function readMicrosoftAuthConfig(env = process.env) {
  for (const name of REQUIRED_ENV) {
    const value = env[name];
    if (typeof value !== 'string' || !value.trim()) {
      throw new AuthConfigError('configuration_unavailable');
    }
  }

  const redirectUrl = parseRedirectUri(env.MICROSOFT_REDIRECT_URI.trim());
  const allowedAccountId = env.MICROSOFT_ALLOWED_ACCOUNT_ID.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(allowedAccountId)) {
    throw new AuthConfigError('allowed_account_invalid');
  }

  const supabase = readServerSupabaseConfig(env);

  return {
    tenantId: env.MICROSOFT_TENANT_ID.trim(),
    clientId: env.MICROSOFT_CLIENT_ID.trim(),
    clientSecret: env.MICROSOFT_CLIENT_SECRET.trim(),
    redirectUri: redirectUrl.toString().replace(/\/$/, ''),
    allowedAccountId,
    encryptionKey: parseEncryptionKey(env.TOKEN_ENCRYPTION_KEY),
    redisUrl: env.KV_REST_API_URL.trim(),
    redisToken: env.KV_REST_API_TOKEN.trim(),
    supabaseUrl: supabase.url,
    supabaseAnonKey: supabase.anonKey,
    secureCookies: redirectUrl.protocol === 'https:',
    scopes: MICROSOFT_SCOPES,
  };
}
