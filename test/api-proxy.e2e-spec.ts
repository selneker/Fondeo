import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface WorkerModule {
  fetch(request: Request, env: Record<string, string>): Promise<Response>;
  scheduled(event: unknown, env: Record<string, string>, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void>;
}

/**
 * The Worker is a single dependency-free ESM file (`export default { … }`).
 * Jest's VM cannot import ESM here, so the default export is rewritten to a
 * CommonJS one and evaluated. An `import` statement added to the Worker would
 * break this loader on purpose: the test then needs wrangler or vitest.
 */
function loadWorker(): WorkerModule {
  const source = readFileSync(join(__dirname, '..', 'deploy', 'cloudflare', 'api-proxy', 'index.js'), 'utf8');
  const module = { exports: {} as WorkerModule };
  const factory = new Function('module', 'exports', source.replace(/\bexport\s+default\b/, 'module.exports ='));
  factory(module, module.exports);
  return module.exports;
}

const ENV = { UPSTREAM: 'https://fondeo-api.onrender.com' };

describe('fondeo-api proxy Worker (e2e)', () => {
  let realFetch: typeof globalThis.fetch;
  let forwarded: Headers | undefined;

  beforeEach(() => {
    realFetch = globalThis.fetch;
    // Stub the upstream call: the test is about the headers the proxy builds.
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      forwarded = new Headers(init?.headers);
      return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    forwarded = undefined;
  });

  it('ignores a client-supplied X-Forwarded-For and X-Real-IP', async () => {
    const worker = loadWorker();
    const response = await worker.fetch(
      new Request('https://api.fondeo.store/v1/auth/password/forgot', {
        method: 'POST',
        headers: {
          'x-forwarded-for': '198.51.100.7',
          'x-real-ip': '198.51.100.7',
          'cf-connecting-ip': '203.0.113.9',
        },
      }),
      ENV,
    );

    expect(response.status).toBe(200);
    expect(forwarded?.get('x-forwarded-for')).toBe('203.0.113.9');
    expect(forwarded?.get('x-real-ip')).toBeNull();
    expect(forwarded?.get('host')).toBe('fondeo-api.onrender.com');
  });

  it('same edge address gives the same forwarded value whatever the client sends', async () => {
    const worker = loadWorker();
    const build = (forged: string) =>
      new Request('https://api.fondeo.store/v1/auth/password/forgot', {
        headers: { 'x-forwarded-for': forged, 'cf-connecting-ip': '203.0.113.9' },
      });

    await worker.fetch(build('198.51.100.7'), ENV);
    const first = forwarded?.get('x-forwarded-for');
    await worker.fetch(build('198.51.100.8'), ENV);
    const second = forwarded?.get('x-forwarded-for');

    expect(first).toBe('203.0.113.9');
    expect(second).toBe(first);
  });

  it('sends no X-Forwarded-For when the edge provides no CF-Connecting-IP', async () => {
    const worker = loadWorker();
    await worker.fetch(
      new Request('https://api.fondeo.store/v1/auth/login', { headers: { 'x-forwarded-for': '198.51.100.7' } }),
      ENV,
    );

    expect(forwarded?.get('x-forwarded-for')).toBeNull();
    expect(forwarded?.get('x-real-ip')).toBeNull();
  });

  it('strips hop-by-hop headers and the client content-length before forwarding', async () => {
    const worker = loadWorker();
    await worker.fetch(
      new Request('https://api.fondeo.store/v1/auth/login', {
        method: 'POST',
        headers: {
          connection: 'keep-alive, x-forwarded-for',
          'keep-alive': 'timeout=5',
          te: 'trailers',
          'transfer-encoding': 'chunked',
          'content-length': '999',
          'cf-connecting-ip': '203.0.113.9',
        },
        body: '{"email":"a@b.c"}',
      }),
      ENV,
    );

    for (const name of ['connection', 'keep-alive', 'te', 'transfer-encoding', 'content-length']) {
      expect(forwarded?.get(name)).toBeNull();
    }
    expect(forwarded?.get('x-forwarded-for')).toBe('203.0.113.9');
  });

  it('keeps the upstream failure cause out of the 503 body', async () => {
    globalThis.fetch = (async () => {
      throw new Error('getaddrinfo ENOTFOUND internal-render-host');
    }) as typeof globalThis.fetch;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const worker = loadWorker();
    const response = await worker.fetch(new Request('https://api.fondeo.store/v1/billing/plans'), ENV);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(503);
    expect(body.code).toBe('API_WAKING_UP');
    expect(body).not.toHaveProperty('upstreamError');
    expect(JSON.stringify(body)).not.toContain('internal-render-host');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
