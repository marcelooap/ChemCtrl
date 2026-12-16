import { readMicrosoftAuthConfig } from '../../config/microsoftAuthConfig.js';
import { createRedisClient } from '../../redis.js';
import { createMicrosoftJwks } from './idToken.js';
import { getMicrosoftAuthRuntime } from './runtime.js';

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function createMicrosoftAuthContext(env = process.env) {
  const override = getMicrosoftAuthRuntime();
  if (override) return override;

  const config = readMicrosoftAuthConfig(env);
  return {
    config,
    redis: createRedisClient(config),
    fetchImpl: fetch,
    jwks: createMicrosoftJwks(config.tenantId),
  };
}
