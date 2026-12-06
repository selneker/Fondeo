import { Injectable } from '@nestjs/common';
import { MembershipRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { AuditService } from '../audit/audit.module';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { GamesService } from '../catalog/games.service';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly games: GamesService,
    private readonly audit: AuditService,
  ) {}

  async listForUser(userId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            timezone: true,
            subscription: { select: { status: true, plan: { select: { code: true, name: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((membership) => ({
      orgId: membership.orgId,
      role: membership.role,
      organization: membership.organization,
    }));
  }

  async current(orgId: string) {
    const [organization, entitlements, memberCount] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.entitlements.get(orgId),
      this.prisma.membership.count({ where: { orgId } }),
    ]);
    if (!organization) throw AppError.notFound('Organization', orgId);

    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      status: organization.status,
      timezone: organization.timezone,
      createdAt: organization.createdAt,
      memberCount,
      subscriptionStatus: entitlements.status,
      plan: entitlements.plan?.code ?? null,
      limits: entitlements.limits,
      games: await this.games.listForOrg(orgId, entitlements),
    };
  }

  async update(orgId: string, input: { name?: string; timezone?: string }, actorUserId: string) {
    if (input.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: input.timezone });
      } catch {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Invalid IANA timezone');
      }
    }
    const organization = await this.prisma.organization.update({
      where: { id: orgId },
      data: {
        ...(input.name === undefined ? {} : { name: input.name.trim() }),
        ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
      },
    });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'organization.updated',
      targetType: 'organization',
      targetId: orgId,
      metadata: { ...input },
    });
    return organization;
  }

  async members(orgId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { orgId },
      include: { user: { select: { id: true, name: true, email: true, avatarUrl: true, lastLoginAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((membership) => ({
      userId: membership.userId,
      role: membership.role,
      joinedAt: membership.createdAt,
      user: membership.user,
    }));
  }

  async updateMemberRole(
    orgId: string,
    targetUserId: string,
    role: MembershipRole,
    actor: { userId: string },
  ): Promise<void> {
    if (targetUserId === actor.userId) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot change your own role');
    }
    const target = await this.prisma.membership.findUnique({
      where: { orgId_userId: { orgId, userId: targetUserId } },
    });
    if (!target) throw AppError.notFound('Member', targetUserId);

    if (target.role === MembershipRole.OWNER && role !== MembershipRole.OWNER) {
      const owners = await this.prisma.membership.count({ where: { orgId, role: MembershipRole.OWNER } });
      if (owners <= 1) {
        throw new AppError(ERROR_CODES.CONFLICT, 'An organization must keep at least one owner');
      }
    }

    await this.prisma.membership.update({
      where: { orgId_userId: { orgId, userId: targetUserId } },
      data: { role },
    });
    await this.audit.record({
      orgId,
      actorUserId: actor.userId,
      action: 'organization.member_role_updated',
      targetType: 'membership',
      targetId: targetUserId,
      metadata: { from: target.role, to: role },
    });
  }

  async setGames(orgId: string, codes: string[], actorUserId: string) {
    const entitlements = await this.entitlements.get(orgId);
    const selection = await this.games.setSelection(orgId, codes, entitlements);
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'organization.games_updated',
      targetType: 'organization',
      targetId: orgId,
      metadata: { games: selection.map((item) => item.gameCode) },
    });
    return this.games.listForOrg(orgId, entitlements);
  }
}
