import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiKeyScope, MembershipRole } from '@prisma/client';
import type { Request } from 'express';
import { AppError, ERROR_CODES } from '../common/errors';
import { headerString, isOrgAdmin } from '../common/request';
import {
  IS_PUBLIC_KEY,
  IS_SUPER_ADMIN_KEY,
  MIN_ROLE_KEY,
  NO_ORG_REQUIRED_KEY,
  SCOPES_KEY,
  SESSION_ONLY_KEY,
} from '../common/decorators';
import { AuthContext } from './auth-context';
import { SessionAuthService } from './session-auth.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';

export const ORG_HEADER = 'x-organization-id';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionAuthService,
    private readonly apiKeys: ApiKeysService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const apiKeyHeader = headerString(request, 'x-api-key');

    if (apiKeyHeader) {
      const principal = await this.apiKeys.authenticate(apiKeyHeader);
      request.auth = principal.auth;
    } else {
      const token = this.extractSessionToken(request);
      if (!token) {
        throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Authentication required');
      }
      const principal = await this.sessions.authenticate(token, headerString(request, ORG_HEADER));
      request.auth = principal.auth;
    }

    const auth = request.auth;

    // A super admin without any membership gets `orgId: ''`. Every service scopes on
    // it, so such a request used to query an empty tenant and fail late; refuse it
    // here with an actionable message instead. Admin and profile routes opt out.
    const worksWithoutOrg =
      this.reflector.getAllAndOverride<boolean>(IS_SUPER_ADMIN_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ||
      this.reflector.getAllAndOverride<boolean>(NO_ORG_REQUIRED_KEY, [context.getHandler(), context.getClass()]);
    if (auth.kind === 'session' && auth.orgId === '' && !worksWithoutOrg) {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        'This account has no organization: use the admin routes (/v1/admin/*) or attach a membership first',
      );
    }

    const sessionOnly = this.reflector.getAllAndOverride<boolean>(SESSION_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (sessionOnly && auth.kind !== 'session') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'This endpoint requires a user session');
    }

    const requiredScopes =
      this.reflector.getAllAndOverride<ApiKeyScope[]>(SCOPES_KEY, [context.getHandler(), context.getClass()]) ?? [];
    if (requiredScopes.length > 0 && auth.kind === 'api_key') {
      if (!requiredScopes.some((scope) => this.scopeSatisfies(scope, auth.scopes))) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This API key does not allow this operation', {
          details: { requiredScopes, grantedScopes: auth.scopes },
        });
      }
    }

    const minRole = this.reflector.getAllAndOverride<MembershipRole>(MIN_ROLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (minRole) {
      if (auth.kind !== 'session' || !this.roleSatisfies(auth.role, minRole)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, `Requires the ${minRole.toLowerCase()} role`);
      }
    }

    return true;
  }

  private extractSessionToken(request: Request): string | undefined {
    const authorization = headerString(request, 'authorization');
    if (authorization?.toLowerCase().startsWith('bearer ')) {
      return authorization.slice(7).trim();
    }
    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    const cookieToken = cookies?.[this.config.sessionCookieName];
    return typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : undefined;
  }

  private scopeSatisfies(required: ApiKeyScope, granted: ApiKeyScope[]): boolean {
    if (granted.includes(required)) return true;
    if (granted.includes('WRITE') && (required === 'READ' || required === 'VERIFY_ONLY')) return true;
    return false;
  }

  private roleSatisfies(role: MembershipRole | undefined, required: MembershipRole): boolean {
    if (!role) return false;
    if (required === MembershipRole.MEMBER) return true;
    if (required === MembershipRole.ADMIN) return isOrgAdmin(role);
    return role === MembershipRole.OWNER;
  }
}
