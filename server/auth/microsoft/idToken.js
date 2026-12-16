import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AuthError } from '../../errors.js';

/**
 * @param {string} tenantId
 */
export function createMicrosoftJwks(tenantId) {
  return createRemoteJWKSet(
    new URL(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/discovery/v2.0/keys`),
  );
}

/**
 * @param {{
 *   idToken: string,
 *   tenantId: string,
 *   clientId: string,
 *   nonce: string,
 *   jwks: unknown,
 * }} input
 */
export async function verifyMicrosoftIdToken(input) {
  if (!input.idToken) {
    throw new AuthError('id_token_missing', 401);
  }

  let payload;
  try {
    const verified = await jwtVerify(input.idToken, input.jwks, {
      audience: input.clientId,
      issuer: `https://login.microsoftonline.com/${input.tenantId}/v2.0`,
    });
    payload = verified.payload;
  } catch {
    throw new AuthError('id_token_invalid', 401);
  }

  if (payload.nonce !== input.nonce) {
    throw new AuthError('id_token_invalid', 401);
  }

  const oid = typeof payload.oid === 'string' ? payload.oid : '';
  const tid = typeof payload.tid === 'string' ? payload.tid : '';
  if (!oid) {
    throw new AuthError('id_token_invalid', 401);
  }

  return { oid, tid };
}
