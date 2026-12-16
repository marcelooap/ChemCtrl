import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';

import { handleMicrosoftCallback, handleMicrosoftLogout, handleMicrosoftStart, handleMicrosoftStatus } from './handlers.js';
import { setMicrosoftAuthRuntime } from './runtime.js';
import { createMemoryRedis } from '../../redis.js';
import { readMicrosoftAuthConfig } from '../../config/microsoftAuthConfig.js';
import { getValidAccessToken } from './tokenService.js';
import { readConnection, writeConnection } from './tokenStore.js';
import { CONNECTION_KEY } from './tokenStore.js';
import { PRODUCTION_SUPABASE_PROJECT_REF } from '../../supabaseGuard.js';

const ALLOWED_OID = '11111111-1111-4111-8111-111111111111';
const OTHER_OID = '22222222-2222-4222-8222-222222222222';
const TENANT_ID = '33333333-3333-4333-8333-333333333333';
const CLIENT_ID = '44444444-4444-4444-8444-444444444444';
const CLIENT_SECRET = 'server-client-secret-value';
const SESSION_ID = 'session-admin';

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

function readCookieValue(setCookie) {
  return decodeURIComponent(String(setCookie).split(';')[0].split('=').slice(1).join('='));
}

function assertNoSecrets(payload) {
  const text = JSON.stringify(payload ?? {});
  for (const secret of [CLIENT_SECRET, 'access-token-value', 'refresh-token-value', 'rotated-refresh-token']) {
    assert.equal(text.includes(secret), false, `response leaked ${secret}`);
  }
  assert.equal(text.includes('refresh_token'), false);
  assert.equal(text.includes('access_token'), false);
}

async function createIdentity(oid = ALLOWED_OID) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-key';
  jwk.alg = 'RS256';
  jwk.use = 'sig';

  return {
    jwks: createLocalJWKSet({ keys: [jwk] }),
    async sign(nonce) {
      return new SignJWT({ oid, tid: TENANT_ID, nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(`https://login.microsoftonline.com/${TENANT_ID}/v2.0`)
        .setAudience(CLIENT_ID)
        .setExpirationTime('5m')
        .sign(privateKey);
    },
  };
}

function createConfig() {
  return {
    tenantId: TENANT_ID,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: 'https://chemctrl-git-main-teste-marceloapfh-8999s-projects.vercel.app/api/auth/microsoft/callback',
    allowedAccountId: ALLOWED_OID,
    encryptionKey: randomBytes(32),
    redisUrl: 'https://example.upstash.io',
    redisToken: 'redis-token',
    supabaseUrl: 'https://chemctrl-test.supabase.co',
    supabaseAnonKey: 'test-anon-key',
    secureCookies: true,
    scopes: 'openid profile offline_access User.Read Files.ReadWrite',
  };
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

async function createRuntime(options = {}) {
  const identity = options.identity || await createIdentity(options.oid || ALLOWED_OID);
  const redis = createMemoryRedis();
  const config = createConfig();
  const calls = { refresh: 0, token: 0 };

  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('/rest/v1/rpc/validate_session')) {
      const body = JSON.parse(init.body || '{}');
      if (body.p_session_id !== SESSION_ID) return jsonResponse(200, null);
      if (options.session === 'user') {
        return jsonResponse(200, {
          session_id: SESSION_ID,
          user_id: 'user-1',
          nivel_acesso: 'Operacional',
          perfil: { slug: 'operacional' },
        });
      }
      return jsonResponse(200, {
        session_id: SESSION_ID,
        user_id: 'user-admin',
        nivel_acesso: 'Administrador',
        perfil_id: 'perfil_administrador',
        perfil: { id: 'perfil_administrador', slug: 'administrador' },
      });
    }

    if (target.includes('/oauth2/v2.0/token')) {
      const params = new URLSearchParams(init.body);
      if (params.get('grant_type') === 'refresh_token') {
        calls.refresh += 1;
        if (options.refreshDelayMs) {
          await new Promise((resolve) => setTimeout(resolve, options.refreshDelayMs));
        }
        if (options.refreshError === 'invalid_grant') {
          return jsonResponse(400, { error: 'invalid_grant' });
        }
        return jsonResponse(200, {
          access_token: 'rotated-access-token',
          refresh_token: 'rotated-refresh-token',
          expires_in: 3600,
          scope: config.scopes,
        });
      }

      calls.token += 1;
      const nonce = options.nonceFromState?.() || options.nonce;
      return jsonResponse(200, {
        access_token: 'access-token-value',
        refresh_token: 'refresh-token-value',
        expires_in: 3600,
        scope: config.scopes,
        id_token: await identity.sign(nonce),
      });
    }

    if (target.includes('graph.microsoft.com/v1.0/me')) {
      return jsonResponse(200, { id: options.graphOid || options.oid || ALLOWED_OID, displayName: 'Admin' });
    }

    throw new Error(`unexpected fetch ${target}`);
  };

  const runtime = { config, redis, fetchImpl, jwks: identity.jwks, calls, identity };
  setMicrosoftAuthRuntime(runtime);
  return runtime;
}

