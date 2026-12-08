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
