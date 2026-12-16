import { AuthError } from '../../errors.js';
import { decryptSecret, encryptSecret } from '../../crypto/tokenCrypto.js';

export const CONNECTION_KEY = 'chemctrl:oauth:ms:connection';

/**
 * @param {Buffer} encryptionKey
 * @param {Record<string, any>} record
 */
function sealConnection(encryptionKey, record) {
  return {
    version: record.version,
    accountOid: record.accountOid,
    tenantId: record.tenantId,
    authorizedByUserId: record.authorizedByUserId,
    connectedAt: record.connectedAt,
    scopes: record.scopes,
    accessTokenExpiresAt: record.accessTokenExpiresAt,
    needsReauth: Boolean(record.needsReauth),
    accessToken: record.accessToken ? encryptSecret(encryptionKey, record.accessToken) : null,
    refreshToken: record.refreshToken ? encryptSecret(encryptionKey, record.refreshToken) : null,
  };
}

/**
 * @param {Buffer} encryptionKey
 * @param {Record<string, any>} stored
 */
function openConnection(encryptionKey, stored) {
  if (!stored || typeof stored !== 'object') return null;
  return {
    version: Number(stored.version || 1),
    accountOid: stored.accountOid || '',
    tenantId: stored.tenantId || '',
    authorizedByUserId: stored.authorizedByUserId || '',
    connectedAt: stored.connectedAt || '',
    scopes: stored.scopes || '',
    accessTokenExpiresAt: Number(stored.accessTokenExpiresAt || 0),
    needsReauth: Boolean(stored.needsReauth),
    accessToken: stored.accessToken ? decryptSecret(encryptionKey, stored.accessToken) : '',
    refreshToken: stored.refreshToken ? decryptSecret(encryptionKey, stored.refreshToken) : '',
  };
}

/**
 * @param {{ get: Function }} redis
 * @param {Buffer} encryptionKey
 */
export async function readConnection(redis, encryptionKey) {
  const stored = await redis.get(CONNECTION_KEY);
  if (!stored) return null;
  try {
    return openConnection(encryptionKey, stored);
  } catch {
    throw new AuthError('token_store_unreadable', 500);
  }
}

/**
 * @param {{ set: Function }} redis
 * @param {Buffer} encryptionKey
 * @param {Record<string, any>} record
 */
export async function writeConnection(redis, encryptionKey, record) {
  await redis.set(CONNECTION_KEY, sealConnection(encryptionKey, record));
}

/**
 * @param {{ del: Function }} redis
 */
export async function deleteConnection(redis) {
  await redis.del(CONNECTION_KEY);
}

/**
 * @param {string} accountOid
 */
export function maskAccountId(accountOid) {
  const value = String(accountOid || '');
  if (value.length < 4) return '';
  return value.slice(-4);
}
