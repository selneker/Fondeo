import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { ApiKeyScope, MembershipRole } from '@prisma/client';
import type { AuthContext } from '../auth/auth-context';

export const IS_PUBLIC_KEY = 'fondeo:isPublic';
export const SESSION_ONLY_KEY = 'fondeo:sessionOnly';
export const SCOPES_KEY = 'fondeo:scopes';
export const REQUIRED_FEATURE_KEY = 'fondeo:requiredFeature';
export const MIN_ROLE_KEY = 'fondeo:minRole';
export const RATE_LIMIT_KEY = 'fondeo:rateLimit';
export const IS_SUPER_ADMIN_KEY = 'fondeo:superAdmin';
export const NO_ORG_REQUIRED_KEY = 'fondeo:noOrgRequired';

export type RequiredFeature = 'write' | 'apiAccess' | 'nameVerification';
export type RateLimitBy = 'ip' | 'principal';

export interface RateLimitOptions {
  points: number;
  windowSeconds: number;
  by?: RateLimitBy;
}

/** Marks a route as reachable without a session or API key. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/** Session authentication only: API keys cannot use this route. */
export const SessionOnly = (): MethodDecorator & ClassDecorator => SetMetadata(SESSION_ONLY_KEY, true);

/** Platform super admin only. */
export const SuperAdmin = (): MethodDecorator & ClassDecorator => SetMetadata(IS_SUPER_ADMIN_KEY, true);

/**
 * A session route that works without an organization (profile, own sessions, admin).
 * Every other session route needs one: it scopes its queries on `auth.orgId`.
 */
export const NoOrgRequired = (): MethodDecorator & ClassDecorator => SetMetadata(NO_ORG_REQUIRED_KEY, true);

/** Requires an API key scope when the caller authenticates with an API key. */
export const Scopes = (...scopes: ApiKeyScope[]): MethodDecorator & ClassDecorator =>
  SetMetadata(SCOPES_KEY, scopes);

/** Requires an active subscription and/or a plan feature. */
export const RequireFeature = (feature: RequiredFeature): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRED_FEATURE_KEY, feature);

/** Requires an organization role (session auth only). */
export const MinRole = (role: MembershipRole): MethodDecorator & ClassDecorator =>
  SetMetadata(MIN_ROLE_KEY, role);

/**
 * Explicit rate limit. Defaults to 120 requests / 60s per principal (or IP when anonymous).
 */
export const RateLimit = (options: RateLimitOptions): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_KEY, options);

export const Auth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  const request = ctx.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
  if (!request.auth) throw new Error('Auth context missing: route must be protected by AuthGuard');
  return request.auth;
});

export const CurrentOrgId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
  if (!request.auth) throw new Error('Auth context missing: route must be protected by AuthGuard');
  return request.auth.orgId;
});
