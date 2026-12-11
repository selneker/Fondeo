import express from 'express';
import request from 'supertest';
import { originGate } from './origin-gate';
import { trustProxySetting } from './request';
import { securityHeaders } from './security-headers';

/** Same middleware chain as main.ts, on the smallest app that can exercise it. */
function appWith(token: string | undefined) {
  const app = express();
  app.set('trust proxy', trustProxySetting(1));
  app.use(securityHeaders());
  app.use(originGate({ originToken: token }));
  app.get('/v1/billing/plans', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  return app;
}

describe('origin gate', () => {
  it('refuses a direct call to the Render hostname when a token is configured', async () => {
    await request(appWith('s3cret'))
      .get('/v1/billing/plans')
      .set('Host', 'fondeo-api.onrender.com')
      .expect(403);
  });

  it('keeps the security headers on the refusal', async () => {
    const response = await request(appWith('s3cret'))
      .get('/v1/billing/plans')
      .set('Host', 'fondeo-api.onrender.com')
      .expect(403);
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('accepts the same hostname with the Worker token', async () => {
    await request(appWith('s3cret'))
      .get('/v1/billing/plans')
      .set('Host', 'fondeo-api.onrender.com')
      .set('x-origin-token', 's3cret')
      .expect(200);
  });

  it('refuses a wrong token', async () => {
    await request(appWith('s3cret'))
      .get('/v1/billing/plans')
      .set('Host', 'fondeo-api.onrender.com')
      .set('x-origin-token', 'nope')
      .expect(403);
  });

  it('cannot be bypassed with X-Forwarded-Host', async () => {
    await request(appWith('s3cret'))
      .get('/v1/billing/plans')
      .set('Host', 'fondeo-api.onrender.com')
      .set('X-Forwarded-Host', 'api.fondeo.store')
      .expect(403);
  });

  it('leaves the health probes open for the keepalive cron', async () => {
    await request(appWith('s3cret')).get('/health').set('Host', 'fondeo-api.onrender.com').expect(200);
  });

  it('ignores hosts that are not Render', async () => {
    await request(appWith('s3cret')).get('/v1/billing/plans').set('Host', 'api.fondeo.store').expect(200);
  });

  it('does not block traffic when no token is configured', async () => {
    await request(appWith(undefined)).get('/v1/billing/plans').set('Host', 'fondeo-api.onrender.com').expect(200);
  });
});
