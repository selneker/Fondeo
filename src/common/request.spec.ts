import express from 'express';
import request from 'supertest';
import { trustProxySetting } from './request';

/** A minimal app configured exactly like main.ts, so the hop count is what is under test. */
function appWithHops(hops: number) {
  const app = express();
  app.set('trust proxy', trustProxySetting(hops));
  app.get('/', (req, res) => {
    res.json({ ip: req.ip });
  });
  return app;
}

describe('trust proxy hops', () => {
  it('trusts nothing at 0: a client X-Forwarded-For is ignored', async () => {
    const response = await request(appWithHops(0))
      .get('/')
      .set('X-Forwarded-For', '203.0.113.7')
      .expect(200);
    expect(String(response.body.ip)).toContain('127.0.0.1');
    expect(response.body.ip).not.toBe('203.0.113.7');
  });

  it('keeps the real client with one hop and ignores a spoofed entry at the head', async () => {
    const response = await request(appWithHops(1))
      .get('/')
      .set('X-Forwarded-For', '1.2.3.4, 203.0.113.7')
      .expect(200);
    expect(response.body.ip).toBe('203.0.113.7');
  });

  it('walks one more hop with two and still ignores the spoofed entry at the head', async () => {
    const response = await request(appWithHops(2))
      .get('/')
      .set('X-Forwarded-For', '1.2.3.4, 198.51.100.9, 203.0.113.7')
      .expect(200);
    expect(response.body.ip).toBe('198.51.100.9');
  });
});
