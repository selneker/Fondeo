import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config/app-config';
import { constantTimeEquals } from '../billing/webhook-signature';

/** Render's service hostnames: the API's second, WAF-less entry point. */
const RENDER_HOST_SUFFIX = '.onrender.com';

/** Keepalive and health probes stay open: the Worker's cron calls them without a token. */
const OPEN_PATHS = new Set(['/health', '/health/ready']);

const logger = new Logger('OriginGate');
let warnedMissingToken = false;

/**
 * Refuses requests that reach the Render origin directly instead of going through
 * the `fondeo-api` Worker. The Worker marks its traffic with `x-origin-token`; a
 * request on `*.onrender.com` without that token never reaches a controller.
 *
 * The raw `Host` header is read on purpose: `request.hostname` follows
 * `X-Forwarded-Host` once a proxy is trusted, which is exactly the header a caller
 * could use to make the gate look the other way.
 *
 * Safe by default: with no `ORIGIN_TOKEN` configured the gate only warns, so a
 * missing secret cannot take the API offline before the Worker is deployed.
 */
export function originGate(config: Pick<AppConfig, 'originToken'>) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const host = (request.headers.host ?? '').split(':')[0].toLowerCase();
    if (!host.endsWith(RENDER_HOST_SUFFIX) || OPEN_PATHS.has(request.path)) {
      next();
      return;
    }

    if (!config.originToken) {
      if (!warnedMissingToken) {
        warnedMissingToken = true;
        logger.warn('ORIGIN_TOKEN is not set: requests to *.onrender.com are not refused');
      }
      next();
      return;
    }

    const provided = request.headers['x-origin-token'];
    if (typeof provided === 'string' && constantTimeEquals(provided, config.originToken)) {
      next();
      return;
    }

    response.status(403).json({ statusCode: 403, code: 'FORBIDDEN', title: 'Forbidden' });
  };
}
