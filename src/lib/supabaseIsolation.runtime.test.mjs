import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTION_SUPABASE_PROJECT_REF, SUPABASE_CONFIG_ERROR } from './supabaseConfig.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const probe = resolve(root, 'src/lib/supabaseIsolation.probe.mjs');
const TEST_URL = 'https://chemctrl-test.supabase.co';
const TEST_KEY = 'test-anon-key-not-production';
const PRODUCTION_URL = `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`;

function fakeJwt(ref) {
  const payload = Buffer.from(JSON.stringify({ iss: 'supabase', ref, role: 'anon' })).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.signature`;
}

function runProbe(scenario, extraEnv = {}) {
  const env = {
    ...process.env,
    CHEMCTRL_ISOLATION_SCENARIO: scenario,
    VITE_SUPABASE_URL: '',
    VITE_SUPABASE_ANON_KEY: '',
    VITE_CHEMBLEND_SUPABASE_URL: '',
    VITE_CHEMBLEND_SUPABASE_ANON_KEY: '',
    VITE_CHEMFLOW_SUPABASE_URL: '',
    VITE_CHEMFLOW_SUPABASE_ANON_KEY: '',
    ...extraEnv,
  };
  const result = spawnSync(process.execPath, [probe], {
    cwd: root,
    encoding: 'utf8',
    env,
    timeout: 20000,
  });
  if (result.status !== 0) {
    throw new Error(`Probe ${scenario} falhou: ${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout);
}

describe('FASE 1 — runtime dos clientes', () => {
  it('Teste 1 runtime: sem configuração os clientes não inicializam nem chamam produção', () => {
    const result = runProbe('missing');
    assert.equal(result.platformOk, false);
    assert.equal(result.platformCode, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
    assert.equal(result.sharedConfigured, false);
    assert.equal(result.sharedClient, false);
    assert.equal(result.chemflowConfigured, false);
    assert.equal(result.rpc.ok, false);
    assert.equal(result.rpc.error.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
    assert.equal(result.storage.ok, false);
    assert.equal(result.publicQuery.ok, false);
    assert.equal(result.requestedCount, 0);
    assert.equal(result.requestedHosts.some((host) => host.includes(PRODUCTION_SUPABASE_PROJECT_REF)), false);
  });

  it('Teste 2 runtime: URL de produção bloqueia clientes, RPC, Storage e consultas públicas', () => {
    const result = runProbe('production', {
      VITE_SUPABASE_URL: PRODUCTION_URL,
      VITE_SUPABASE_ANON_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
      VITE_CHEMFLOW_SUPABASE_URL: PRODUCTION_URL,
      VITE_CHEMFLOW_SUPABASE_ANON_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
    });
    assert.equal(result.platformOk, false);
    assert.equal(result.platformCode, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    assert.equal(result.chemflowOk, false);
    assert.equal(result.sharedConfigured, false);
    assert.equal(result.sharedClient, false);
    assert.equal(result.chemflowClient, false);
    assert.equal(result.rpc.error.code, SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED);
    assert.equal(result.storage.ok, false);
    assert.equal(result.publicQuery.ok, false);
    assert.equal(result.publicStorage.ok, false);
    assert.equal(result.requestedCount, 0);
  });

  it('Teste 3/4 runtime: URL de teste inicializa clientes e só chama o host de teste', () => {
    const result = runProbe('test', {
      VITE_SUPABASE_URL: TEST_URL,
      VITE_SUPABASE_ANON_KEY: TEST_KEY,
      VITE_CHEMFLOW_SUPABASE_URL: TEST_URL,
      VITE_CHEMFLOW_SUPABASE_ANON_KEY: TEST_KEY,
    });
    assert.equal(result.platformOk, true);
    assert.equal(result.platformUrl, TEST_URL);
    assert.equal(result.sharedConfigured, true);
    assert.equal(result.sharedClient, true);
    assert.equal(result.sharedUrl, TEST_URL);
    assert.equal(result.chemflowConfigured, true);
    assert.equal(result.chemflowClient, true);
    assert.equal(result.chemflowUrl, TEST_URL);
    assert.ok(result.requestedCount > 0);
    for (const host of result.requestedHosts) {
      assert.equal(host.includes(PRODUCTION_SUPABASE_PROJECT_REF), false);
      assert.equal(host, 'chemctrl-test.supabase.co');
    }
  });
});
