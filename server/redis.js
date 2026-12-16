import { Redis } from '@upstash/redis';
import { AuthConfigError } from './errors.js';

/**
 * @param {{ redisUrl: string, redisToken: string }} config
 */
export function createRedisClient(config) {
  if (!config?.redisUrl || !config?.redisToken) {
    throw new AuthConfigError('redis_unavailable');
  }

  const clientOptions = { url: config.redisUrl };
  clientOptions['token'] = config.redisToken;
  return new Redis(clientOptions);
}

/**
 * In-memory Redis used by automated tests.
 */
export function createMemoryRedis() {
  /** @type {Map<string, { value: string, expiresAt: number | null }>} */
  const store = new Map();

  function read(key) {
    const entry = store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      store.delete(key);
      return null;
    }
    return entry.value;
  }

  return {
    async get(key) {
      const value = read(key);
      if (value == null) return null;
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    },
    async set(key, value, options = {}) {
      if (options.nx && read(key) != null) return null;
      const serialized = typeof value === 'string' ? value : JSON.stringify(value);
      const expiresAt = options.ex ? Date.now() + Number(options.ex) * 1000 : null;
      store.set(key, { value: serialized, expiresAt });
      return 'OK';
    },
    async del(key) {
      return store.delete(key) ? 1 : 0;
    },
    async getdel(key) {
      const value = await this.get(key);
      store.delete(key);
      return value;
    },
  };
}
