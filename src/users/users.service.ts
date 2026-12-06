import { Injectable } from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { hashPassword, verifyPassword } from '../auth/password';
import { AuditService } from '../audit/audit.module';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: { organization: { select: { id: true, name: true, slug: true, status: true, timezone: true } } },
        },
      },
    });
    if (!user) throw AppError.notFound('User', userId);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      emailVerifiedAt: user.emailVerifiedAt,
      isSuperAdmin: user.isSuperAdmin,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      memberships: user.memberships.map((membership) => ({
        orgId: membership.orgId,
        role: membership.role,
        organization: membership.organization,
      })),
    };
  }

  async updateProfile(userId: string, input: { name?: string; avatarUrl?: string | null }) {
    let user: User;
    try {
      user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          ...(input.name === undefined ? {} : { name: input.name.trim() }),
          ...(input.avatarUrl === undefined ? {} : { avatarUrl: input.avatarUrl }),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw AppError.notFound('User', userId);
      }
      throw error;
    }
    await this.audit.record({
      actorUserId: userId,
      action: 'user.profile_updated',
      targetType: 'user',
      targetId: userId,
    });
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      emailVerifiedAt: user.emailVerifiedAt,
    };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw AppError.notFound('User', userId);
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Current password is incorrect');
    }
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.record({
      actorUserId: userId,
      action: 'user.password_changed',
      targetType: 'user',
      targetId: userId,
    });
  }
}
