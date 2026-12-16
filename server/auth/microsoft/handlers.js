import { AuthConfigError, AuthError } from '../../errors.js';
import { logAuthEvent } from '../../log.js';
import {
  buildStateCookie,
  clearStateCookie,
  getRequestUrl,
  getStateCookieName,
  readCookie,
  readMethod,
  readSessionId,
  redirect,
  sendJson,
  sendMethodNotAllowed,
} from '../../http.js';
import { OAUTH_STATE_TTL_SEC } from '../../config/microsoftAuthConfig.js';
import { validateChemCtrlSession } from '../chemctrlSession.js';
import { createMicrosoftAuthContext } from './context.js';
import { buildAuthorizationUrl } from './authorizeUrl.js';
import { consumeOAuthState, createOAuthState } from './oauthState.js';
import { exchangeAuthorizationCode, fetchMicrosoftAccount } from './tokenClient.js';
import { verifyMicrosoftIdToken } from './idToken.js';
import { assertAuthorizedMicrosoftAccount } from './accountGuard.js';
import { deleteConnection, maskAccountId, readConnection, writeConnection } from './tokenStore.js';

const CONFIG_RETURN_PATH = '/painel/configuracao';

function publicError(error) {
  if (error instanceof AuthError) {
    return { status: error.status, error: error.code };
  }
  return { status: 500, error: 'microsoft_auth_failed' };
}

function sendFailure(res, error, event) {
  const failure = publicError(error);
  logAuthEvent(event, failure.error);
  sendJson(res, failure.status, { ok: false, error: failure.error });
}

function callbackRedirect(reason) {
  const params = new URLSearchParams({ microsoft: reason === 'connected' ? 'connected' : 'error' });
  if (reason !== 'connected') params.set('reason', reason);
  return `${CONFIG_RETURN_PATH}?${params.toString()}`;
}

async function requireAdmin(req, context) {
  return validateChemCtrlSession(
    {
      supabaseUrl: context.config.supabaseUrl,
      supabaseAnonKey: context.config.supabaseAnonKey,
      fetchImpl: context.fetchImpl,
    },
    readSessionId(req),
  );
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
export async function handleMicrosoftStart(req, res) {
  if (readMethod(req) !== 'POST') {
    sendMethodNotAllowed(res, 'POST');
    return;
  }

  try {
    const context = createMicrosoftAuthContext();
    const session = await requireAdmin(req, context);
    const oauth = await createOAuthState({
      redis: context.redis,
      encryptionKey: context.config.encryptionKey,
      session,
    });

    res.setHeader(
      'Set-Cookie',
      buildStateCookie(oauth.state, {
        maxAgeSec: OAUTH_STATE_TTL_SEC,
        secure: context.config.secureCookies,
      }),
    );
    sendJson(res, 200, {
      ok: true,
      authorizationUrl: buildAuthorizationUrl(context.config, oauth),
    });
  } catch (error) {
    sendFailure(res, error, 'start_failed');
  }
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
export async function handleMicrosoftCallback(req, res) {
  if (readMethod(req) !== 'GET') {
    sendMethodNotAllowed(res, 'GET');
    return;
  }

  let secureCookies = true;

  try {
    const context = createMicrosoftAuthContext();
    secureCookies = context.config.secureCookies;
    const url = getRequestUrl(req);
    const microsoftError = url.searchParams.get('error');
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const cookieState = readCookie(req, getStateCookieName());

    res.setHeader('Set-Cookie', clearStateCookie(secureCookies));

    if (microsoftError || !code) {
      if (state && cookieState && state === cookieState) {
        await context.redis.getdel(`chemctrl:oauth:ms:state:${state}`);
      }
      redirect(res, callbackRedirect('denied'));
      return;
    }

    const pending = await consumeOAuthState({
      redis: context.redis,
      encryptionKey: context.config.encryptionKey,
      state,
      cookieState,
    });

    const tokenResponse = await exchangeAuthorizationCode(
      { ...context.config, fetchImpl: context.fetchImpl },
      { code, verifier: pending.verifier },
    );

    const identity = await verifyMicrosoftIdToken({
      idToken: tokenResponse.id_token,
      tenantId: context.config.tenantId,
      clientId: context.config.clientId,
      nonce: pending.nonce,
      jwks: context.jwks,
    });
    assertAuthorizedMicrosoftAccount(identity.oid, context.config.allowedAccountId);

    const account = await fetchMicrosoftAccount(tokenResponse.access_token, context.fetchImpl);
    assertAuthorizedMicrosoftAccount(account.id, context.config.allowedAccountId);

    if (!tokenResponse.refresh_token) {
      throw new AuthError('refresh_token_missing', 502);
    }

    const expiresIn = Number(tokenResponse.expires_in || 3600);
    await writeConnection(context.redis, context.config.encryptionKey, {
      version: 1,
      accountOid: identity.oid.toLowerCase(),
      tenantId: identity.tid || context.config.tenantId,
      authorizedByUserId: pending.userId,
      connectedAt: new Date().toISOString(),
      scopes: tokenResponse.scope || context.config.scopes,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      accessTokenExpiresAt: Date.now() + expiresIn * 1000,
      needsReauth: false,
    });

    redirect(res, callbackRedirect('connected'));
  } catch (error) {
    const failure = publicError(error);
    logAuthEvent('callback_failed', failure.error);
    try {
      res.setHeader('Set-Cookie', clearStateCookie(secureCookies));
    } catch {
      // The redirect still has to complete without exposing internals.
    }
    redirect(res, callbackRedirect(failure.error === 'microsoft_account_not_allowed' ? 'account' : 'callback'));
  }
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
export async function handleMicrosoftStatus(req, res) {
  const method = readMethod(req);
  if (method !== 'GET' && method !== 'HEAD') {
    sendMethodNotAllowed(res, 'GET, HEAD');
    return;
  }

  try {
    const context = createMicrosoftAuthContext();
    await requireAdmin(req, context);
    const connection = await readConnection(context.redis, context.config.encryptionKey);
    const payload = {
      ok: true,
      connected: Boolean(connection?.refreshToken) && !connection?.needsReauth,
      needsReauth: Boolean(connection?.needsReauth),
      accountSuffix: connection ? maskAccountId(connection.accountOid) : '',
      expiresAt: connection?.accessTokenExpiresAt
        ? new Date(connection.accessTokenExpiresAt).toISOString()
        : null,
    };

    if (method === 'HEAD') {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).end();
      return;
    }

    sendJson(res, 200, payload);
  } catch (error) {
    sendFailure(res, error, 'status_failed');
  }
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
export async function handleMicrosoftLogout(req, res) {
  if (readMethod(req) !== 'POST') {
    sendMethodNotAllowed(res, 'POST');
    return;
  }

  try {
    const context = createMicrosoftAuthContext();
    await requireAdmin(req, context);
    await deleteConnection(context.redis);
    sendJson(res, 200, { ok: true, connected: false });
  } catch (error) {
    sendFailure(res, error, 'logout_failed');
  }
}

export function isConfigurationError(error) {
  return error instanceof AuthConfigError;
}
