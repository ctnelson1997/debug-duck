import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildClassCode, normalizePrefix, randomSuffix } from '../classCode.ts';

const ALPHABET = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/;

describe('normalizePrefix', () => {
  it('falls back to CLASS when the input is empty/undefined/whitespace', () => {
    assert.equal(normalizePrefix(undefined), 'CLASS');
    assert.equal(normalizePrefix(''), 'CLASS');
    assert.equal(normalizePrefix('   '), 'CLASS');
  });

  it('uppercases letters and keeps digits and dashes', () => {
    assert.equal(normalizePrefix('cs101'), 'CS101');
    assert.equal(normalizePrefix('cs-101'), 'CS-101');
  });

  it('strips characters outside [A-Z0-9-]', () => {
    assert.equal(normalizePrefix('cs 101!'), 'CS101');
    assert.equal(normalizePrefix('intro/to/prog'), 'INTROTOPROG');
    assert.equal(normalizePrefix('数学-101'), '-101'.replace(/^-/, '') || 'CLASS');
  });

  it('collapses runs of dashes and trims leading/trailing dashes', () => {
    assert.equal(normalizePrefix('---cs--101---'), 'CS-101');
    assert.equal(normalizePrefix('--'), 'CLASS');
  });

  it('caps the prefix at 16 characters', () => {
    const long = 'a'.repeat(50);
    const out = normalizePrefix(long);
    assert.equal(out.length, 16);
    assert.equal(out, 'A'.repeat(16));
  });
});

describe('randomSuffix', () => {
  it('returns a 4-character string drawn from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const s = randomSuffix();
      assert.equal(s.length, 4);
      assert.match(s, ALPHABET);
    }
  });

  it('contains no easily-confused characters (0/O/1/I/L)', () => {
    for (let i = 0; i < 200; i++) {
      const s = randomSuffix();
      assert.ok(!/[01OIL]/.test(s), `suffix ${s} contains a forbidden character`);
    }
  });

  it('has reasonable entropy — 200 draws should yield well over 100 unique values', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(randomSuffix());
    assert.ok(seen.size > 100, `expected lots of unique suffixes, got ${seen.size}`);
  });
});

describe('buildClassCode', () => {
  it('joins a normalized prefix with a random 4-char suffix via a single dash', () => {
    const code = buildClassCode('cs 101');
    assert.match(code, /^CS101-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
  });

  it('uses CLASS as the prefix when none is provided', () => {
    const code = buildClassCode(undefined);
    assert.match(code, /^CLASS-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
  });

  it('is overwhelmingly unique across many invocations of the same prefix', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 500; i++) codes.add(buildClassCode('CS101'));
    assert.ok(codes.size > 450, `expected near-uniqueness over 500 draws, got ${codes.size}`);
  });
});
