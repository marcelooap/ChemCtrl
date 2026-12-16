import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PRODUCTION_SUPABASE_PROJECT_REF, SUPABASE_CONFIG_ERROR } from '../../src/lib/supabaseConfig.js';
import {
  assertMigrationClientsAllowed,
  enforceMainTesteIsolation,
  requireTestDatabaseUrl,
  requireTestSupabaseConfig,
} from './testSupabaseGuard.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TEST_URL = 'https://chemctrl-test.supabase.co';
const TEST_KEY = 'test-anon-key-not-production';
const PRODUCTION_URL = `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`;

function fakeJwt(ref) {
  const payload = Buffer.from(JSON.stringify({ iss: 'supabase', ref, role: 'service_role' })).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.signature`;
}

describe('FASE 1 — scripts e migração recusam produção', () => {
  it('Teste 5: configuração ausente falha sem fallback', () => {
    assert.throws(() => requireTestSupabaseConfig({}), (error) => {
      assert.equal(error.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
      return true;
    });
    assert.throws(() => enforceMainTesteIsolation({}), (error) => {
      assert.equal(error.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
      return true;
    });
    assert.throws(() => requireTestDatabaseUrl({}), (error) => {
      assert.equal(error.code, SUPABASE_CONFIG_ERROR.MISSING_CONFIG);
      return true;
    });
  });

  it('Teste 5: URL, chave JWT ou connection string de produção são recusadas', () => {
    assert.throws(
      () => requireTestSupabaseConfig({
        VITE_CHEMFLOW_SUPABASE_URL: PRODUCTION_URL,
        VITE_CHEMFLOW_SUPABASE_ANON_KEY: TEST_KEY,
      }),
      (error) => error.code === SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED,
    );
    assert.throws(
      () => enforceMainTesteIsolation({
        VITE_SUPABASE_URL: TEST_URL,
        VITE_SUPABASE_ANON_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
      }),
      (error) => error.code === SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED,
    );
    assert.throws(
      () => requireTestDatabaseUrl({
        DATABASE_URL: `postgresql://postgres:postgres@db.${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co:5432/postgres`,
      }),
      (error) => error.code === SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED,
    );
  });

  it('Teste 5: URL de teste autorizada é aceita pelos scripts', () => {
    const config = requireTestSupabaseConfig({
      VITE_CHEMFLOW_SUPABASE_URL: TEST_URL,
      VITE_CHEMFLOW_SUPABASE_ANON_KEY: TEST_KEY,
    });
    assert.equal(config.ok, true);
    assert.equal(config.url, TEST_URL);
    assert.equal(config.anonKey, TEST_KEY);

    const databaseUrl = requireTestDatabaseUrl({
      DATABASE_URL: 'postgresql://postgres:postgres@db.chemctrl-test.supabase.co:5432/postgres',
    });
    assert.equal(databaseUrl.includes(PRODUCTION_SUPABASE_PROJECT_REF), false);
  });

  it('Teste 5: cliente de migração recusa origem ou destino de produção', () => {
    assert.throws(
      () => assertMigrationClientsAllowed({
        MIG_SOURCE_URL: PRODUCTION_URL,
        MIG_SOURCE_SERVICE_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
        MIG_TARGET_URL: TEST_URL,
        MIG_TARGET_SERVICE_KEY: TEST_KEY,
      }),
      (error) => error.code === SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED,
    );
    assert.throws(
      () => assertMigrationClientsAllowed({
        MIG_SOURCE_URL: TEST_URL,
        MIG_SOURCE_SERVICE_KEY: TEST_KEY,
        MIG_TARGET_URL: PRODUCTION_URL,
        MIG_TARGET_SERVICE_KEY: fakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
      }),
      (error) => error.code === SUPABASE_CONFIG_ERROR.PRODUCTION_BLOCKED,
    );

    assert.doesNotThrow(() => assertMigrationClientsAllowed({
      MIG_SOURCE_URL: TEST_URL,
      MIG_SOURCE_SERVICE_KEY: TEST_KEY,
      MIG_TARGET_URL: 'https://chemctrl-test-target.supabase.co',
      MIG_TARGET_SERVICE_KEY: TEST_KEY,
    }));
  });

  it('Teste 5: scripts de manutenção abortam com a configuração local atual de produção', () => {
    const scripts = [
      'scripts/diag-unificacao-transbordo.mjs',
      'scripts/generate-chemflow-data-migration.mjs',
      'scripts/apply-sql-pg.mjs',
      'src/modules/transbordo/sql/update_operadores_nomes.mjs',
    ];

    for (const script of scripts) {
      const result = spawnSync(process.execPath, [resolve(root, script)], {
        cwd: root,
        encoding: 'utf8',
        timeout: 15000,
      });
      const output = `${result.stdout || ''}\n${result.stderr || ''}`;
      assert.notEqual(result.status, 0, `${script} deveria falhar`);
      assert.match(output, /bloqueou o acesso ao Supabase de produção|não utiliza o banco de produção/);
      assert.equal(output.includes(PRODUCTION_URL), false);
    }
  });

  it('Teste 5: getClients da migração recusa a origem de produção sem conectar', async () => {
    const { getClients } = await import('../../database/migration/lib/client.mjs');
    assert.throws(() => getClients(), (error) => {
      const message = String(error?.message || error);
      assert.match(message, /bloqueou o acesso ao Supabase de produção|Variáveis ausentes|não utiliza o banco de produção/);
      return true;
    });
  });

  it('load-test k6 não possui fallback para o host de produção', () => {
    const source = readFileSync(resolve(root, 'scripts/load-test-chemctrl.mjs'), 'utf8');
    assert.equal(source.includes(`https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`), false);
    assert.match(source, /SUPABASE_URL e SUPABASE_ANON_KEY/);
    assert.match(source, /bloqueou o acesso ao Supabase de produção/);
  });
});
