import crypto from 'node:crypto';

const TOKEN_BYTES = 32;

export function generateToken(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString('hex');
}

export function hashToken(plain: string): string {
  return crypto.createHash('sha256').update(plain).digest('hex');
}

export function generateSessionId(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString('hex');
}
