import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AppError, ERROR_CODES } from '../common/errors';
import { randomToken, slugify } from '../common/utils';
import { CachePort } from '../cache/cache.port';
import { InjectCache } from '../cache/cache.module';
import { AuditService } from '../audit/audit.module';
import { MailPort } from '../mail/mail.port';
import { InjectMail } from '../mail/mail.module';
import { hashPassword, TIMING_SAFE_DUMMY_HASH, verifyPassword } from './password';
import { sha256 } from './token';
import { InvitationsService } from '../invitations/invitations.service';

export interface AuthMeta {
  ip?: string;
  userAgent?: string;
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  organizationName: string;
  /** Required in invite-only mode; validated and consumed inside the registration transaction. */
  invitationCode?: string;
}

export interface SessionPayload {
  sessionToken: string;
  expiresAt: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  isSuperAdmin: boolean;
  createdAt: Date;
}

export function toPublicUser(user: {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  isSuperAdmin: boolean;
  createdAt: Date;
}): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    emailVerifiedAt: user.emailVerifiedAt,
    isSuperAdmin: user.isSuperAdmin,
    createdAt: user.createdAt,
  };
}

const LOGIN_WINDOW_SECONDS = 900;
const LOGIN_MAX_ATTEMPTS = 10;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectCache() private readonly cache: CachePort,
    private readonly audit: AuditService,
    @InjectMail() private readonly mail: MailPort,
    private readonly invitations: InvitationsService,
  ) {}

  async register(input: RegisterInput, meta: AuthMeta) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new AppError(ERROR_CODES.CONFLICT, 'This email address is already registered');
    }

    const trialPlan = await this.prisma.plan.findUnique({ where: { code: 'TRIAL' } });
    if (!trialPlan || !trialPlan.isActive) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Trial plan is not configured (run the seed)');
    }

    const passwordHash = await hashPassword(input.password);
    const now = new Date();
    const trialDays = trialPlan.trialDays > 0 ? trialPlan.trialDays : 7;
    const trialEndsAt = new Date(now.getTime() + trialDays * 86_400_000);
    const slug = await this.uniqueSlug(input.organizationName);

    const result = await this.prisma
      .$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { email, name: input.name.trim(), passwordHash },
        });
        // In invite-only mode the code is consumed atomically with the account: a failed
        // registration rolls the code back, and a lost race leaves the account uncreated.
        const cohort =
          this.config.registrationMode === 'invite'
            ? await this.invitations.consume(tx, user.id, input.invitationCode ?? '', email)
            : ('RESELLER' as const);
        const organization = await tx.organization.create({
          data: { name: input.organizationName.trim(), slug, ownerId: user.id, cohort },
        });
        await tx.membership.create({
          data: { orgId: organization.id, userId: user.id, role: 'OWNER' },
        });
        const subscription = await tx.subscription.create({
          data: {
            orgId: organization.id,
            planId: trialPlan.id,
            status: 'TRIALING',
            interval: 'MONTH',
            currentPeriodStart: now,
            currentPeriodEnd: trialEndsAt,
            trialEndsAt,
            provider: 'MANUAL',
          },
        });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: subscription.id,
            type: 'trial.started',
            toStatus: 'TRIALING',
            payload: { planCode: trialPlan.code, trialEndsAt: trialEndsAt.toISOString() },
          },
        });
        return { user, organization, subscription };
      })
      .catch((error: unknown) => {
        // A concurrent registration can win the unique email/slug race after the pre-check.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new AppError(ERROR_CODES.CONFLICT, 'This email or organization name is already in use');
        }
        throw error;
      });

    const { token: verificationToken } = await this.issueVerificationToken(result.user.id, 'EMAIL_VERIFY');
    await this.sendVerificationEmail(result.user.email, verificationToken);

    const session = await this.createSession(result.user.id, meta);
    await this.audit.record({
      orgId: result.organization.id,
      actorUserId: result.user.id,
      action: 'auth.register',
      targetType: 'organization',
      targetId: result.organization.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      user: toPublicUser(result.user),
      organization: {
        id: result.organization.id,
        name: result.organization.name,
        slug: result.organization.slug,
        role: 'OWNER' as const,
        cohort: result.organization.cohort,
      },
      subscription: result.subscription,
      session,
      emailVerificationSent: true,
      // Only explicit local development may echo the token; never test or production.
      ...(this.config.nodeEnv === 'development' ? { verificationToken } : {}),
    };
  }

  async login(emailInput: string, password: string, meta: AuthMeta) {
    const email = emailInput.trim().toLowerCase();
    const attemptKey = `auth:login:${email}:${meta.ip ?? 'unknown'}`;
    const attempts = await this.cache.incr(attemptKey, LOGIN_WINDOW_SECONDS);
    if (attempts > LOGIN_MAX_ATTEMPTS) {
      throw new AppError(ERROR_CODES.RATE_LIMITED, 'Too many login attempts, try again later', {
        retryAfterSeconds: LOGIN_WINDOW_SECONDS,
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { memberships: { include: { organization: true } } },
    });
    const valid = await verifyPassword(password, user?.passwordHash ?? TIMING_SAFE_DUMMY_HASH);
    if (!user || !valid) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Invalid email or password');
    }
    if (user.status !== 'ACTIVE') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Account is disabled');
    }
    if (!user.emailVerifiedAt) {
      // Login stays possible so the user can resend the verification email,
      // but paid features require a verified address.
      this.logger.debug(`Unverified login for user ${user.id}`);
    }

    await this.cache.del(attemptKey);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const session = await this.createSession(user.id, meta);
    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.login',
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      user: toPublicUser(user),
      memberships: user.memberships.map((membership) => ({
        orgId: membership.orgId,
        role: membership.role,
        organization: {
          id: membership.organization.id,
          name: membership.organization.name,
          slug: membership.organization.slug,
        },
      })),
      session,
    };
  }

  async logout(sessionId: string, meta: AuthMeta): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } });
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      actorUserId: session?.userId,
      action: 'auth.logout',
      targetType: 'session',
      targetId: sessionId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async verifyEmail(token: string): Promise<{ verified: true }> {
    const record = await this.prisma.verificationToken.findUnique({
      where: { tokenHash: sha256(token) },
    });
    this.assertTokenValid(record, 'EMAIL_VERIFY');
    await this.prisma.$transaction(async (tx) => {
      // Atomic consume: a second request with the same token finds usedAt set
      // and must fail instead of verifying the address again.
      const consumed = await tx.verificationToken.updateMany({
        where: { id: record!.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 0) {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This link is invalid or has expired');
      }
      await tx.user.update({
        where: { id: record!.userId },
        data: { emailVerifiedAt: new Date() },
      });
    });
    await this.audit.record({ actorUserId: record!.userId, action: 'auth.email_verified' });
    return { verified: true };
  }

  async resendVerification(userId: string): Promise<{ sent: true }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw AppError.notFound('User', userId);
    if (user.emailVerifiedAt) {
      throw new AppError(ERROR_CODES.CONFLICT, 'Email address is already verified');
    }
    const { token } = await this.issueVerificationToken(user.id, 'EMAIL_VERIFY');
    await this.sendVerificationEmail(user.email, token);
    return { sent: true };
  }

  async forgotPassword(emailInput: string): Promise<void> {
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return; // Do not leak account existence.
    const { token } = await this.issueVerificationToken(user.id, 'PASSWORD_RESET', 60 * 60 * 1000);
    const link = this.panelLink('reset-password', token);
    await this.safeSendMail(user.email, 'Reset your Fondeo password', `Open this link to reset your password (valid 1 hour):\n${link}`);
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const record = await this.prisma.verificationToken.findUnique({
      where: { tokenHash: sha256(token) },
    });
    this.assertTokenValid(record, 'PASSWORD_RESET');
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      // Atomic consume: two concurrent resets with the same token must not both
      // apply a password (each would revoke the other's sessions).
      const consumed = await tx.verificationToken.updateMany({
        where: { id: record!.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 0) {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This link is invalid or has expired');
      }
      await tx.user.update({ where: { id: record!.userId }, data: { passwordHash } });
      await tx.session.updateMany({
        where: { userId: record!.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    await this.audit.record({ actorUserId: record!.userId, action: 'auth.password_reset' });
  }

  async listSessions(userId: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    return sessions.map((session) => ({
      id: session.id,
      ip: session.ip,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
      expiresAt: session.expiresAt,
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const result = await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) throw AppError.notFound('Session', sessionId);
  }

  private async createSession(userId: string, meta: AuthMeta): Promise<SessionPayload> {
    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + this.config.sessionTtlDays * 86_400_000);
    await this.prisma.session.create({
      data: {
        tokenHash: sha256(token),
        userId,
        expiresAt,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    return { sessionToken: token, expiresAt };
  }

  private async issueVerificationToken(
    userId: string,
    type: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
    ttlMs = 24 * 60 * 60 * 1000,
  ): Promise<{ token: string }> {
    const token = randomToken(32);
    // A new link invalidates the previous unused one: only the latest reset/verify works.
    await this.prisma.verificationToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    });
    await this.prisma.verificationToken.create({
      data: {
        tokenHash: sha256(token),
        userId,
        type,
        expiresAt: new Date(Date.now() + ttlMs),
      },
    });
    return { token };
  }

  /**
   * The panel is a single page app served at one URL and routed by the hash, so
   * `https://fondeo.store/verify-email` is a 404: the route has to be `/#/verify-email`.
   */
  private panelLink(route: string, token: string): string {
    const base = this.config.panelUrl.replace(/\/+$/, '').replace(/\/#$/, '');
    return `${base}/#/${route}?token=${encodeURIComponent(token)}`;
  }

  private async sendVerificationEmail(email: string, token: string): Promise<void> {
    const link = this.panelLink('verify-email', token);
    await this.safeSendMail(email, 'Verify your Fondeo email', `Confirm your email address (valid 24 hours):\n${link}`);
  }

  private async safeSendMail(to: string, subject: string, text: string): Promise<void> {
    try {
      await this.mail.send({ to, subject, text });
    } catch (error) {
      // Registration must not fail because the mail provider is down.
      this.logger.error(`Could not send "${subject}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private assertTokenValid(
    record: { expiresAt: Date; usedAt: Date | null; type: string } | null,
    type: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
  ): void {
    if (!record || record.type !== type || record.usedAt || record.expiresAt <= new Date()) {
      throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This link is invalid or has expired');
    }
  }

  private async uniqueSlug(name: string): Promise<string> {
    const base = slugify(name);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = attempt === 0 ? base : `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)}`;
      const existing = await this.prisma.organization.findUnique({ where: { slug: candidate } });
      if (!existing) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
  }
}
