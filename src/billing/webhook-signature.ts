import { createHmac, timingSafeEqual } from 'node:crypto';

export function hmacSha256Hex(secret: string, payload: string | Buffer): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export function hmacSha256Base64(secret: string | Buffer, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64');
}

export function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Standard Webhooks signature (used by Polar):
 * headers webhook-id / webhook-timestamp / webhook-signature: `v1,<base64 hmac>`
 * signed content: `${id}.${timestamp}.${body}`
 */
export function verifyStandardWebhook(options: {
  secret: string;
  rawBody: Buffer;
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
  toleranceSeconds?: number;
}): boolean {
  const { secret, rawBody, id, timestamp, signature } = options;
  if (!id || !timestamp || !signature) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds)) return false;
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(Date.now() / 1000 - timestampSeconds) > tolerance) return false;

  const signed = `${id}.${timestamp}.${rawBody.toString('utf8')}`;
  const keyVariants: Array<string | Buffer> = [secret];
  const withoutPrefix = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  keyVariants.push(withoutPrefix);
  try {
    keyVariants.push(Buffer.from(withoutPrefix, 'base64'));
  } catch {
    // ignore invalid base64 secrets
  }

  const expected = signature.split(' ').flatMap((part) => part.split(',')).filter((part) => part !== 'v1');
  for (const key of keyVariants) {
    const digest = hmacSha256Base64(key, signed);
    if (expected.some((candidate) => constantTimeEquals(candidate, digest))) return true;
  }
  return false;
}
