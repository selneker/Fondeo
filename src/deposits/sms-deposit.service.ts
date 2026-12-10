import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma, SmsDepositEvent, SmsDepositEventStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { sha256 } from '../auth/token';
import { PaginationQuery, paginated, paginationArgs } from '../common/pagination';
import { normalizeMsisdn, parseSms } from './sms-parser';
import type { SmsParseResult } from './sms-parser';
import type { SmsDepositDto } from './sms-deposit.dto';
import { InjectQueue } from '../queue/queue.module';
import type { QueuePort } from '../queue/queue.port';
import { InjectConfig } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';

const DEFAULT_PROVIDER = 'sms-gateway';
/** Stored once the raw SMS (numbers, names) reaches its retention limit. */
const REDACTED_PAYLOAD = { redacted: true };
/** The purge is idempotent: a few times a day is plenty, no need to run it per ingest. */
const RETENTION_SWEEP_MS = 6 * 60 * 60 * 1000;

export interface SmsIngestInput {
  body: SmsDepositDto;
  rawBody: Buffer;
}

export interface SmsIngestResult {
  duplicate: boolean;
  status: SmsDepositEventStatus;
  eventId: string;
  requestId: string | null;
  matchReason: string | null;
}

export interface SmsEventListQuery extends PaginationQuery {
  status?: SmsDepositEventStatus;
}

interface MatchOutcome {
  status: SmsDepositEventStatus;
  requestId?: string;
  reason?: string;
}

/** P2002 `meta.target` lists the unique fields that collided. */
function uniqueTargets(error: Prisma.PrismaClientKnownRequestError): string[] {
  const target = error.meta?.target;
  return Array.isArray(target) ? (target as string[]) : [];
}

/**
 * Stores every SMS from the dedicated phone and files it for review. It never moves
 * money: a match only links the deposit request the admin still has to approve.
 */
@Injectable()
export class SmsDepositService implements OnModuleInit {
  private readonly logger = new Logger(SmsDepositService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue() private readonly queue: QueuePort,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.queue.process('sms.retention', async () => {
      await this.purgeExpiredPayloads();
    });
    this.queue.schedule('sms.retention', RETENTION_SWEEP_MS);
  }

