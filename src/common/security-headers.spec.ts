import type { NextFunction, Request, Response } from 'express';
import { securityHeaders } from './security-headers';

function run(path: string) {
  const headers: Record<string, string> = {};
  const response = {
    setHeader: (name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    },
    removeHeader: () => undefined,
  } as unknown as Response;
  const next = jest.fn() as unknown as NextFunction;
  securityHeaders()({ path } as Request, response, next);
  return { headers, next };
}

describe('securityHeaders', () => {
  it('applies a strict CSP to API routes', () => {
    const { headers, next } = run('/v1/wallet');
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(next).toHaveBeenCalled();
  });

  it('exempts the Scalar docs (inline scripts + CDN) from the strict CSP', () => {
    const { headers, next } = run('/docs');
    expect(headers['content-security-policy']).toBeUndefined();
    expect(next).toHaveBeenCalled();
  });
});
