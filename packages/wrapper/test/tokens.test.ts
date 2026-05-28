import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateSessionId, generateToken, hashToken } from '../auth/tokens.ts';

describe('generateToken', () => {
  it('returns a 64-character hex string (32 random bytes)', () => {
    for (let i = 0; i < 50; i++) {
      const t = generateToken();
      assert.equal(t.length, 64);
      assert.match(t, /^[0-9a-f]{64}$/);
    }
  });

  it('does not collide across many invocations', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) seen.add(generateToken());
    assert.equal(seen.size, 500);
  });
});

describe('hashToken', () => {
  it('produces a deterministic SHA-256 hex digest of the input', () => {
    const a = hashToken('hello');
    const b = hashToken('hello');
    assert.equal(a, b);
    assert.equal(a.length, 64);
    assert.match(a, /^[0-9a-f]{64}$/);
  });

  it('returns different digests for different inputs', () => {
    assert.notEqual(hashToken('a'), hashToken('b'));
    assert.notEqual(hashToken('abc'), hashToken('abc '));
  });

  it('is not the same as the original token (i.e. it is not the identity)', () => {
    const t = generateToken();
    assert.notEqual(hashToken(t), t);
  });
});

describe('generateSessionId', () => {
  it('is a 64-character hex string and is unique across invocations', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = generateSessionId();
      assert.match(id, /^[0-9a-f]{64}$/);
      seen.add(id);
    }
    assert.equal(seen.size, 200);
  });
});
