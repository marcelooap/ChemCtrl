import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AuthError } from '../errors.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const ENVELOPE_VERSION = 1;

/**
 * @param {Buffer} key
 * @param {string} plaintext
 * @returns {{ v: number, iv: string, tag: string, ct: string }}
 */
export function encryptSecret(key, plaintext) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new AuthError('encryption_key_invalid', 503);
  }
  if (typeof plaintext !== 'string' || !plaintext) {
    throw new AuthError('encryption_input_invalid', 500);
  }

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: ENVELOPE_VERSION,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ciphertext.toString('base64'),
  };
}

/**
 * @param {Buffer} key
 * @param {{ v?: number, iv?: string, tag?: string, ct?: string }} envelope
 * @returns {string}
 */
export function decryptSecret(key, envelope) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new AuthError('encryption_key_invalid', 503);
  }
  if (!envelope || envelope.v !== ENVELOPE_VERSION || !envelope.iv || !envelope.tag || !envelope.ct) {
    throw new AuthError('token_envelope_invalid', 500);
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ct, 'base64')),
      decipher.final(),
    ]);
    return plaintext.toString('utf8');
  } catch {
    throw new AuthError('token_decrypt_failed', 500);
  }
}
