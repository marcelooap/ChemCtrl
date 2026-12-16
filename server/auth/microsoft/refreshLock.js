import { createRandomToken } from './pkce.js';

export const REFRESH_LOCK_KEY = 'chemctrl:oauth:ms:refresh-lock';
const LOCK_TTL_SEC = 15;
const LOCK_WAIT_MS = 50;
const LOCK_ATTEMPTS = 40;

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * @param {{ set: Function, get: Function, del: Function }} redis
 * @returns {Promise<string | null>}
 */
export async function acquireRefreshLock(redis) {
  const token = createRandomToken(16);
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    const result = await redis.set(REFRESH_LOCK_KEY, token, { nx: true, ex: LOCK_TTL_SEC });
    if (result === 'OK') return token;
    await sleep(LOCK_WAIT_MS);
  }
  return null;
}

/**
 * @param {{ get: Function, del: Function }} redis
 * @param {string} token
 */
export async function releaseRefreshLock(redis, token) {
  const current = await redis.get(REFRESH_LOCK_KEY);
  if (current === token) {
    await redis.del(REFRESH_LOCK_KEY);
  }
}
