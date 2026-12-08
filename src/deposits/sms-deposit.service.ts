import { Injectable } from '@nestjs/common';
import { Prisma, SmsDepositEvent, SmsDepositEventStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { sha256 } from '../auth/token';
import { PaginationQuery, paginated, paginationArgs } from '../common/pagination';
import { normalizeMsisdn, parseSms } from './sms-parser';
import type { SmsParseResult } from './sms-parser';
import type { SmsDepositDto } from './sms-deposit.dto';

const DEFAULT_PROVIDER = 'sms-gateway';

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

/**
 * Stores every SMS from the dedicated phone and files it for review. It never moves
 * money: a match only links the deposit request the admin still has to approve.
 */
@Injectable()
export class SmsDepositService {
  constructor(private readonly prisma: PrismaService) {}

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
    try {
      const event = await this.prisma.smsDepositEvent.create({
        data: {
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
        },
      });
      return this.toResult(event, false);
    } catch (error) {
      // Two identical SMS arriving together: the loser replays the winner's event.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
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

    // shortcut: two SMS racing on one request can both link as MATCHED; one SMS per
    // request is not yet enforced by the DB. Add a partial unique index past the beta.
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
