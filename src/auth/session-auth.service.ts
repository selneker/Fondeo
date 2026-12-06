import { Injectable, Logger } from '@nestjs/common';
import type { MembershipRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { AuthContext } from './auth-context';
import { sha256 } from './token';

export interface SessionPrincipal {
  auth: AuthContext;
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  emailVerified: boolean;
  userStatus: UserStatus;
  isSuperAdmin: boolean;
  memberships: Array<{ orgId: string; role: MembershipRole; orgName: string; orgSlug: string }>;
}

@Injectable()
export class SessionAuthService {
  private readonly logger = new Logger(SessionAuthService.name);

  constructor(private readonly prisma: PrismaService) {}

  async authenticate(token: string, requestedOrgId?: string): Promise<SessionPrincipal> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: {
          include: {
            memberships: {
              include: { organization: { select: { id: true, name: true, slug: true, status: true } } },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Session expired or invalid');
    }
    if (session.user.status !== 'ACTIVE') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Account is disabled');
    }

    const memberships = session.user.memberships.map((membership) => ({
      orgId: membership.orgId,
      role: membership.role,
      orgName: membership.organization.name,
      orgSlug: membership.organization.slug,
      orgStatus: membership.organization.status,
    }));

    const selected = requestedOrgId
      ? memberships.find((membership) => membership.orgId === requestedOrgId)
      : memberships[0];

    if (!selected) {
      if (session.user.isSuperAdmin && !requestedOrgId) {
        return {
          auth: {
            kind: 'session',
            orgId: '',
            userId: session.userId,
            sessionId: session.id,
            scopes: [],
            isSuperAdmin: true,
          },
          userId: session.userId,
          sessionId: session.id,
          email: session.user.email,
          name: session.user.name,
          emailVerified: session.user.emailVerifiedAt !== null,
          userStatus: session.user.status,
          isSuperAdmin: true,
          memberships: [],
        };
      }
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        requestedOrgId ? 'You are not a member of this organization' : 'No organization attached to this account',
      );
    }
    if (selected.orgStatus !== 'ACTIVE') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Organization is suspended');
    }

    if (Date.now() - session.lastUsedAt.getTime() > 60_000) {
      this.prisma.session
        .update({ where: { id: session.id }, data: { lastUsedAt: new Date() } })
        .catch((error: unknown) =>
          this.logger.warn(`Could not refresh session lastUsedAt: ${error instanceof Error ? error.message : String(error)}`),
        );
    }

    return {
      auth: {
        kind: 'session',
        orgId: selected.orgId,
        userId: session.userId,
        sessionId: session.id,
        role: selected.role,
        scopes: [],
        isSuperAdmin: session.user.isSuperAdmin,
      },
      userId: session.userId,
      sessionId: session.id,
      email: session.user.email,
      name: session.user.name,
      emailVerified: session.user.emailVerifiedAt !== null,
      userStatus: session.user.status,
      isSuperAdmin: session.user.isSuperAdmin,
      memberships: memberships.map(({ orgStatus: _orgStatus, ...rest }) => rest),
    };
  }
}
