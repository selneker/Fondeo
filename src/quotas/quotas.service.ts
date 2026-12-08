import { Inject, Injectable } from '@nestjs/common';
import { Prisma, QuotaMetric } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.module';
import { AppError, ERROR_CODES } from '../common/errors';
import type { AppConfig } from '../config/app-config';
import { APP_CONFIG } from '../config/app-config.module';

export interface QuotaState {
  metric: QuotaMetric;
  used: number;
  limit: number | null;
  remaining: number | null;
  softLimitReached: boolean;
  /** Local calendar day the counter belongs to (YYYY-MM-DD), stored on the order. */
  day: string;
}

const UNLIMITED = 2_147_483_647;

@Injectable()
export class QuotasService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Atomically consumes `amount` units of a daily quota.
   * The conditional UPSERT is the source of truth, so concurrent requests cannot
   * exceed the limit (no read-then-write race).
   */
  async consume(
    orgId: string,
    metric: QuotaMetric,
    limit: number | null,
    options: {
      amount?: number;
      softRatio?: number;
      timezone?: string;
      /** Run inside the caller's transaction so order creation and quota stay atomic. */
      client?: Prisma.TransactionClient;
    } = {},
  ): Promise<QuotaState> {
    const amount = options.amount ?? 1;
    const softRatio = options.softRatio ?? this.config.quotaSoftLimitRatio;
    const timezone = options.timezone ?? (await this.orgTimezone(orgId));
    const day = this.dayKey(timezone);
    const effectiveLimit = limit ?? UNLIMITED;
    const db = options.client ?? this.prisma;

    if (limit !== null && (limit <= 0 || amount > limit)) {
      const used = await this.currentUsed(orgId, metric, day, db);
      throw new AppError(ERROR_CODES.QUOTA_EXCEEDED, `Daily ${this.label(metric)} quota exceeded`, {
        details: { metric, limit, used },
      });
    }

    const rows = await db.$queryRaw<Array<{ used: number }>>`
      INSERT INTO "quota_usages" ("id", "orgId", "metric", "day", "used", "updatedAt")
      VALUES (${randomUUID()}, ${orgId}, ${metric}::"QuotaMetric", ${day}::date, ${amount}, NOW())
      ON CONFLICT ("orgId", "metric", "day")
      DO UPDATE SET "used" = "quota_usages"."used" + ${amount}, "updatedAt" = NOW()
      WHERE "quota_usages"."used" + ${amount} <= ${effectiveLimit}
      RETURNING "used"
    `;

    if (rows.length === 0 || rows[0] === undefined) {
      const used = await this.currentUsed(orgId, metric, day, db);
      throw new AppError(ERROR_CODES.QUOTA_EXCEEDED, `Daily ${this.label(metric)} quota exceeded`, {
        details: { metric, limit, used },
      });
    }

    const used = Number(rows[0].used);
    return this.state(metric, used, limit, softRatio, day);
  }

  async peek(orgId: string, metric: QuotaMetric, limit: number | null, timezone?: string): Promise<QuotaState> {
    const tz = timezone ?? (await this.orgTimezone(orgId));
    const day = this.dayKey(tz);
    const used = await this.currentUsed(orgId, metric, day);
    return this.state(metric, used, limit, this.config.quotaSoftLimitRatio, day);
  }

  /** Gives back one consumed unit (order refunded); never drives the counter below zero. */
  async release(
    orgId: string,
    metric: QuotaMetric,
    day: string,
    client?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = client ?? this.prisma;
    await db.$executeRaw`
      UPDATE "quota_usages" SET "used" = GREATEST("used" - 1, 0), "updatedAt" = NOW()
      WHERE "orgId" = ${orgId} AND "metric" = ${metric}::"QuotaMetric" AND "day" = ${day}::date
    `;
  }

  private state(metric: QuotaMetric, used: number, limit: number | null, softRatio: number, day: string): QuotaState {
    const softLimit = limit === null ? null : Math.max(1, Math.ceil(limit * softRatio));
    return {
      metric,
      used,
      limit,
      remaining: limit === null ? null : Math.max(0, limit - used),
      softLimitReached: softLimit !== null && used >= softLimit,
      day,
    };
  }

  private async currentUsed(
    orgId: string,
    metric: QuotaMetric,
    day: string,
    db: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const rows = await db.$queryRaw<Array<{ used: number }>>`
      SELECT "used" FROM "quota_usages"
      WHERE "orgId" = ${orgId} AND "metric" = ${metric}::"QuotaMetric" AND "day" = ${day}::date
      LIMIT 1
    `;
    return rows[0] ? Number(rows[0].used) : 0;
  }

  private async orgTimezone(orgId: string): Promise<string> {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { timezone: true },
    });
    return org?.timezone ?? 'UTC';
  }

  /** Local calendar day as YYYY-MM-DD (quota reset at local midnight). */
  private dayKey(timezone: string): string {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }

  private label(metric: QuotaMetric): string {
    return metric === 'PLAYER_CHECK' ? 'player check' : 'top-up';
  }
}
