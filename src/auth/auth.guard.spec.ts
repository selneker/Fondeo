import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../common/errors';
import { IS_SUPER_ADMIN_KEY, NO_ORG_REQUIRED_KEY } from '../common/decorators';
import { AuthGuard } from './auth.guard';
import type { SessionAuthService } from './session-auth.service';
import type { ApiKeysService } from '../api-keys/api-keys.service';
import type { AppConfig } from '../config/app-config';

class OrdersHandler {}
class AdminHandler {}
class ProfileHandler {}

function reflectorWith(metadata: Record<string, boolean>): Reflector {
  return {
    getAllAndOverride: (key: string) => metadata[key],
  } as unknown as Reflector;
}

function contextFor(handler: object): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({
      getRequest: () =>
        ({ headers: { authorization: 'Bearer session-token' }, socket: { remoteAddress: '127.0.0.1' } }) as Request,
      getResponse: () => ({ setHeader: () => undefined }),
    }),
  } as unknown as ExecutionContext;
}

function guard(options: { metadata?: Record<string, boolean>; orgId?: string }) {
  const sessions = {
    authenticate: jest.fn(async () => ({
      auth: {
        kind: 'session' as const,
        orgId: options.orgId ?? '',
        userId: 'user_1',
        sessionId: 'sess_1',
        scopes: [],
        isSuperAdmin: true,
      },
    })),
  } as unknown as SessionAuthService;
  return new AuthGuard(
    reflectorWith(options.metadata ?? {}),
    sessions,
    {} as ApiKeysService,
    { sessionCookieName: 'fondeo_session' } as AppConfig,
  );
}

async function caught(instance: AuthGuard, context: ExecutionContext): Promise<unknown> {
  try {
    await instance.canActivate(context);
    return undefined;
  } catch (error) {
    return error;
  }
}

describe('AuthGuard — super admin without an organization', () => {
  it('refuses an org-scoped route with a 409 instead of querying an empty tenant', async () => {
    const error = await caught(guard({}), contextFor(OrdersHandler));
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(409);
    expect((error as AppError).message).toMatch(/admin/i);
  });

  it('still lets the super-admin routes through', async () => {
    const error = await caught(
      guard({ metadata: { [IS_SUPER_ADMIN_KEY]: true } }),
      contextFor(AdminHandler),
    );
    expect(error).toBeUndefined();
  });

  it('still lets the user-scoped routes through', async () => {
    const error = await caught(
      guard({ metadata: { [NO_ORG_REQUIRED_KEY]: true } }),
      contextFor(ProfileHandler),
    );
    expect(error).toBeUndefined();
  });

  it('does not touch a session that has an organization', async () => {
    const error = await caught(guard({ orgId: 'org_1' }), contextFor(OrdersHandler));
    expect(error).toBeUndefined();
  });
});
