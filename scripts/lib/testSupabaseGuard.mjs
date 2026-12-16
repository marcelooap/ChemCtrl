/**
 * Guarda de isolamento da main-teste para scripts e ferramentas de migração.
 * Recusa configuração ausente e qualquer alvo do Supabase de produção.
 * Não registra URLs, chaves ou connection strings.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SUPABASE_CONFIG_ERROR,
  SupabaseConfigError,
  isProductionSupabaseTarget,
  resolveChemflowSupabaseConfig,
  resolvePlatformSupabaseConfig,
} from '../../src/lib/supabaseConfig.js';

const CONNECTION_ENV_KEYS = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_CHEMBLEND_SUPABASE_URL',
  'VITE_CHEMBLEND_SUPABASE_ANON_KEY',
  'VITE_CHEMFLOW_SUPABASE_URL',
  'VITE_CHEMFLOW_SUPABASE_ANON_KEY',
  'VITE_CHEMFLOW_SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'CHEMFLOW_SUPABASE_SERVICE_ROLE_KEY',
  'DATABASE_URL',
  'CHEMFLOW_DATABASE_URL',
  'SUPABASE_DB_URL',
  'SUPABASE_DATABASE_URL',
  'POSTGRES_URL',
  'DIRECT_URL',
  'MIG_SOURCE_URL',
  'MIG_SOURCE_SERVICE_KEY',
  'MIG_TARGET_URL',
  'MIG_TARGET_SERVICE_KEY',
];

const DATABASE_URL_KEYS = [
  'DATABASE_URL',
  'CHEMFLOW_DATABASE_URL',
  'SUPABASE_DB_URL',
  'SUPABASE_DATABASE_URL',
  'POSTGRES_URL',
  'DIRECT_URL',
];

const MISSING_CONFIG_MESSAGE =
  'Configuração do Supabase de testes ausente. Scripts da main-teste não utilizam o banco de produção.';

const PRODUCTION_BLOCKED_MESSAGE =
  'A main-teste bloqueou o acesso ao Supabase de produção. Use apenas um ambiente de testes autorizado.';

/**
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
export function parseEnvFile(filePath) {
  const env = {};
  if (!existsSync(filePath)) return env;
  const text = readFileSync(filePath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

/**
 * @param {string} [cwd]
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [processEnv]
 * @returns {Record<string, string | undefined>}
 */
export function loadScriptEnv(cwd = process.cwd(), processEnv = process.env) {
  return {
    ...parseEnvFile(resolve(cwd, '.env')),
    ...parseEnvFile(resolve(cwd, '.env.local')),
    ...processEnv,
  };
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function collectConnectionValues(env = {}) {
  return CONNECTION_ENV_KEYS
    .map((key) => env[key])
    .filter((value) => typeof value === 'string' && value.trim());
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function assertNoProductionSupabase(env = {}) {
  for (const value of collectConnectionValues(env)) {
    if (isProductionSupabaseTarget(value)) {
      throw new SupabaseConfigError(PRODUCTION_BLOCKED_MESSAGE, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    }
  }
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function findDatabaseUrl(env = {}) {
  for (const key of DATABASE_URL_KEYS) {
    const value = env[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function requireTestSupabaseConfig(env = loadScriptEnv()) {
  assertNoProductionSupabase(env);
  const chemflow = resolveChemflowSupabaseConfig(env);
  if (chemflow.ok) return chemflow;
  const platform = resolvePlatformSupabaseConfig(env);
  if (platform.ok) return platform;
  throw chemflow.error || platform.error || new SupabaseConfigError(
    MISSING_CONFIG_MESSAGE,
    SUPABASE_CONFIG_ERROR.MISSING_CONFIG,
  );
}

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function requireTestDatabaseUrl(env = loadScriptEnv()) {
  assertNoProductionSupabase(env);
  const databaseUrl = findDatabaseUrl(env);
  if (!databaseUrl) {
    throw new SupabaseConfigError(MISSING_CONFIG_MESSAGE, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
  }
  if (isProductionSupabaseTarget(databaseUrl)) {
    throw new SupabaseConfigError(PRODUCTION_BLOCKED_MESSAGE, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
  }
  return databaseUrl;
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function assertMigrationClientsAllowed(env = {}) {
  assertNoProductionSupabase(env);
  const required = [
    'MIG_SOURCE_URL',
    'MIG_SOURCE_SERVICE_KEY',
    'MIG_TARGET_URL',
    'MIG_TARGET_SERVICE_KEY',
  ];
  const missing = required.filter((key) => !String(env[key] || '').trim());
  if (missing.length) {
    throw new SupabaseConfigError(
      `Variáveis de migração ausentes: ${missing.join(', ')}. A main-teste não utiliza o banco de produção.`,
      SUPABASE_CONFIG_ERROR.MISSING_CONFIG,
    );
  }
  for (const key of required) {
    if (isProductionSupabaseTarget(env[key])) {
      throw new SupabaseConfigError(PRODUCTION_BLOCKED_MESSAGE, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    }
  }
}

/**
 * Bloqueio imediato para scripts executados na main-teste.
 * @param {Record<string, string | undefined>} [env]
 */
export function enforceMainTesteIsolation(env = loadScriptEnv()) {
  assertNoProductionSupabase(env);

  const chemflow = resolveChemflowSupabaseConfig(env);
  const platform = resolvePlatformSupabaseConfig(env);
  if (chemflow.ok || platform.ok) return chemflow.ok ? chemflow : platform;

  const databaseUrl = findDatabaseUrl(env);
  if (databaseUrl && !isProductionSupabaseTarget(databaseUrl)) {
    return { ok: true, url: '', anonKey: '', error: null, databaseUrl };
  }

  throw chemflow.error || platform.error || new SupabaseConfigError(
    MISSING_CONFIG_MESSAGE,
    SUPABASE_CONFIG_ERROR.MISSING_CONFIG,
  );
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function enforceMainTesteIsolationOrExit(env = loadScriptEnv()) {
  try {
    return enforceMainTesteIsolation(env);
  } catch (error) {
    const message = error instanceof Error ? error.message : MISSING_CONFIG_MESSAGE;
    console.error(message);
    process.exit(1);
  }
}
