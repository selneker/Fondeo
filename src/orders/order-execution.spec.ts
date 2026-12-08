import type { Order } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.module';
import type { ProviderRegistry } from '../integrations/provider-registry';
import type { AuditService } from '../audit/audit.module';
import type { QueuePort } from '../queue/queue.port';
import type { AppConfig } from '../config/app-config';
import { UpstreamError } from '../integrations/types';
import { OrderExecutionService } from './order-execution.service';

const baseOrder = {
  id: 'order_1',
  orgId: 'org_1',
  status: 'PENDING',
  attempts: 0,
  pollAttempts: 0,
  idempotencyKey: 'idem_1',
  upstream: 'SHOP2TOPUP',
  upstreamOrderId: null,
  gameCode: 'FREE_FIRE',
  productExternalId: 'ff-100',
  playerId: '12345678',
  playerNickname: null,
  quantity: 1,
  unitPrice: 1,
  totalPrice: 1,
  currency: 'EUR',
  failureCode: null,
  failureMessage: null,
  metadata: null,
  completedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  createdById: null,
  apiKeyId: null,
  source: 'PANEL',
} as unknown as Order;

/**
 * In-memory single-row order store that honours the `where` clause of
 * `updateMany`, so a conditional status write behaves like PostgreSQL: a write
 * conditioned on a status that no longer holds affects zero rows. This is what
 * lets the interleaving tests below stand in for a webhook racing a worker.
 */
function makeHarness(
  initial: Order,
  handlers: { createTopup?: jest.Mock; getStatus?: jest.Mock } = {},
) {
  const store: { row: any } = { row: { ...initial } };

  const matchesWhere = (where: any): boolean => {
    return Object.entries(where).every(([key, value]) => {
      const row = store.row[key];
      if (value && typeof value === 'object' && 'in' in (value as any)) {
        return (value as { in: unknown[] }).in.includes(row);
      }
      return row === value;
    });
  };

  const applyData = (data: any): void => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && 'increment' in (value as any)) {
        store.row[key] = (store.row[key] ?? 0) + (value as { increment: number }).increment;
      } else {
        store.row[key] = value;
      }
    }
  };

  const prisma = {
    order: {
      findUnique: jest.fn(async () => ({ ...store.row })),
      findFirst: jest.fn(async ({ where }: any) =>
        where.upstream === store.row.upstream && where.upstreamOrderId === store.row.upstreamOrderId
          ? { ...store.row }
          : null,
      ),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (!matchesWhere(where)) return { count: 0 };
        applyData(data);
        return { count: 1 };
      }),
      update: jest.fn(async ({ data }: any) => {
        applyData(data);
        return { ...store.row };
      }),
    },
  } as unknown as PrismaService;

  const registry = {
    createTopup: handlers.createTopup ?? jest.fn(),
    getStatus: handlers.getStatus ?? jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const queue = {
    add: jest.fn().mockResolvedValue(undefined),
    process: jest.fn(),
    drain: jest.fn().mockResolvedValue(undefined),
  } as unknown as QueuePort;
  const config = { orderMaxAttempts: 3 } as AppConfig;

  return {
    service: new OrderExecutionService(prisma, registry as unknown as ProviderRegistry, audit, queue, config),
    registry,
    audit,
    queue,
    store,
  };
}

