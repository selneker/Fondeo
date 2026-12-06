import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { CachePort } from '../cache/cache.port';
import { InjectCache } from '../cache/cache.module';
import { AppError, ERROR_CODES } from './errors';
import { RATE_LIMIT_KEY, RateLimitOptions } from './decorators';
import { AuthContext } from '../auth/auth-context';
import { clientIp } from './request';

const DEFAULT_LIMIT: RateLimitOptions = { points: 120, windowSeconds: 60, by: 'principal' };

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectCache() private readonly cache: CachePort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options =
      this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? DEFAULT_LIMIT;

    const http = context.switchToHttp();
    const request = http.getRequest<Request & { auth?: AuthContext }>();
    const response = http.getResponse<Response>();
    const auth = request.auth;

    const identity =
      options.by === 'ip' || !auth
        ? `ip:${clientIp(request) ?? 'unknown'}`
        : auth.kind === 'api_key'
          ? `key:${auth.apiKeyId}`
          : `user:${auth.userId}:${auth.orgId}`;

    const windowIndex = Math.floor(Date.now() / 1000 / options.windowSeconds);
    const key = `rl:${context.getClass().name}:${context.getHandler().name}:${identity}:${windowIndex}`;
    const used = await this.cache.incr(key, options.windowSeconds);
    const resetSeconds = options.windowSeconds - (Math.floor(Date.now() / 1000) % options.windowSeconds);

    response.setHeader('X-RateLimit-Limit', String(options.points));
    response.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.points - used)));
    response.setHeader('X-RateLimit-Reset', String(resetSeconds));

    if (used > options.points) {
      throw new AppError(ERROR_CODES.RATE_LIMITED, 'Rate limit exceeded', {
        retryAfterSeconds: resetSeconds,
        details: { limit: options.points, windowSeconds: options.windowSeconds },
      });
    }
    return true;
  }
}
