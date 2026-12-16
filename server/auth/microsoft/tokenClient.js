import { AuthError } from '../../errors.js';

/**
 * @param {Record<string, string>} params
 */
function toFormBody(params) {
  return new URLSearchParams(params).toString();
}

/**
 * @param {Response} response
 */
async function readTokenResponse(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    const code = payload?.error === 'invalid_grant' ? 'invalid_grant' : 'token_exchange_failed';
    throw new AuthError(code, 502);
  }
  return payload;
}

/**
 * @param {{
 *   tenantId: string,
 *   clientId: string,
 *   clientSecret: string,
 *   redirectUri: string,
 *   scopes: string,
 *   fetchImpl?: typeof fetch,
 * }} config
 * @param {{ code: string, verifier: string }} input
 */
export async function exchangeAuthorizationCode(config, input) {
  const fetchImpl = config.fetchImpl || fetch;
  const response = await fetchImpl(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: toFormBody({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: config.redirectUri,
        code_verifier: input.verifier,
        scope: config.scopes,
      }),
    },
  );

  return readTokenResponse(response);
}

/**
 * @param {{
 *   tenantId: string,
 *   clientId: string,
 *   clientSecret: string,
 *   scopes: string,
 *   fetchImpl?: typeof fetch,
 * }} config
 * @param {string} refreshToken
 */
export async function refreshAccessToken(config, refreshToken) {
  const fetchImpl = config.fetchImpl || fetch;
  const response = await fetchImpl(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: toFormBody({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: config.scopes,
      }),
    },
  );

  return readTokenResponse(response);
}

/**
 * @param {string} accessToken
 * @param {typeof fetch} [fetchImpl]
 */
export async function fetchMicrosoftAccount(accessToken, fetchImpl = fetch) {
  const response = await fetchImpl('https://graph.microsoft.com/v1.0/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.id !== 'string' || !payload.id) {
    throw new AuthError('microsoft_account_unavailable', 502);
  }
  return {
    id: payload.id,
    displayName: typeof payload.displayName === 'string' ? payload.displayName : '',
  };
}
