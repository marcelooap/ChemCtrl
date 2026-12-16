/**
 * @param {{
 *   tenantId: string,
 *   clientId: string,
 *   redirectUri: string,
 *   scopes: string,
 * }} config
 * @param {{ state: string, nonce: string, challenge: string, method: string }} oauth
 */
export function buildAuthorizationUrl(config, oauth) {
  const url = new URL(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/authorize`,
  );
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', config.scopes);
  url.searchParams.set('state', oauth.state);
  url.searchParams.set('nonce', oauth.nonce);
  url.searchParams.set('code_challenge', oauth.challenge);
  url.searchParams.set('code_challenge_method', oauth.method);
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}
