import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hmacSha256(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export interface GeneratedApiKey {
  /** Full key, returned to the user exactly once. */
  key: string;
  prefix: string;
  hash: string;
}

const API_KEY_PATTERN = /^fk_([a-f0-9]{12})_([A-Za-z0-9_-]{20,})$/;

export function generateApiKey(pepper: string): GeneratedApiKey {
  const prefix = randomBytes(6).toString('hex');
  const secret = randomBytes(24).toString('base64url');
  const key = `fk_${prefix}_${secret}`;
  return { key, prefix, hash: hmacSha256(pepper, key) };
}

export function parseApiKey(key: string): { prefix: string; hashOf: (pepper: string) => string } | null {
  const match = API_KEY_PATTERN.exec(key.trim());
  if (!match) return null;
  const prefix = match[1];
  return { prefix, hashOf: (pepper: string) => hmacSha256(pepper, key.trim()) };
}
