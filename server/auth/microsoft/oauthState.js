import { AuthError } from '../../errors.js';
import { decryptSecret, encryptSecret } from '../../crypto/tokenCrypto.js';
import { OAUTH_STATE_TTL_SEC } from '../../config/microsoftAuthConfig.js';
import { createPkcePair, createRandomToken } from './pkce.js';

export const STATE_KEY_PREFIX = 'chemctrl:oauth:ms:state:';

/**
 * @param {string} state
 */
export function stateKey(state) {
  return `${STATE_KEY_PREFIX}${state}`;
}

/**
 * @param {{
 *   redis: { set: Function },
 *   encryptionKey: Buffer,
 *   session: { sessionId: string, userId: string },
 * }} input
 */
export async function createOAuthState(input) {
  const pkce = createPkcePair();
  const state = createRandomToken(32);
  const nonce = createRandomToken(24);
  const payload = {
    sessionId: input.session.sessionId,
    userId: input.session.userId,
    verifier: pkce.verifier,
    nonce,
    createdAt: Date.now(),
  };

  await input.redis.set(
    stateKey(state),
    encryptSecret(input.encryptionKey, JSON.stringify(payload)),
    { ex: OAUTH_STATE_TTL_SEC },
  );

  return {
    state,
    nonce,
    challenge: pkce.challenge,
    method: pkce.method,
  };
}

/**
 * @param {{
 *   redis: { getdel: Function },
 *   encryptionKey: Buffer,
 *   state: string,
 *   cookieState: string,
 * }} input
 */
export async function consumeOAuthState(input) {
  if (!input.state || !input.cookieState || input.state !== input.cookieState) {
    throw new AuthError('oauth_state_invalid', 400);
  }

  const envelope = await input.redis.getdel(stateKey(input.state));
  if (!envelope) {
    throw new AuthError('oauth_state_invalid', 400);
  }

  let payload;
  try {
    payload = JSON.parse(decryptSecret(input.encryptionKey, envelope));
  } catch {
    throw new AuthError('oauth_state_invalid', 400);
  }

  if (!payload?.sessionId || !payload?.userId || !payload?.verifier || !payload?.nonce) {
    throw new AuthError('oauth_state_invalid', 400);
  }

  if (Date.now() - Number(payload.createdAt || 0) > OAUTH_STATE_TTL_SEC * 1000) {
    throw new AuthError('oauth_state_expired', 400);
  }

  return payload;
}
