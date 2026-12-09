import { Injectable } from '@nestjs/common';
import { Cohort, Invitation, Prisma, WaitlistStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';
import { randomToken } from '../common/utils';
import { sha256 } from '../auth/token';

export const DEFAULT_INVITATION_DAYS = 14;

export interface CreateInvitationInput {
  email?: string;
  cohort?: Cohort;
  expiresInDays?: number;
  note?: string;
}

export interface WaitlistInput {
  name?: string;
  whatsapp?: string;
  email: string;
  gamesSold?: string;
  volume?: string;
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Validates and consumes a single-use code inside the caller's transaction.
   * Any mismatch (unknown, revoked, used, expired, wrong email, lost race) throws the
   * same generic error, so the endpoint never reveals whether a code or account exists.
   */
  async consume(tx: Prisma.TransactionClient, userId: string, code: string, email: string): Promise<Cohort> {
    const invitation = await tx.invitation.findUnique({ where: { codeHash: sha256(code.trim()) } });
    const now = new Date();
    if (
      !invitation ||
      invitation.revokedAt !== null ||
      invitation.usedAt !== null ||
      invitation.expiresAt <= now ||
      (invitation.email !== null && invitation.email !== email)
    ) {
      throw this.invalid();
    }

    const claimed = await tx.invitation.updateMany({
      where: { id: invitation.id, usedAt: null, revokedAt: null },
      data: { usedAt: now, usedByUserId: userId },
    });
    if (claimed.count !== 1) throw this.invalid();
    return invitation.cohort;
  }

  async create(input: CreateInvitationInput, actorUserId?: string) {
    const code = randomToken(18);
    const expiresAt = new Date(Date.now() + (input.expiresInDays ?? DEFAULT_INVITATION_DAYS) * 86_400_000);
    const invitation = await this.prisma.invitation.create({
      data: {
        codeHash: sha256(code),
        email: input.email ? input.email.trim().toLowerCase() : null,
        cohort: input.cohort ?? 'RESELLER',
        source: 'ADMIN',
        expiresAt,
        createdById: actorUserId,
        note: input.note,
      },
    });
    await this.audit.record({
      actorUserId,
      action: 'admin.invitation_created',
      targetType: 'invitation',
      targetId: invitation.id,
      metadata: { cohort: invitation.cohort, email: invitation.email, expiresAt: expiresAt.toISOString() },
    });
    return { invitation: this.serialize(invitation), code };
  }

  async list(query: { page?: number; pageSize?: number } = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const [rows, total] = await Promise.all([
      this.prisma.invitation.findMany({ orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.invitation.count(),
    ]);
    return paginated(rows.map((row) => this.serialize(row)), total, page, pageSize);
  }

  async revoke(id: string, actorUserId?: string) {
    const invitation = await this.prisma.invitation.findUnique({ where: { id } });
    if (!invitation) throw AppError.notFound('Invitation', id);
    if (invitation.usedAt) throw new AppError(ERROR_CODES.CONFLICT, 'This invitation has already been used');
    const updated = await this.prisma.invitation.update({
      where: { id },
      data: { revokedAt: invitation.revokedAt ?? new Date() },
    });
    await this.audit.record({
      actorUserId,
      action: 'admin.invitation_revoked',
      targetType: 'invitation',
      targetId: id,
    });
    return this.serialize(updated);
  }

  /** Public waitlist submission. Stores the minimal data and the consent timestamp. */
  async submitWaitlist(input: WaitlistInput) {
    const entry = await this.prisma.waitlistEntry.create({
      data: {
        name: input.name?.trim() || null,
        whatsapp: input.whatsapp?.trim() || null,
        email: input.email.trim().toLowerCase(),
        gamesSold: input.gamesSold?.trim() || null,
        volume: input.volume?.trim() || null,
        // Only an admin can set a cohort; a public submission always lands in RESELLER.
        cohort: 'RESELLER',
        consentAt: new Date(),
      },
    });
    await this.audit.record({ action: 'waitlist.submitted', targetType: 'waitlist_entry', targetId: entry.id });
    return { received: true as const };
  }

  async listWaitlist(query: { status?: WaitlistStatus; page?: number; pageSize?: number } = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.WaitlistEntryWhereInput = query.status ? { status: query.status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.waitlistEntry.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.waitlistEntry.count({ where }),
    ]);
    return paginated(rows, total, page, pageSize);
  }

  /** Approves a waitlist entry and returns the single-use code exactly once. */
  async approveWaitlist(id: string, actorUserId: string, input: { expiresInDays?: number; note?: string } = {}) {
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id } });
    if (!entry) throw AppError.notFound('Waitlist entry', id);

    const code = randomToken(18);
    const expiresAt = new Date(Date.now() + (input.expiresInDays ?? DEFAULT_INVITATION_DAYS) * 86_400_000);
    const invitation = await this.prisma.$transaction(async (tx) => {
      // Atomic claim: only one approval can flip PENDING -> APPROVED, so a single
      // entry can never yield two invitation codes under concurrent approvals.
      const claimed = await tx.waitlistEntry.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'APPROVED', decidedAt: new Date(), decidedById: actorUserId },
      });
      if (claimed.count !== 1) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This waitlist entry was already decided');
      }
      const created = await tx.invitation.create({
        data: {
          codeHash: sha256(code),
          email: entry.email,
          cohort: entry.cohort,
          source: 'WAITLIST',
          expiresAt,
          createdById: actorUserId,
          note: input.note,
        },
      });
      await tx.waitlistEntry.update({ where: { id }, data: { invitationId: created.id } });
      return created;
    });
    await this.audit.record({
      actorUserId,
      action: 'admin.waitlist_approved',
      targetType: 'waitlist_entry',
      targetId: id,
      metadata: { invitationId: invitation.id, cohort: invitation.cohort },
    });
    return { invitation: this.serialize(invitation), code };
  }

  async rejectWaitlist(id: string, actorUserId: string, note?: string) {
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id } });
    if (!entry) throw AppError.notFound('Waitlist entry', id);
    // Conditional claim: a reject racing an approval must not overwrite a decision.
    const claimed = await this.prisma.waitlistEntry.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'REJECTED', decidedAt: new Date(), decidedById: actorUserId, note: note ?? entry.note },
    });
    if (claimed.count !== 1) {
      throw new AppError(ERROR_CODES.CONFLICT, 'This waitlist entry was already decided');
    }
    const updated = await this.prisma.waitlistEntry.findUniqueOrThrow({ where: { id } });
    await this.audit.record({
      actorUserId,
      action: 'admin.waitlist_rejected',
      targetType: 'waitlist_entry',
      targetId: id,
    });
    return updated;
  }

  /** Right to erasure: an administrator can delete a waitlist entry on request. */
  async deleteWaitlist(id: string, actorUserId: string): Promise<void> {
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id } });
    if (!entry) throw AppError.notFound('Waitlist entry', id);
    await this.prisma.waitlistEntry.delete({ where: { id } });
    await this.audit.record({
      actorUserId,
      action: 'admin.waitlist_deleted',
      targetType: 'waitlist_entry',
      targetId: id,
    });
  }

  /** The code hash never leaves the database. */
  private serialize(invitation: Invitation) {
    return {
      id: invitation.id,
      email: invitation.email,
      cohort: invitation.cohort,
      source: invitation.source,
      expiresAt: invitation.expiresAt,
      revokedAt: invitation.revokedAt,
      usedAt: invitation.usedAt,
      usedByUserId: invitation.usedByUserId,
      note: invitation.note,
      createdAt: invitation.createdAt,
    };
  }

  private invalid(): AppError {
    return new AppError(ERROR_CODES.INVALID_TOKEN, 'This invitation code is invalid or has expired');
  }
}
