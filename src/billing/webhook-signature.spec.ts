import { createHmac } from 'node:crypto';
import {
  constantTimeEquals,
  hmacSha256Hex,
  verifyStandardWebhook,
} from './webhook-signature';

describe('webhook signatures', () => {
  const secret = 'whsec_test_secret';
  const body = Buffer.from(JSON.stringify({ type: 'subscription.updated', id: 'evt_1' }));

  function signStandard(id: string, timestamp: string, payload: Buffer): string {
    return createHmac('sha256', secret)
      .update(`${id}.${timestamp}.${payload.toString('utf8')}`)
      .digest('base64');
  }

  it('accepts a valid standard-webhooks signature (Polar style)', () => {
    const id = 'msg_123';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v1,${signStandard(id, timestamp, body)}`;
    expect(
      verifyStandardWebhook({ secret, rawBody: body, id, timestamp, signature }),
    ).toBe(true);
  });

  it('rejects a tampered body', () => {
    const id = 'msg_123';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v1,${signStandard(id, timestamp, body)}`;
    const tampered = Buffer.from(body.toString('utf8').replace('evt_1', 'evt_2'));
    expect(
      verifyStandardWebhook({ secret, rawBody: tampered, id, timestamp, signature }),
    ).toBe(false);
  });

  it('rejects stale timestamps outside the tolerance window', () => {
    const id = 'msg_123';
    const timestamp = String(Math.floor(Date.now() / 1000) - 3600);
    const signature = `v1,${signStandard(id, timestamp, body)}`;
    expect(
      verifyStandardWebhook({ secret, rawBody: body, id, timestamp, signature }),
    ).toBe(false);
  });

  it('rejects missing headers', () => {
    expect(
      verifyStandardWebhook({ secret, rawBody: body, id: undefined, timestamp: '1', signature: 'v1,x' }),
    ).toBe(false);
    expect(
      verifyStandardWebhook({ secret, rawBody: body, id: 'x', timestamp: undefined, signature: 'v1,x' }),
    ).toBe(false);
  });

  it('computes Lemon Squeezy style hex signatures', () => {
    const expected = createHmac('sha256', 'lemon_secret').update(body).digest('hex');
    expect(hmacSha256Hex('lemon_secret', body)).toBe(expected);
    expect(constantTimeEquals(expected, expected)).toBe(true);
    expect(constantTimeEquals(expected, `${expected}0`)).toBe(false);
  });
});
