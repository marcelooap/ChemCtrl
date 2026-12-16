import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  isAdminSession,
  normalizeValidatedSession,
  validateChemCtrlSession,
} from './chemctrlSession.js';
import { PRODUCTION_SUPABASE_PROJECT_REF } from '../supabaseGuard.js';

const TEST_URL = 'https://chemctrl-test.supabase.co';
const TEST_KEY = 'test-anon-key';

function adminPayload() {
  return {
    session_id: 'session-admin',
    user_id: 'user-admin',
    nivel_acesso: 'Administrador',
    perfil_id: 'perfil_administrador',
    perfil: { id: 'perfil_administrador', slug: 'administrador' },
  };
}

describe('ChemCtrl session validation', () => {
  it('normalizes flat and nested validate_session payloads', () => {
    const flat = normalizeValidatedSession(adminPayload());
    const nested = normalizeValidatedSession({
      session_id: 'session-admin',
      user: {
        id: 'user-admin',
        status: 'Ativo',
        nivel_acesso: 'Administrador',
        perfil: { id: 'perfil_administrador', slug: 'administrador' },
      },
    });

    assert.equal(flat.userId, 'user-admin');
    assert.equal(nested.userId, 'user-admin');
    assert.equal(isAdminSession(flat), true);
    assert.equal(isAdminSession(nested), true);
  });

  it('rejects a non-admin session', async () => {
    await assert.rejects(
      () => validateChemCtrlSession({
        supabaseUrl: TEST_URL,
        supabaseAnonKey: TEST_KEY,
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({
            session_id: 'session-user',
            user_id: 'user-1',
            nivel_acesso: 'Operacional',
            perfil: { slug: 'operacional' },
          }),
        }),
      }, 'session-user'),
      /admin_required/,
    );
  });

  it('rejects a missing session id', async () => {
    await assert.rejects(
      () => validateChemCtrlSession({
        supabaseUrl: TEST_URL,
        supabaseAnonKey: TEST_KEY,
        fetchImpl: async () => ({ ok: true, json: async () => null }),
      }, ''),
      /session_required/,
    );
  });

  it('blocks the production Supabase project', async () => {
    await assert.rejects(
      () => validateChemCtrlSession({
        supabaseUrl: `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
        supabaseAnonKey: TEST_KEY,
        fetchImpl: async () => {
          throw new Error('should not call production');
        },
      }, 'session-admin'),
      /production_supabase_blocked/,
    );
  });
});