  /**
   * Redacts the raw SMS (numbers, names) once older than SMS_RETENTION_DAYS. The event
   * and its parsed fields stay for reconciliation and audit; only the message is dropped.
   */
  async purgeExpiredPayloads(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - this.config.smsRetentionDays * 86_400_000);
    const { count } = await this.prisma.smsDepositEvent.updateMany({
      where: { createdAt: { lt: cutoff }, NOT: { payload: { equals: REDACTED_PAYLOAD } } },
      data: { payload: REDACTED_PAYLOAD },
    });
    if (count > 0) this.logger.log(`Redacted the payload of ${count} expired SMS event(s)`);
    return count;
  }

  async ingest(input: SmsIngestInput): Promise<SmsIngestResult> {
    const provider = input.body.provider ?? DEFAULT_PROVIDER;
    const receivedAt = input.body.receivedAt ? new Date(input.body.receivedAt) : new Date();
    const bodyHash = sha256(input.rawBody.toString('utf8'));
    const parsed = parseSms({ sender: input.body.sender, message: input.body.message });
    // Idempotency on the operator transaction id first, on the body hash as a fallback.
    const externalId = parsed.transactionRef
      ? `tx:${parsed.operator}:${parsed.transactionRef}`
      : `hash:${bodyHash}`;

    const existing = await this.findExisting(provider, externalId);
    if (existing) return this.toResult(existing, true);

    const outcome = await this.match(parsed, receivedAt);
    const data: Prisma.SmsDepositEventUncheckedCreateInput = {
      provider,
      externalId,
      bodyHash,
      sender: input.body.sender,
      operator: parsed.operator ?? null,
      status: outcome.status,
      receivedAt,
      payerNumber: parsed.payerNumber ?? null,
      amount: parsed.amount ?? null,
      transactionRef: parsed.transactionRef ?? null,
      requestId: outcome.requestId ?? null,
      matchReason: outcome.reason ?? null,
      payload: { sender: input.body.sender, message: input.body.message, receivedAt: receivedAt.toISOString() },
    };
    try {
      const event = await this.prisma.smsDepositEvent.create({ data });
      return this.toResult(event, false);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        // Lost the race for the single MATCHED slot of a request: file it for review.
        if (uniqueTargets(error).includes('requestId')) {
          const reviewed = await this.prisma.smsDepositEvent.create({
            data: { ...data, status: 'REVIEW', requestId: null, matchReason: 'REQUEST_ALREADY_MATCHED' },
          });
          return this.toResult(reviewed, false);
        }
        // Two identical SMS arriving together: the loser replays the winner's event.
        const raced = await this.findExisting(provider, externalId);
        if (raced) return this.toResult(raced, true);
      }
      throw error;
    }
  }

  async list(query: SmsEventListQuery = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.SmsDepositEventWhereInput = query.status ? { status: query.status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.smsDepositEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { request: { select: { id: true, orgId: true, status: true, operator: true, payerNumber: true } } },
      }),
      this.prisma.smsDepositEvent.count({ where }),
    ]);
    return paginated(rows.map((row) => this.serialize(row)), total, page, pageSize);
  }

  private async match(parsed: SmsParseResult, receivedAt: Date): Promise<MatchOutcome> {
    if (parsed.status === 'IGNORED') return { status: 'IGNORED', reason: parsed.reason };
    if (parsed.status === 'UNKNOWN') return { status: 'UNKNOWN', reason: parsed.reason };
    if (!parsed.operator || !parsed.payerNumber) return { status: 'UNKNOWN', reason: 'UNPARSED_BODY' };

    const candidates = await this.prisma.depositRequest.findMany({
      where: {
        method: 'MOBILE_MONEY',
        operator: parsed.operator,
        status: 'PENDING',
        createdAt: { lte: receivedAt },
        expiresAt: { gte: receivedAt },
      },
      select: { id: true, payerNumber: true, expectedAmount: true },
    });

    const wanted = normalizeMsisdn(parsed.payerNumber);
    const byNumber = candidates.filter((candidate) => normalizeMsisdn(candidate.payerNumber) === wanted);
    if (byNumber.length === 0) return { status: 'REVIEW', reason: 'NO_CANDIDATE' };

    // A payer may overpay to cover withdrawal fees, never underpay the declared amount.
    const received = new Prisma.Decimal(parsed.amount!);
    const eligible = byNumber.filter(
      (candidate) => !candidate.expectedAmount || received.gte(candidate.expectedAmount),
    );
    if (eligible.length === 0) return { status: 'REVIEW', reason: 'AMOUNT_BELOW_EXPECTED' };
    if (eligible.length > 1) return { status: 'REVIEW', reason: 'MULTIPLE_CANDIDATES' };

    // Fast path only: the unique index on requestId is the real guard, this check
    // just keeps the common race off the failed-insert path.
    const requestId = eligible[0].id;
    const alreadyMatched = await this.prisma.smsDepositEvent.findFirst({
      where: { requestId, status: 'MATCHED' },
      select: { id: true },
    });
    if (alreadyMatched) return { status: 'REVIEW', reason: 'REQUEST_ALREADY_MATCHED' };
    return { status: 'MATCHED', requestId };
  }

  private findExisting(provider: string, externalId: string) {
    return this.prisma.smsDepositEvent.findUnique({ where: { provider_externalId: { provider, externalId } } });
  }

  private toResult(event: SmsDepositEvent, duplicate: boolean): SmsIngestResult {
    return {
      duplicate,
      status: event.status,
      eventId: event.id,
      requestId: event.requestId,
      matchReason: event.matchReason,
    };
  }

  private serialize(event: SmsDepositEvent & { request?: unknown }) {
    return { ...event, amount: event.amount ? event.amount.toFixed(6) : null };
  }
}
