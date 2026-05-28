import crypto from 'node:crypto';

// Unambiguous alphabet: no 0/O, no 1/I/L. 32 chars.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SUFFIX_LEN = 4;
const MAX_PREFIX_LEN = 16;

export function normalizePrefix(input: string | undefined): string {
  const cleaned = (input ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_PREFIX_LEN);
  return cleaned || 'CLASS';
}

export function randomSuffix(): string {
  // 4 chars × 32 alphabet ≈ 20 bits — plenty for our scale, and rejection-resampled below.
  const bytes = crypto.randomBytes(SUFFIX_LEN * 2);
  let out = '';
  let i = 0;
  while (out.length < SUFFIX_LEN && i < bytes.length) {
    const v = bytes[i];
    i++;
    if (v < 256 - (256 % ALPHABET.length)) {
      out += ALPHABET[v % ALPHABET.length];
    }
  }
  while (out.length < SUFFIX_LEN) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

export function buildClassCode(prefix: string | undefined): string {
  return `${normalizePrefix(prefix)}-${randomSuffix()}`;
}
