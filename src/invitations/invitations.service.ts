import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Cohort, Invitation, Prisma, WaitlistStatus } from '@prisma/client';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';
import { randomToken } from '../common/utils';
import { sha256 } from '../auth/token';
import { InjectMail } from '../mail/mail.module';
import type { MailMessage, MailPort } from '../mail/mail.port';
import { InjectQueue } from '../queue/queue.module';
import type { QueuePort } from '../queue/queue.port';

export const DEFAULT_INVITATION_DAYS = 14;

/** Day offsets (from signup) of the automated prospection emails. Five emails max. */
export const PROSPECTION_SCHEDULE_DAYS = [0, 2, 5, 9, 13] as const;
const PROSPECTION_MAX_PER_RUN = 100;
const UNSUBSCRIBE_TTL_SECONDS = 90 * 86_400;
const DAY_MS = 86_400_000;

/** Subject + text of each prospection step, in order. */
const PROSPECTION_MESSAGES: ReadonlyArray<readonly [string, string]> = [
  [
    'Fondeo ouvre le 21 décembre',
    'Bonjour,\n\nLa bêta Fondeo ouvre le 21 décembre : un panel et une API pour revendre des top-ups gaming à Madagascar. Trois places sont réservées à cette première vague.\n\nL’essai gratuit dure 7 jours, sans carte et sans engagement. Répondez à cet e-mail pour réserver votre place.',
  ],
  [
    'Plus que quelques jours',
    'Bonjour,\n\nL’ouverture de la bêta Fondeo approche : le 21 décembre. Le panel, le portefeuille et la vérification des joueurs sont prêts ; il reste trois places pour cette première vague.\n\nRépondez à cet e-mail si vous voulez en faire partie.',
  ],
  [
    'Dernière ligne droite',
    'Bonjour,\n\nNous ouvrons lundi 21 décembre. Après cette première vague, les places suivantes seront distribuées au compte-gouttes pour garder un suivi sérieux.\n\nRépondez maintenant si vous souhaitez être dans les trois premiers.',
  ],
  [
    'C’est ouvert',
    'Bonjour,\n\nLa bêta Fondeo est ouverte. L’essai gratuit de 7 jours donne accès au panel, au catalogue et à la vérification des joueurs, sans carte.\n\nRépondez à cet e-mail pour recevoir votre code d’inscription.',
  ],
  [
    'Dernier rappel',
    'Bonjour,\n\nDernier rappel : les places de la première vague sont presque toutes prises. Si vous voulez tester Fondeo, répondez à cet e-mail et nous vous envoyons un code.\n\nÀ bientôt.',
  ],
];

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
export class InvitationsService implements OnModuleInit {
  private readonly logger = new Logger(InvitationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectQueue() private readonly queue: QueuePort,
    @InjectMail() private readonly mail: MailPort,
  ) {}

  onModuleInit(): void {
    if (!this.config.prospectionEnabled) return;
    this.queue.process('waitlist.prospection', async () => {
      await this.runProspection();
    });
    this.queue.schedule('waitlist.prospection', DAY_MS);
  }

  /**
   * Sends the next due prospection email to every pending, consented entry.
   * The step is claimed before the send so two instances cannot both send it;
   * a failed send releases the claim and is retried by the next run.
   */
  async runProspection(now = new Date()): Promise<{ sent: number }> {
    // A localhost link in a production email is useless: refuse to send instead.
    if (this.config.isProduction && !/^https:\/\//.test(this.config.appUrl)) {
      this.logger.error('Prospection skipped: APP_URL must be an https URL in production');
      return { sent: 0 };
    }

    let sent = 0;
    // One query per step, so more than 100 entries cannot starve the newest ones.
    for (let step = 0; step < PROSPECTION_SCHEDULE_DAYS.length; step += 1) {
      const dueBefore = new Date(now.getTime() - PROSPECTION_SCHEDULE_DAYS[step] * DAY_MS);
      const entries = await this.prisma.waitlistEntry.findMany({
        where: {
          status: 'PENDING',
          unsubscribedAt: null,
          prospectionStep: step,
          createdAt: { lte: dueBefore },
        },
        orderBy: { createdAt: 'asc' },
        take: PROSPECTION_MAX_PER_RUN - sent,
      });

      for (const entry of entries) {
        // Claim the step before sending: two instances cannot both send it.
        const claimed = await this.prisma.waitlistEntry.updateMany({
          where: { id: entry.id, prospectionStep: step, status: 'PENDING', unsubscribedAt: null },
          data: { prospectionStep: step + 1, lastProspectionAt: now },
        });
        if (claimed.count !== 1) continue;

        try {
          await this.mail.send(this.prospectionMessage(entry, step));
          sent += 1;
        } catch (error) {
          await this.prisma.waitlistEntry.updateMany({
            where: { id: entry.id, prospectionStep: step + 1 },
            data: { prospectionStep: step },
          });
          this.logger.error(
            `Prospection email ${step + 1} failed for entry ${entry.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      if (sent >= PROSPECTION_MAX_PER_RUN) break;
    }

    if (sent > 0) this.logger.log(`Prospection: ${sent} email(s) sent`);
    return { sent };
  }

  /** Idempotent opt-out. Returns false only for an invalid or expired token. */
  async unsubscribe(token: string): Promise<boolean> {
    const id = this.verifyUnsubscribeToken(token);
    if (!id) return false;
    await this.prisma.waitlistEntry.updateMany({
      where: { id, unsubscribedAt: null },
      data: { unsubscribedAt: new Date() },
    });
    return (await this.prisma.waitlistEntry.count({ where: { id } })) > 0;
  }

  /** Static, no user input: safe to return as HTML. */
  unsubscribePage(ok: boolean): string {
    const title = ok ? 'Désinscription confirmée' : 'Lien invalide';
    const message = ok
      ? 'Vous ne recevrez plus les e-mails de prospection Fondeo.'
      : 'Ce lien de désinscription est invalide ou a expiré.';
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${title}</h1><p>${message}</p><p><a href="${this.config.panelUrl}">Retour à Fondeo</a></p></body></html>`;
  }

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

  private prospectionMessage(entry: { id: string; email: string }, step: number): MailMessage {
    const [subject, body] = PROSPECTION_MESSAGES[step];
    return {
      to: entry.email,
      subject,
      text: `${body}\n\n—\nSe désinscrire : ${this.unsubscribeUrl(entry.id)}`,
    };
  }

  private unsubscribeUrl(entryId: string, now = new Date()): string {
    const expiresAt = Math.floor(now.getTime() / 1000) + UNSUBSCRIBE_TTL_SECONDS;
    const payload = Buffer.from(`${entryId}.${expiresAt}`).toString('base64url');
    const signature = createHmac('sha256', this.config.apiKeyPepper).update(payload).digest('base64url');
    return `${this.config.appUrl.replace(/\/+$/, '')}/v1/waitlist/unsubscribe?token=${encodeURIComponent(
      `${payload}.${signature}`,
    )}`;
  }

  private verifyUnsubscribeToken(token: string): string | null {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return null;
    const expected = createHmac('sha256', this.config.apiKeyPepper).update(payload).digest('base64url');
    const given = Buffer.from(signature);
    const wanted = Buffer.from(expected);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
    const [id, expiresAtRaw] = Buffer.from(payload, 'base64url').toString('utf8').split('.');
    const expiresAt = Number(expiresAtRaw);
    if (!id || !Number.isInteger(expiresAt) || expiresAt * 1000 < Date.now()) return null;
    return id;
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