afterEach(() => {
  setMicrosoftAuthRuntime(null);
});

describe('Microsoft OAuth handlers', () => {
  it('rejects start without a ChemCtrl session', async () => {
    await createRuntime();
    const res = createResponse();
    await handleMicrosoftStart({ method: 'POST', headers: {} }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, 'session_required');
    assertNoSecrets(res.body);
  });

  it('rejects a non-admin session', async () => {
    await createRuntime({ session: 'user' });
    const res = createResponse();
    await handleMicrosoftStart({
      method: 'POST',
      headers: { 'x-session-id': SESSION_ID },
    }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error, 'admin_required');
  });

  it('starts PKCE authorization for an administrator', async () => {
    const runtime = await createRuntime();
    const res = createResponse();
    await handleMicrosoftStart({
      method: 'POST',
      headers: { 'x-session-id': SESSION_ID },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    const authorizationUrl = new URL(res.body.authorizationUrl);
    assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(authorizationUrl.searchParams.get('code_challenge'));
    assert.ok(authorizationUrl.searchParams.get('state'));
    assert.match(String(res.headers['Set-Cookie']), /HttpOnly/);
    assert.match(String(res.headers['Set-Cookie']), /SameSite=Lax/);
    assertNoSecrets(res.body);
    assert.equal(runtime.calls.token, 0);
  });

  it('completes the callback once and stores encrypted tokens', async () => {
    const runtime = await createRuntime();
    let nonce = '';
    runtime.fetchImpl = async (url, init = {}) => {
      const target = String(url);
      if (target.includes('/oauth2/v2.0/token')) {
        runtime.calls.token += 1;
        return jsonResponse(200, {
          access_token: 'access-token-value',
          refresh_token: 'refresh-token-value',
          expires_in: 3600,
          id_token: await runtime.identity.sign(nonce),
        });
      }
      if (target.includes('/rest/v1/rpc/validate_session')) {
        return jsonResponse(200, {
          session_id: SESSION_ID,
          user_id: 'user-admin',
          nivel_acesso: 'Administrador',
          perfil: { slug: 'administrador', id: 'perfil_administrador' },
        });
      }
      if (target.includes('graph.microsoft.com')) {
        return jsonResponse(200, { id: ALLOWED_OID });
      }
      throw new Error(target);
    };

    const startRes = createResponse();
    await handleMicrosoftStart({
      method: 'POST',
      headers: { 'x-session-id': SESSION_ID },
    }, startRes);

    const authorizationUrl = new URL(startRes.body.authorizationUrl);
    const state = authorizationUrl.searchParams.get('state');
    nonce = authorizationUrl.searchParams.get('nonce');
    const cookie = readCookieValue(startRes.headers['Set-Cookie']);

    const callbackRes = createResponse();
    await handleMicrosoftCallback({
      method: 'GET',
      url: `/api/auth/microsoft/callback?code=auth-code&state=${state}`,
      headers: {
        host: 'chemctrl-git-main-teste-marceloapfh-8999s-projects.vercel.app',
        cookie: `chemctrl_ms_oauth_state=${cookie}`,
      },
    }, callbackRes);

    assert.equal(callbackRes.statusCode, 302);
    assert.equal(callbackRes.headers.Location, '/painel/configuracao?microsoft=connected');

    const stored = await runtime.redis.get(CONNECTION_KEY);
    const storedText = JSON.stringify(stored);
    assert.equal(storedText.includes('access-token-value'), false);
    assert.equal(storedText.includes('refresh-token-value'), false);

    const connection = await readConnection(runtime.redis, runtime.config.encryptionKey);
    assert.equal(connection.refreshToken, 'refresh-token-value');
    assert.equal(connection.accountOid, ALLOWED_OID);

    const replayRes = createResponse();
    await handleMicrosoftCallback({
      method: 'GET',
      url: `/api/auth/microsoft/callback?code=auth-code&state=${state}`,
      headers: {
        host: 'chemctrl-git-main-teste-marceloapfh-8999s-projects.vercel.app',
        cookie: `chemctrl_ms_oauth_state=${cookie}`,
      },
    }, replayRes);
    assert.equal(replayRes.statusCode, 302);
    assert.match(replayRes.headers.Location, /microsoft=error/);
  });

  it('rejects a callback with a mismatched state cookie', async () => {
    const runtime = await createRuntime();
    const startRes = createResponse();
    await handleMicrosoftStart({
      method: 'POST',
      headers: { 'x-session-id': SESSION_ID },
    }, startRes);
    const state = new URL(startRes.body.authorizationUrl).searchParams.get('state');

    const callbackRes = createResponse();
    await handleMicrosoftCallback({
      method: 'GET',
      url: `/api/auth/microsoft/callback?code=auth-code&state=${state}`,
      headers: {
        host: 'localhost',
        cookie: 'chemctrl_ms_oauth_state=other-state',
      },
    }, callbackRes);

    assert.match(callbackRes.headers.Location, /microsoft=error/);
    assert.equal(await runtime.redis.get(CONNECTION_KEY), null);
  });

  it('rejects a Microsoft account that is not the authorized oid', async () => {
    const runtime = await createRuntime({ oid: OTHER_OID, graphOid: OTHER_OID });
    let nonce = '';
    const originalFetch = runtime.fetchImpl;
    runtime.fetchImpl = async (url, init) => {
      if (String(url).includes('/oauth2/v2.0/token')) {
        return jsonResponse(200, {
          access_token: 'access-token-value',
          refresh_token: 'refresh-token-value',
          expires_in: 3600,
          id_token: await runtime.identity.sign(nonce),
        });
      }
      return originalFetch(url, init);
    };

    const startRes = createResponse();
    await handleMicrosoftStart({
      method: 'POST',
      headers: { 'x-session-id': SESSION_ID },
    }, startRes);
    const authorizationUrl = new URL(startRes.body.authorizationUrl);
    nonce = authorizationUrl.searchParams.get('nonce');
    const state = authorizationUrl.searchParams.get('state');
    const cookie = readCookieValue(startRes.headers['Set-Cookie']);

    const callbackRes = createResponse();
    await handleMicrosoftCallback({
      method: 'GET',
      url: `/api/auth/microsoft/callback?code=auth-code&state=${state}`,
      headers: {
        host: 'localhost',
        cookie: `chemctrl_ms_oauth_state=${cookie}`,
      },
    }, callbackRes);

    assert.match(callbackRes.headers.Location, /reason=account/);
    assert.equal(await runtime.redis.get(CONNECTION_KEY), null);
  });

  it('returns status and disconnects without exposing tokens', async () => {
    const runtime = await createRuntime();
    await writeConnection(runtime.redis, runtime.config.encryptionKey, {
      version: 1,
      accountOid: ALLOWED_OID,
      tenantId: TENANT_ID,
      authorizedByUserId: 'user-admin',
      connectedAt: new Date().toISOString(),
      scopes: runtime.config.scopes,
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
      accessTokenExpiresAt: Date.now() + 3600_000,
      needsReauth: false,
    });

    const statusRes = createResponse();
    await handleMicrosoftStatus({
      method: 'GET',
      headers: { 'x-session-id': SESSION_ID },
    }, statusRes);
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.connected, true);
    assert.equal(statusRes.body.accountSuffix, '1111');
    assertNoSecrets(statusRes.body);

    const logoutRes = createResponse();
    await handleMicrosoftLogout({
      method: 'POST',
      headers: { 'x-session-id': SESSION_ID },
    }, logoutRes);
    assert.equal(logoutRes.statusCode, 200);
    assert.equal(logoutRes.body.connected, false);
    assert.equal(await runtime.redis.get(CONNECTION_KEY), null);
  });
});

describe('Microsoft token refresh', () => {
  it('refreshes an expired access token and rotates the refresh token', async () => {
    const runtime = await createRuntime();
    await writeConnection(runtime.redis, runtime.config.encryptionKey, {
      version: 1,
      accountOid: ALLOWED_OID,
      tenantId: TENANT_ID,
      authorizedByUserId: 'user-admin',
      connectedAt: new Date().toISOString(),
      scopes: runtime.config.scopes,
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
      accessTokenExpiresAt: Date.now() - 1000,
      needsReauth: false,
    });

    const accessToken = await getValidAccessToken(
      { ...runtime.config, fetchImpl: runtime.fetchImpl },
      runtime.redis,
    );
    assert.equal(accessToken, 'rotated-access-token');
    const connection = await readConnection(runtime.redis, runtime.config.encryptionKey);
    assert.equal(connection.refreshToken, 'rotated-refresh-token');
    assert.equal(runtime.calls.refresh, 1);
  });

  it('serializes concurrent refresh requests', async () => {
    const runtime = await createRuntime({ refreshDelayMs: 80 });
    await writeConnection(runtime.redis, runtime.config.encryptionKey, {
      version: 1,
      accountOid: ALLOWED_OID,
      tenantId: TENANT_ID,
      authorizedByUserId: 'user-admin',
      connectedAt: new Date().toISOString(),
      scopes: runtime.config.scopes,
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
      accessTokenExpiresAt: Date.now() - 1000,
      needsReauth: false,
    });

    const config = { ...runtime.config, fetchImpl: runtime.fetchImpl };
    const [first, second] = await Promise.all([
      getValidAccessToken(config, runtime.redis),
      getValidAccessToken(config, runtime.redis),
    ]);

    assert.equal(first, 'rotated-access-token');
    assert.equal(second, 'rotated-access-token');
    assert.equal(runtime.calls.refresh, 1);
  });

  it('marks the connection for reauthorization after invalid_grant', async () => {
    const runtime = await createRuntime({ refreshError: 'invalid_grant' });
    await writeConnection(runtime.redis, runtime.config.encryptionKey, {
      version: 1,
      accountOid: ALLOWED_OID,
      tenantId: TENANT_ID,
      authorizedByUserId: 'user-admin',
      connectedAt: new Date().toISOString(),
      scopes: runtime.config.scopes,
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
      accessTokenExpiresAt: Date.now() - 1000,
      needsReauth: false,
    });

    await assert.rejects(
      () => getValidAccessToken({ ...runtime.config, fetchImpl: runtime.fetchImpl }, runtime.redis),
      /microsoft_reauth_required/,
    );
    const connection = await readConnection(runtime.redis, runtime.config.encryptionKey);
    assert.equal(connection.needsReauth, true);
  });
});

describe('Microsoft auth configuration', () => {
  it('fails closed when a required server variable is missing', () => {
    assert.throws(() => readMicrosoftAuthConfig({}), /configuration_unavailable/);
  });

  it('rejects production Supabase credentials', () => {
    const key = randomBytes(32).toString('base64');
    assert.throws(() => readMicrosoftAuthConfig({
      MICROSOFT_TENANT_ID: TENANT_ID,
      MICROSOFT_CLIENT_ID: CLIENT_ID,
      MICROSOFT_CLIENT_SECRET: CLIENT_SECRET,
      MICROSOFT_REDIRECT_URI: 'https://chemctrl-git-main-teste-marceloapfh-8999s-projects.vercel.app/api/auth/microsoft/callback',
      MICROSOFT_ALLOWED_ACCOUNT_ID: ALLOWED_OID,
      TOKEN_ENCRYPTION_KEY: key,
      KV_REST_API_URL: 'https://example.upstash.io',
      KV_REST_API_TOKEN: 'redis-write-token',
      SUPABASE_URL: `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
      SUPABASE_ANON_KEY: 'test-anon-key',
    }), /production_supabase_blocked/);
  });
});
