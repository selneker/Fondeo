import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { InjectConfig } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AppError, ERROR_CODES } from '../common/errors';
import { constantTimeEquals } from '../billing/webhook-signature';
import { clientIp, headerString } from '../common/request';

/**
 * Authenticates the SMS forwarder with the shared secret in `X-SMS-Gateway-Secret`
 * (constant-time compare) and, when configured, a source IP allowlist. The route is
 * `@Public()` so this guard is the only barrier: no secret configured means no access.
 */
@Injectable()
export class SmsGatewayGuard implements CanActivate {
  constructor(@InjectConfig() private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const secret = this.config.smsGatewaySecret;
    // Same refusal whether the deployment has no secret or the caller sent a wrong
    // one: a 500 here told an unauthenticated caller how the deployment is configured.
    if (!secret) throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Invalid SMS gateway secret');

    const provided = headerString(request, 'x-sms-gateway-secret');
    if (!provided || !constantTimeEquals(provided, secret)) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Invalid SMS gateway secret');
    }

    const allowlist = this.config.smsGatewayIpAllowlist;
    if (allowlist.length > 0 && !allowlist.includes(clientIp(request) ?? '')) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'SMS gateway IP is not allowed');
    }
    return true;
  }
}