describe('OrderExecutionService', () => {
  it('claims a pending order and marks it successful', async () => {
    const harness = makeHarness(baseOrder, {
      createTopup: jest.fn().mockResolvedValue({
        provider: 'SHOP2TOPUP',
        result: { upstreamOrderId: 'up_1', status: 'success' },
      }),
    });
    await harness.service.execute(baseOrder.id);

    expect(harness.store.row).toMatchObject({ status: 'SUCCESS', upstreamOrderId: 'up_1', attempts: 1 });
    expect(harness.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'order.succeeded', targetId: 'order_1' }),
    );
  });

  it('records the upstream id and schedules a poll when the upstream is pending', async () => {
    const harness = makeHarness(baseOrder, {
      createTopup: jest.fn().mockResolvedValue({
        provider: 'SHOP2TOPUP',
        result: { upstreamOrderId: 'up_1', status: 'pending' },
      }),
    });
    await harness.service.execute(baseOrder.id);

    expect(harness.store.row).toMatchObject({ status: 'PROCESSING', upstreamOrderId: 'up_1' });
    expect(harness.queue.add).toHaveBeenCalledWith(
      'order.poll',
      { orderId: 'order_1' },
      expect.objectContaining({ delayMs: 30000 }),
    );
  });

  it('does not overwrite a settlement that happened during the upstream call', async () => {
    const harness = makeHarness(baseOrder);
    harness.registry.createTopup = jest.fn().mockImplementation(async () => {
      // A status webhook settles the order while the upstream call is in flight.
      harness.store.row = { ...harness.store.row, status: 'SUCCESS', upstreamOrderId: 'up_1' };
      return { provider: 'SHOP2TOPUP', result: { upstreamOrderId: 'up_2', status: 'pending' } };
    });
    await harness.service.execute(baseOrder.id);

    expect(harness.store.row).toMatchObject({ status: 'SUCCESS', upstreamOrderId: 'up_1' });
    expect(harness.queue.add).not.toHaveBeenCalledWith('order.poll', expect.anything(), expect.anything());
  });

  it('re-queues a retryable upstream failure', async () => {
    const harness = makeHarness(baseOrder, {
      createTopup: jest.fn().mockRejectedValue(
        new UpstreamError('SHOP2TOPUP', 'TIMEOUT', 'upstream timed out', true),
      ),
    });
    await harness.service.execute(baseOrder.id);

    expect(harness.store.row).toMatchObject({ status: 'PENDING', failureCode: 'RETRYING' });
    expect(harness.queue.add).toHaveBeenCalledWith(
      'order.execute',
      { orderId: 'order_1' },
      expect.objectContaining({ delayMs: 15000 }),
    );
  });

  it('marks the order failed when the error is not retryable', async () => {
    const harness = makeHarness(baseOrder, {
      createTopup: jest.fn().mockRejectedValue(
        new UpstreamError('SHOP2TOPUP', 'INVALID_PLAYER', 'player rejected', false),
      ),
    });
    await harness.service.execute(baseOrder.id);

    expect(harness.store.row).toMatchObject({ status: 'FAILED', failureCode: 'INVALID_PLAYER' });
    expect(harness.queue.add).not.toHaveBeenCalled();
  });

  it('ignores an order that another worker already claimed', async () => {
    const createTopup = jest.fn();
    const claimed = { ...baseOrder, status: 'PROCESSING' } as unknown as Order;
    const harness = makeHarness(claimed, { createTopup });
    await harness.service.execute(baseOrder.id);

    expect(createTopup).not.toHaveBeenCalled();
    expect(harness.store.row.status).toBe('PROCESSING');
  });

  it('lets the first settlement win when a poll races a webhook', async () => {
    const inFlight = { ...baseOrder, status: 'PROCESSING', upstreamOrderId: 'up_1' } as unknown as Order;
    const harness = makeHarness(inFlight);
    harness.registry.getStatus = jest.fn().mockImplementation(async () => {
      // The webhook lands (and fails the order) while the poll is in flight.
      await harness.service.settleFromWebhook({
        upstreamOrderId: 'up_1',
        provider: 'SHOP2TOPUP',
        status: 'failed',
        failureCode: 'UPSTREAM_ERROR',
      });
      return { status: 'success' };
    });

    await harness.service.poll(baseOrder.id);

    expect(harness.store.row.status).toBe('FAILED');
    expect(harness.audit.record).toHaveBeenCalledTimes(1);
    expect(harness.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'order.failed' }));
  });

  it('ignores a second webhook that carries a different status', async () => {
    const inFlight = { ...baseOrder, status: 'PROCESSING', upstreamOrderId: 'up_1' } as unknown as Order;
    const harness = makeHarness(inFlight);

    await harness.service.settleFromWebhook({ upstreamOrderId: 'up_1', provider: 'SHOP2TOPUP', status: 'success' });
    await harness.service.settleFromWebhook({
      upstreamOrderId: 'up_1',
      provider: 'SHOP2TOPUP',
      status: 'failed',
      failureCode: 'LATE',
    });

    expect(harness.store.row.status).toBe('SUCCESS');
    expect(harness.audit.record).toHaveBeenCalledTimes(1);
  });
});
