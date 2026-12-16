import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { createPkcePair } from './pkce.js';

describe('PKCE', () => {
  it('creates an S256 challenge from the verifier', () => {
    const pair = createPkcePair();
    const expected = createHash('sha256').update(pair.verifier).digest('base64url');

    assert.equal(pair.method, 'S256');
    assert.equal(pair.challenge, expected);
    assert.ok(pair.verifier.length >= 43);
  });
});
