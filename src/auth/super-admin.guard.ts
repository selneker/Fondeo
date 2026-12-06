import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthContext } from './auth-context';
import { AppError, ERROR_CODES } from '../common/errors';
import { IS_SUPER_ADMIN_KEY } from '../common/decorators';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean>(IS_SUPER_ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const request = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    if (!request.auth?.isSuperAdmin) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Super admin access required');
    }
    return true;
  }
}
