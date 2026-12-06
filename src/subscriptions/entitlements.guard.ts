import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { EntitlementsService } from './entitlements.service';
import { AuthContext } from '../auth/auth-context';
import { AppError, ERROR_CODES } from '../common/errors';
import { REQUIRED_FEATURE_KEY, RequiredFeature } from '../common/decorators';

@Injectable()
export class EntitlementsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<RequiredFeature | undefined>(REQUIRED_FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!feature) return true;

    const request = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const auth = request.auth;
    if (!auth) throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Authentication required');

    const entitlements = await this.entitlements.get(auth.orgId);

    // An API key exists only on a plan with API access; a downgrade revokes usage.
    if (auth.kind === 'api_key' && !entitlements.apiAccess) {
      throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, 'API access requires an active Pro subscription');
    }

    switch (feature) {
      case 'write':
        if (!entitlements.writeAccess) {
          throw new AppError(
            ERROR_CODES.SUBSCRIPTION_REQUIRED,
            'Your subscription is inactive. Renew your plan to continue.',
            { details: { status: entitlements.status } },
          );
        }
        break;
      case 'apiAccess':
        if (!entitlements.apiAccess) {
          throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, 'API keys require an active Pro subscription');
        }
        break;
      case 'nameVerification':
        if (!entitlements.nameVerification) {
          throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, 'Name verification is not enabled on this plan');
        }
        break;
    }
    return true;
  }
}
