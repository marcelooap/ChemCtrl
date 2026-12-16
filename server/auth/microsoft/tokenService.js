import { AuthError } from '../../errors.js';
import { ACCESS_TOKEN_SKEW_MS } from '../../config/microsoftAuthConfig.js';
import { refreshAccessToken } from './tokenClient.js';
import { acquireRefreshLock, releaseRefreshLock } from './refreshLock.js';
import { readConnection, writeConnection } from './tokenStore.js';

function isAccessTokenFresh(connection, now = Date.now()) {
  return Boolean(
    connection?.accessToken &&
    connection.accessTokenExpiresAt - ACCESS_TOKEN_SKEW_MS > now &&
    !connection.needsReauth,
  );
}

/**
 * @param {Record<string, any>} config
 * @param {{ get: Function, set: Function, del: Function }} redis
 */
export async function getValidAccessToken(config, redis) {
  const current = await readConnection(redis, config.encryptionKey);
  if (!current?.refreshToken) {
    throw new AuthError('microsoft_not_connected', 409);
  }
  if (current.needsReauth) {
    throw new AuthError('microsoft_reauth_required', 409);
  }
  if (isAccessTokenFresh(current)) {
    return current.accessToken;
  }

  const lockToken = await acquireRefreshLock(redis);
  if (!lockToken) {
    throw new AuthError('refresh_lock_timeout', 503);
  }

  try {
    const latest = await readConnection(redis, config.encryptionKey);
    if (!latest?.refreshToken) {
      throw new AuthError('microsoft_not_connected', 409);
    }
    if (latest.needsReauth) {
      throw new AuthError('microsoft_reauth_required', 409);
    }
    if (isAccessTokenFresh(latest)) {
      return latest.accessToken;
    }

    let refreshed;
    try {
      refreshed = await refreshAccessToken(config, latest.refreshToken);
    } catch (error) {
      if (error instanceof AuthError && error.code === 'invalid_grant') {
        await writeConnection(redis, config.encryptionKey, {
          ...latest,
          version: latest.version + 1,
          accessToken: '',
          needsReauth: true,
        });
        throw new AuthError('microsoft_reauth_required', 409);
      }
      throw error;
    }

    const nextRefresh = refreshed.refresh_token || latest.refreshToken;
    const expiresIn = Number(refreshed.expires_in || 3600);
    await writeConnection(redis, config.encryptionKey, {
      ...latest,
      version: latest.version + 1,
      accessToken: refreshed.access_token,
      refreshToken: nextRefresh,
      accessTokenExpiresAt: Date.now() + expiresIn * 1000,
      needsReauth: false,
      scopes: refreshed.scope || latest.scopes,
    });

    return refreshed.access_token;
  } finally {
    await releaseRefreshLock(redis, lockToken);
  }
}
