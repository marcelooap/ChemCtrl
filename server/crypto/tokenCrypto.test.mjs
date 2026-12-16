import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { decryptSecret, encryptSecret } from './tokenCrypto.js';

describe('AES-256-GCM token encryption', () => {
  const key = randomBytes(32);

  it('round-trips a secret without exposing plaintext in the envelope', () => {
    const envelope = encryptSecret(key, 'refresh-token-value');
    assert.equal(envelope.v, 1);
    assert.equal(JSON.stringify(envelope).includes('refresh-token-value'), false);
    assert.equal(decryptSecret(key, envelope), 'refresh-token-value');
  });

  it('rejects a tampered envelope', () => {
    const envelope = encryptSecret(key, 'refresh-token-value');
    envelope.ct = Buffer.from('tampered').toString('base64');
    assert.throws(() => decryptSecret(key, envelope), /token_decrypt_failed/);
  });

  it('rejects a different key', () => {
    const envelope = encryptSecret(key, 'refresh-token-value');
    assert.throws(() => decryptSecret(randomBytes(32), envelope), /token_decrypt_failed/);
  });
});
