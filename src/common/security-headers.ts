import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';

/**
 * Helmet with a strict Content-Security-Policy for the JSON API: it serves no HTML,
 * so only `default-src 'none'` is needed. The Scalar reference UI (dev/test only —
 * production has `docsEnabled` false) loads inline scripts and a jsDelivr bundle, so
 * `/docs` is exempted from the strict policy instead of weakening the API.
 */
const apiHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'none'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
      'frame-ancestors': ["'none'"],
      'object-src': ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
});

export function securityHeaders() {
  return (request: Request, response: Response, next: NextFunction): void => {
    const isDocs = request.path === '/docs' || request.path.startsWith('/docs/');
    if (isDocs) next();
    else apiHeaders(request, response, next);
  };
}
