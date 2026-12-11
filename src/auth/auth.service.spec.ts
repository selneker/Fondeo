import type { PrismaService } from '../prisma/prisma.module';
import type { CachePort } from '../cache/cache.port';
import type { AuditService } from '../audit/audit.module';
import type { MailPort } from '../mail/mail.port';
import type { AppConfig } from '../config/app-config';
import type { InvitationsService } from '../invitations/invitations.service';
import { AuthService } from './auth.service';

function setup(tokenType: 'EMAIL_VERIFY' | 'PASSWORD_RESET') {
  const token = {
    id: 'tok_1',
    userId: 'user_1',
    type: tokenType,
    usedAt: null as Date | null,
    expiresAt: new Date(Date.now() + 3_600_000),
  };
  const calls = { userUpdates: 0, sessionRevocations: 0 };

  const user = {
    update: jest.fn(async () => {
      calls.userUpdates += 1;
      return {};
    }),
  };
  const session = {
    updateMany: jest.fn(async () => {
      calls.sessionRevocations += 1;
      return { count: 1 };
    }),
  };

  // Pre-fix path: a plain update that never checks usedAt, so two concurrent
  // requests both "consume" the token.
  const topLevelTokens = {
    findUnique: jest.fn(async () => ({ ...token })),
    update: jest.fn(async () => {
      token.usedAt = new Date();
      return { ...token };
    }),
  };

  // Fixed path: an atomic consume that only the first caller wins.
  const txTokens = {
    updateMany: jest.fn(async ({ where }: { where: { id: string; usedAt: Date | null } }) => {
      await Promise.resolve(); // let the concurrent caller reach this point too
      if (where.id !== token.id || where.usedAt !== null || token.usedAt !== null) return { count: 0 };
      token.usedAt = new Date();
      return { count: 1 };
    }),
  };

  const prisma = {
    verificationToken: topLevelTokens,
    user,
    session,
    $transaction: jest.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: unknown) => Promise<unknown>)({ verificationToken: txTokens, user, session });
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  } as unknown as PrismaService;

  const config = { isProduction: false, panelUrl: 'http://localhost:5173', sessionTtlDays: 30 } as AppConfig;
  const cache = {} as CachePort;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const mail = { send: jest.fn() } as unknown as MailPort;
  const invitations = {} as unknown as InvitationsService;

  return { service: new AuthService(prisma, config, cache, audit, mail, invitations), calls };
}

describe('AuthService token consumption', () => {
  it('consumes an email-verification token exactly once under concurrent requests', async () => {
    const { service, calls } = setup('EMAIL_VERIFY');

    const results = await Promise.allSettled([service.verifyEmail('tok'), service.verifyEmail('tok')]);

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'INVALID_TOKEN' });
    expect(calls.userUpdates).toBe(1);
  });

  it('consumes a password-reset token exactly once under concurrent requests', async () => {
    const { service, calls } = setup('PASSWORD_RESET');

    const results = await Promise.allSettled([
      service.resetPassword('tok', 'newPassword-1'),
      service.resetPassword('tok', 'newPassword-2'),
    ]);

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'INVALID_TOKEN' });
    expect(calls.userUpdates).toBe(1);
    expect(calls.sessionRevocations).toBe(1);
  });
});

function registerService(nodeEnv: 'development' | 'test' | 'production') {
  const tx = {
    user: {
      create: jest.fn(async () => ({
        id: 'user_new',
        email: 'new@example.test',
        name: 'New',
        avatarUrl: null,
        emailVerifiedAt: null,
        isSuperAdmin: false,
        createdAt: new Date(),
      })),
    },
    organization: {
      create: jest.fn(async () => ({ id: 'org_new', name: 'New Org', slug: 'new-org', cohort: 'RESELLER' })),
    },
    membership: { create: jest.fn(async () => ({})) },
    subscription: { create: jest.fn(async () => ({ id: 'sub_new' })) },
    subscriptionEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    user: { findUnique: jest.fn(async () => null) },
    plan: { findUnique: jest.fn(async () => ({ id: 'plan_trial', code: 'TRIAL', isActive: true, trialDays: 14 })) },
    organization: { findUnique: jest.fn(async () => null) },
    verificationToken: { updateMany: jest.fn(async () => ({ count: 0 })), create: jest.fn(async () => ({})) },
    session: { create: jest.fn(async () => ({})) },
    $transaction: jest.fn(async (arg: unknown) => (arg as (tx: unknown) => Promise<unknown>)(tx)),
  } as unknown as PrismaService;
  const config = {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    registrationMode: 'invite',
    panelUrl: 'http://localhost:5173',
    sessionTtlDays: 30,
  } as unknown as AppConfig;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const mail = { send: jest.fn().mockResolvedValue(undefined) } as unknown as MailPort;
  const invitations = { consume: jest.fn(async () => 'RESELLER') } as unknown as InvitationsService;
  return { service: new AuthService(prisma, config, {} as CachePort, audit, mail, invitations), mail };
}

describe('AuthService verification token exposure', () => {
  const input = {
    email: 'new@example.test',
    password: 'long-enough-password',
    name: 'New',
    organizationName: 'New Org',
    invitationCode: 'code-12345678',
  };
  const meta = { ip: '127.0.0.1', userAgent: 'jest' };

  it('returns the token only when NODE_ENV is explicitly development', async () => {
    const dev = (await registerService('development').service.register(input, meta)) as Record<string, unknown>;
    expect(dev.verificationToken).toBeDefined();

    const test = (await registerService('test').service.register(input, meta)) as Record<string, unknown>;
    expect(test).not.toHaveProperty('verificationToken');

    const prod = (await registerService('production').service.register(input, meta)) as Record<string, unknown>;
    expect(prod).not.toHaveProperty('verificationToken');
  });

  it('links to the hash route the panel actually serves', async () => {
    const { service, mail } = registerService('production');
    await service.register(input, meta);
    expect((mail.send as unknown as jest.Mock).mock.calls[0][0].text).toContain(
      'http://localhost:5173/#/verify-email?token=',
    );
  });
});
