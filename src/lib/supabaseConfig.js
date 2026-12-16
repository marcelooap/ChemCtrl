/**
 * Resolvedor único da configuração Supabase da main-teste.
 * Sem fallback para o projeto de produção e sem chaves fixas no código.
 */

export const PRODUCTION_SUPABASE_PROJECT_REF = 'cpzibnwytukcgxeamfhp';

export const SUPABASE_CONFIG_ERROR = Object.freeze({
  MISSING_CONFIG: 'MISSING_CONFIG',
  PRODUCTION_BLOCKED: 'PRODUCTION_BLOCKED',
});

export class SupabaseConfigError extends Error {
  /**
   * @param {string} message
   * @param {string} code
   */
  constructor(message, code) {
    super(message);
    this.name = 'SupabaseConfigError';
    this.code = code;
  }
}

const MISSING_CONFIG_MESSAGE =
  'Configuração do Supabase de testes ausente. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY. A main-teste não utiliza o banco de produção.';

const PRODUCTION_BLOCKED_MESSAGE =
  'A main-teste bloqueou o acesso ao Supabase de produção. Use apenas um ambiente de testes autorizado.';

/**
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeSupabaseUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
}

/**
 * @returns {Record<string, string | undefined>}
 */
export function readRuntimeEnv() {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      return import.meta.env;
    }
  } catch {
    // Node test runner does not expose Vite env.
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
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
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = typeof atob === 'function'
      ? atob(padded)
      : Buffer.from(padded, 'base64').toString('utf8');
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
 * @param {{ url?: string, anonKey?: string }} input
 * @returns {{ ok: boolean, url: string, anonKey: string, error: SupabaseConfigError | null }}
 */
export function validateSupabaseConfig(input = {}) {
  const url = normalizeSupabaseUrl(input.url || '');
  const anonKey = typeof input.anonKey === 'string' ? input.anonKey.trim() : '';

  if (!url || !anonKey) {
    return {
      ok: false,
      url: '',
      anonKey: '',
      error: new SupabaseConfigError(MISSING_CONFIG_MESSAGE, SUPABASE_CONFIG_ERROR.MISSING_CONFIG),
    };
  }

  if (isProductionSupabaseTarget(url) || isProductionSupabaseTarget(anonKey)) {
    return {
      ok: false,
      url: '',
      anonKey: '',
      error: new SupabaseConfigError(PRODUCTION_BLOCKED_MESSAGE, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED),
    };
  }

  return { ok: true, url, anonKey, error: null };
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function resolvePlatformSupabaseConfig(env = readRuntimeEnv()) {
  return validateSupabaseConfig({
    url: env.VITE_SUPABASE_URL || env.VITE_CHEMBLEND_SUPABASE_URL || '',
    anonKey: env.VITE_SUPABASE_ANON_KEY || env.VITE_CHEMBLEND_SUPABASE_ANON_KEY || '',
  });
}

/**
 * ChemFlow reutiliza a configuração da plataforma somente quando ela já é válida
 * e não aponta para produção. Nunca usa fallback hardcoded.
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveChemflowSupabaseConfig(env = readRuntimeEnv()) {
  const chemflowUrl = env.VITE_CHEMFLOW_SUPABASE_URL || '';
  const chemflowKey = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || '';

  if (!chemflowUrl && !chemflowKey) {
    return resolvePlatformSupabaseConfig(env);
  }

  return validateSupabaseConfig({
    url: chemflowUrl,
    anonKey: chemflowKey,
  });
}

/**
 * @param {{ ok: boolean, url: string, anonKey: string, error: SupabaseConfigError | null }} config
 */
export function assertSupabaseConfig(config) {
  if (!config?.ok) {
    throw config?.error || new SupabaseConfigError(MISSING_CONFIG_MESSAGE, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
  }
  return config;
}

export function getPlatformSupabaseConfig(env = readRuntimeEnv()) {
  return resolvePlatformSupabaseConfig(env);
}

export function getChemflowSupabaseConfig(env = readRuntimeEnv()) {
  return resolveChemflowSupabaseConfig(env);
}

export function assertPlatformSupabaseConfig(env = readRuntimeEnv()) {
  return assertSupabaseConfig(resolvePlatformSupabaseConfig(env));
}

export function assertChemflowSupabaseConfig(env = readRuntimeEnv()) {
  return assertSupabaseConfig(resolveChemflowSupabaseConfig(env));
}

/**
 * Última linha de defesa para qualquer URL de requisição Supabase.
 * @param {unknown} target
 */
export function assertSafeSupabaseRequestUrl(target) {
  const value = typeof target === 'string'
    ? target
    : target && typeof target === 'object' && 'url' in target
      ? String(target.url || '')
      : '';
  if (isProductionSupabaseTarget(value)) {
    throw new SupabaseConfigError(PRODUCTION_BLOCKED_MESSAGE, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
  }
}
