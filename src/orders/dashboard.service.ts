import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { safeTimezone } from '../common/timezone';

export type DashboardRange = 'today' | '7d' | '30d';

export interface DashboardFilters {
  range?: DashboardRange;
  gameCode?: string;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async stats(orgId: string, filters: DashboardFilters) {
    const range = filters.range ?? 'today';
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { timezone: true },
    });
    const timezone = safeTimezone(org?.timezone);
    const since = this.rangeStart(range, timezone);
    const where: Prisma.OrderWhereInput = {
      orgId,
      createdAt: { gte: since },
      ...(filters.gameCode ? { gameCode: filters.gameCode.toUpperCase() } : {}),
    };

    const [byStatusCurrency, playerChecks, seriesRows] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['status', 'currency'],
        where,
        _count: { _all: true },
        _sum: { totalPrice: true },
      }),
      this.prisma.playerCheck.count({
        where: {
          orgId,
          createdAt: { gte: since },
          ...(filters.gameCode ? { gameCode: filters.gameCode.toUpperCase() } : {}),
        },
      }),
      this.prisma.$queryRaw<Array<{ day: Date; status: OrderStatus; count: bigint; volume: Prisma.Decimal | number }>>`
        SELECT date_trunc('day', ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}) AS day, "status", COUNT(*)::bigint AS count, COALESCE(SUM("totalPrice"), 0) AS volume
        FROM "orders"
        WHERE "orgId" = ${orgId} AND "createdAt" >= ${since}
        GROUP BY 1, 2
        ORDER BY 1`,
    ]);

    const statuses = Object.values(OrderStatus);
    const counts = Object.fromEntries(statuses.map((status) => [status, 0])) as Record<OrderStatus, number>;
    const volumes: Record<string, number> = {};
    const successCounts: Record<string, number> = {};
    let totalOrders = 0;
    let successVolume = 0;

    for (const row of byStatusCurrency) {
      const count = row._count._all;
      counts[row.status] += count;
      totalOrders += count;
      const volume = row._sum.totalPrice ? Number(row._sum.totalPrice) : 0;
      if (row.status === 'SUCCESS') {
        successCounts[row.currency] = (successCounts[row.currency] ?? 0) + count;
        if (volume > 0) {
          volumes[row.currency] = (volumes[row.currency] ?? 0) + volume;
          successVolume += volume;
        }
      }
    }

    const series = new Map<string, { day: string; orders: number; success: number; failed: number; volume: number }>();
    for (const row of seriesRows) {
      const day = row.day.toISOString().slice(0, 10);
      const entry = series.get(day) ?? { day, orders: 0, success: 0, failed: 0, volume: 0 };
      const count = Number(row.count);
      entry.orders += count;
      if (row.status === 'SUCCESS') {
        entry.success += count;
        entry.volume += Number(row.volume);
      }
      if (row.status === 'FAILED') entry.failed += count;
      series.set(day, entry);
    }

    const currencies = Object.keys(volumes);
    // A single average is meaningless when EUR and USD orders coexist: return the number
    // for one currency, or a per-currency map (the panel already renders objects).
    const averageOrderValueByCurrency = Object.fromEntries(
      currencies.map((currency) => {
        const success = successCounts[currency] ?? 0;
        return [currency, success === 0 ? 0 : Number(((volumes[currency] ?? 0) / success).toFixed(2))];
      }),
    );
    const averageOrderValue =
      currencies.length <= 1 ? (currencies[0] ? averageOrderValueByCurrency[currencies[0]] ?? 0 : 0) : averageOrderValueByCurrency;

    return {
      range,
      since,
      orders: {
        total: totalOrders,
        byStatus: counts,
        successRate: totalOrders === 0 ? 0 : Number(((counts.SUCCESS / totalOrders) * 100).toFixed(2)),
        successVolume,
        volumeByCurrency: volumes,
        averageOrderValue,
        averageOrderValueByCurrency,
      },
      playerChecks,
      series: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)),
    };
  }

  private rangeStart(range: DashboardRange, timezone: string): Date {
    const start = this.startOfLocalDay(new Date(), timezone);
    if (range === '7d') start.setUTCDate(start.getUTCDate() - 6);
    if (range === '30d') start.setUTCDate(start.getUTCDate() - 29);
    return start;
  }

  /** UTC instant of local midnight in `timezone` (second pass handles DST). */
  private startOfLocalDay(now: Date, timezone: string): Date {
    const { year, month, day } = this.localDate(now, timezone);
    let guess = Date.UTC(year, month - 1, day);
    for (let i = 0; i < 2; i += 1) {
      guess = Date.UTC(year, month - 1, day) - this.zoneOffsetMs(new Date(guess), timezone);
    }
    return new Date(guess);
  }

  private localDate(date: Date, timezone: string): { year: number; month: number; day: number } {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
      return { year: value('year'), month: value('month'), day: value('day') };
    } catch {
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
    }
  }

  /** Offset of `timezone` from UTC at `date`, in milliseconds (positive east). */
  private zoneOffsetMs(date: Date, timezone: string): number {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).formatToParts(date);
      const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
      const asUtc = Date.UTC(
        value('year'),
        value('month') - 1,
        value('day'),
        value('hour'),
        value('minute'),
        value('second'),
      );
      return asUtc - date.getTime();
    } catch {
      return 0;
    }
  }
}
