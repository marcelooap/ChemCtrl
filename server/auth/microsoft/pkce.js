import { createHash, randomBytes } from 'node:crypto';

/**
 * @param {Buffer} buffer
 * @returns {string}
 */
export function toBase64Url(buffer) {
  return buffer.toString('base64url');
}

/**
 * @returns {string}
 */
export function createRandomToken(size = 32) {
  return toBase64Url(randomBytes(size));
}

/**
 * @returns {{ verifier: string, challenge: string, method: 'S256' }}
 */
export function createPkcePair() {
  const verifier = createRandomToken(32);
  const challenge = toBase64Url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge, method: 'S256' };
}
