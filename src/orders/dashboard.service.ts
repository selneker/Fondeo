import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';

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
    const since = this.rangeStart(range);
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
        SELECT date_trunc('day', "createdAt") AS day, "status", COUNT(*)::bigint AS count, COALESCE(SUM("totalPrice"), 0) AS volume
        FROM "orders"
        WHERE "orgId" = ${orgId} AND "createdAt" >= ${since}
        GROUP BY 1, 2
        ORDER BY 1`,
    ]);

    const statuses = Object.values(OrderStatus);
    const counts = Object.fromEntries(statuses.map((status) => [status, 0])) as Record<OrderStatus, number>;
    const volumes: Record<string, number> = {};
    let totalOrders = 0;
    let successVolume = 0;

    for (const row of byStatusCurrency) {
      const count = row._count._all;
      counts[row.status] += count;
      totalOrders += count;
      const volume = row._sum.totalPrice ? Number(row._sum.totalPrice) : 0;
      if (row.status === 'SUCCESS' && volume > 0) {
        volumes[row.currency] = (volumes[row.currency] ?? 0) + volume;
        successVolume += volume;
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

    return {
      range,
      since,
      orders: {
        total: totalOrders,
        byStatus: counts,
        successRate: totalOrders === 0 ? 0 : Number(((counts.SUCCESS / totalOrders) * 100).toFixed(2)),
        successVolume,
        volumeByCurrency: volumes,
        averageOrderValue: counts.SUCCESS === 0 ? 0 : Number((successVolume / counts.SUCCESS).toFixed(2)),
      },
      playerChecks,
      series: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)),
    };
  }

  private rangeStart(range: DashboardRange): Date {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (range === '7d') start.setUTCDate(start.getUTCDate() - 6);
    if (range === '30d') start.setUTCDate(start.getUTCDate() - 29);
    return start;
  }
}
