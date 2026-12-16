import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PRODUCTION_SUPABASE_PROJECT_REF,
  SUPABASE_CONFIG_ERROR,
  assertPlatformSupabaseConfig,
  assertSafeSupabaseRequestUrl,
  getChemflowSupabaseConfig,
  getPlatformSupabaseConfig,
  isProductionSupabaseTarget,
  resolveChemflowSupabaseConfig,
  resolvePlatformSupabaseConfig,
} from './supabaseConfig.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TEST_URL = 'https://chemctrl-test.supabase.co';
const TEST_KEY = 'test-anon-key-not-production';
const PRODUCTION_URL = `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`;

function fakeJwt(ref) {
  const payload = Buffer.from(JSON.stringify({ iss: 'supabase', ref, role: 'anon' })).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.signature`;
}

const PROTECTED_SOURCES = [
  'src/lib/supabaseShared.js',
  'src/services/supabase/chemflow.js',
  'src/modules/industrializacao/api/rpcClient.js',
  'src/modules/industrializacao/api/supabaseClient.js',
  'src/modules/industrializacao/api/storage.js',
  'src/modules/industrializacao/api/publicApi.js',
  'src/modules/transbordo/api/publicApi.js',
  'src/modules/transbordo/api/storage.js',
  'src/modules/industrializacao/lib/realtime.js',
  'src/modules/industrializacao/lib/rateLimitedFetch.js',
  'src/modules/painel/lib/realtime.js',
];

describe('FASE 1 — isolamento do Supabase de produção', () => {
  it('Teste 1: ausência de configuração falha explicitamente e não aponta para produção', () => {
    const platform = resolvePlatformSupabaseConfig({});
    const chemflow = resolveChemflowSupabaseConfig({});

    assert.equal(platform.ok, false);
    assert.equal(chemflow.ok, false);
    assert.equal(platform.error?.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
    assert.equal(chemflow.error?.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
    assert.equal(platform.url, '');
    assert.equal(platform.anonKey, '');
    assert.equal(isProductionSupabaseTarget(platform.url), false);
    assert.throws(() => assertPlatformSupabaseConfig({}), (error) => {
      assert.equal(error.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
      return true;
    });
  });

  it('Teste 2: URL ou chave do projeto de produção bloqueia a inicialização', () => {
    const byUrl = resolvePlatformSupabaseConfig({
      VITE_SUPABASE_URL: PRODUCTION_URL,
      VITE_SUPABASE_ANON_KEY: TEST_KEY,
    });
    const byJwt = resolvePlatformSupabaseConfig({
      VITE_SUPABASE_URL: TEST_URL,
      VITE_SUPABASE_ANON_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
    });
    const chemflow = resolveChemflowSupabaseConfig({
      VITE_CHEMFLOW_SUPABASE_URL: PRODUCTION_URL,
      VITE_CHEMFLOW_SUPABASE_ANON_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
    });

    assert.equal(byUrl.ok, false);
    assert.equal(byJwt.ok, false);
    assert.equal(chemflow.ok, false);
    assert.equal(byUrl.error?.code, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    assert.equal(byJwt.error?.code, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    assert.equal(chemflow.error?.code, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    assert.equal(byUrl.url, '');
    assert.throws(
      () => assertSafeSupabaseRequestUrl(`${PRODUCTION_URL}/rest/v1/rpc/login_user`),
      (error) => error.code === SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED,
    );
  });

  it('Teste 3: URL de teste autorizada inicializa sem fallback de produção', () => {
    const env = {
      VITE_SUPABASE_URL: `${TEST_URL}/`,
      VITE_SUPABASE_ANON_KEY: TEST_KEY,
    };
    const platform = getPlatformSupabaseConfig(env);
    const chemflow = getChemflowSupabaseConfig(env);

    assert.equal(platform.ok, true);
    assert.equal(platform.url, TEST_URL);
    assert.equal(platform.anonKey, TEST_KEY);
    assert.equal(chemflow.ok, true);
    assert.equal(chemflow.url, TEST_URL);
    assert.equal(isProductionSupabaseTarget(platform.url), false);
    assert.equal(platform.url.includes(PRODUCTION_SUPABASE_PROJECT_REF), false);
  });

  it('Teste 3b: ChemFlow parcial não completa a configuração com fallback de produção', () => {
    const chemflow = resolveChemflowSupabaseConfig({
      VITE_CHEMFLOW_SUPABASE_URL: TEST_URL,
      VITE_SUPABASE_URL: PRODUCTION_URL,
      VITE_SUPABASE_ANON_KEY: TEST_KEY,
    });
    assert.equal(chemflow.ok, false);
    assert.equal(chemflow.error?.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
  });

  it('Teste 4: clientes de RPC, Storage, Realtime, consultas públicas e autenticação usam a mesma proteção', () => {
    for (const relativePath of PROTECTED_SOURCES) {
      const source = readFileSync(resolve(root, relativePath), 'utf8');
      assert.equal(
        source.includes(`https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`),
        false,
        `${relativePath} ainda contém a URL de produção`,
      );
      assert.equal(
        /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\./.test(source),
        false,
        `${relativePath} ainda contém chave JWT fixa`,
      );
    }

    const rpc = readFileSync(resolve(root, 'src/modules/industrializacao/api/rpcClient.js'), 'utf8');
    const rest = readFileSync(resolve(root, 'src/modules/industrializacao/api/supabaseClient.js'), 'utf8');
    const storage = readFileSync(resolve(root, 'src/modules/industrializacao/api/storage.js'), 'utf8');
    const publicIndustrializacao = readFileSync(resolve(root, 'src/modules/industrializacao/api/publicApi.js'), 'utf8');
    const publicTransbordo = readFileSync(resolve(root, 'src/modules/transbordo/api/publicApi.js'), 'utf8');
    const shared = readFileSync(resolve(root, 'src/lib/supabaseShared.js'), 'utf8');
    const chemflow = readFileSync(resolve(root, 'src/services/supabase/chemflow.js'), 'utf8');
    const realtime = readFileSync(resolve(root, 'src/modules/industrializacao/lib/realtime.js'), 'utf8');
    const rateLimit = readFileSync(resolve(root, 'src/modules/industrializacao/lib/rateLimitedFetch.js'), 'utf8');
    const painelRealtime = readFileSync(resolve(root, 'src/modules/painel/lib/realtime.js'), 'utf8');

    assert.match(rpc, /assertPlatformSupabaseConfig/);
    assert.match(rpc, /getPlatformSupabaseConfig/);
    assert.match(rest, /assertPlatformSupabaseConfig/);
    assert.match(storage, /assertPlatformSupabaseConfig/);
    assert.match(publicIndustrializacao, /assertPlatformSupabaseConfig/);
    assert.match(publicTransbordo, /assertPlatformSupabaseConfig/);
    assert.match(shared, /getPlatformSupabaseConfig/);
    assert.match(shared, /assertSafeSupabaseRequestUrl/);
    assert.match(chemflow, /getChemflowSupabaseConfig/);
    assert.match(realtime, /isSharedSupabaseConfigured/);
    assert.match(rateLimit, /assertSafeSupabaseRequestUrl/);
    assert.match(painelRealtime, /isChemFlowConfigured/);
  });
});
