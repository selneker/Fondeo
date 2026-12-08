import type { Order } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.module';
import type { ProviderRegistry } from '../integrations/provider-registry';
import type { AuditService } from '../audit/audit.module';
import type { QueuePort } from '../queue/queue.port';
import type { AppConfig } from '../config/app-config';
import type { WalletService } from '../wallet/wallet.service';
import type { QuotasService } from '../quotas/quotas.service';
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
  costPrice: 1,
  salePrice: 1,
  unitPrice: 1,
  totalPrice: 1,
  currency: 'USD',
  quotaDay: null,
  quotaReleasedAt: null,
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
  handlers: { createTopup?: jest.Mock; getStatus?: jest.Mock; stuckOrders?: unknown[] } = {},
) {
  const store: { row: any } = { row: { ...initial } };

  const matchesWhere = (where: any): boolean => {
    return Object.entries(where).every(([key, value]) => {
      if (key === 'OR' && Array.isArray(value)) {
        return (value as any[]).some((sub) => matchesWhere(sub));
      }
      const row = store.row[key];
      if (value && typeof value === 'object') {
        if ('in' in (value as any)) return (value as { in: unknown[] }).in.includes(row);
        if ('not' in (value as any)) return row !== (value as { not: unknown }).not;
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
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    order: {
      findUnique: jest.fn(async () => ({ ...store.row })),
      findUniqueOrThrow: jest.fn(async () => ({ ...store.row })),
      findFirst: jest.fn(async ({ where }: any) =>
        where.upstream === store.row.upstream && where.upstreamOrderId === store.row.upstreamOrderId
          ? { ...store.row }
          : null,
      ),
      findMany: jest.fn(async () => handlers.stuckOrders ?? []),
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
    schedule: jest.fn(),
    drain: jest.fn().mockResolvedValue(undefined),
  } as unknown as QueuePort;
  const wallet = {
    credit: jest.fn().mockResolvedValue({ entry: {}, replayed: false }),
    debit: jest.fn(),
  } as unknown as WalletService;
  const quotas = { release: jest.fn().mockResolvedValue(undefined) } as unknown as QuotasService;
  const config = {
    orderMaxAttempts: 3,
    orderStuckMinutes: 10,
    orderReconcileIntervalMinutes: 60,
    orderProviderExpiryMinutes: 20,
    orderExpiryMarginMinutes: 5,
  } as AppConfig;

  return {
    service: new OrderExecutionService(
      prisma,
      registry as unknown as ProviderRegistry,
      audit,
      wallet,
      quotas,
      queue,
      config,
    ),
    prisma: prisma.order as unknown as { updateMany: jest.Mock; findMany: jest.Mock },
    registry,
    audit,
    queue,
    wallet,
    quotas,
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

  it('reschedules the next poll under a new job id', async () => {
    // Re-adding the id of the still-active poll job would be dropped by BullMQ.
    const inFlight = { ...baseOrder, status: 'PROCESSING', upstreamOrderId: 'up_1', pollAttempts: 1 } as unknown as Order;
    const harness = makeHarness(inFlight, {
      getStatus: jest.fn().mockResolvedValue({ status: 'pending' }),
    });

    await harness.service.poll(baseOrder.id);

    const [name, , options] = (harness.queue.add as jest.Mock).mock.calls[0];
    expect(name).toBe('order.poll');
    expect(options.jobId).not.toBe('order.poll:order_1');
    expect(options.jobId).toMatch(/^order\.poll:order_1:3$/);
  });

  it('registers and schedules the reconciliation job on init', () => {
    const harness = makeHarness(baseOrder);
    harness.service.onModuleInit();

    expect(harness.queue.process).toHaveBeenCalledWith('order.reconcile', expect.any(Function));
    expect(harness.queue.schedule).toHaveBeenCalledWith('order.reconcile', 3_600_000);
  });

  it('re-polls an old PROCESSING order that still knows its upstream id', async () => {
    const harness = makeHarness(baseOrder, {
      stuckOrders: [{ id: 'order_1', orgId: 'org_1', status: 'PROCESSING', upstreamOrderId: 'up_1', attempts: 1 }],
    });

    await harness.service.reconcileStuckOrders();

    expect(harness.queue.add).toHaveBeenCalledWith(
      'order.poll',
      { orderId: 'order_1' },
      expect.objectContaining({ jobId: expect.stringContaining('order_1:recover:') }),
    );
    expect(harness.audit.record).not.toHaveBeenCalled();
    const where = harness.prisma.findMany.mock.calls[0][0].where;
    const cutoff = (where.OR[0].updatedAt.lt as Date).getTime();
    expect(Date.now() - cutoff).toBeGreaterThanOrEqual(10 * 60_000 - 1000);
  });

  it('never auto-resends an old PROCESSING order with no upstream id', async () => {
    const processing = { ...baseOrder, status: 'PROCESSING' } as unknown as Order;
    const harness = makeHarness(processing, {
      stuckOrders: [{ id: 'order_1', orgId: 'org_1', status: 'PROCESSING', upstreamOrderId: null, attempts: 1 }],
    });

    await harness.service.reconcileStuckOrders();

    expect(harness.queue.add).not.toHaveBeenCalled();
    expect(harness.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'order.reconcile_required', targetId: 'order_1' }),
    );
    expect(harness.prisma.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'order_1', status: 'PROCESSING' }),
        data: expect.objectContaining({ status: 'PROCESSING', failureCode: 'RECONCILE_REQUIRED' }),
      }),
    );
  });

  it('re-runs an old PENDING order that was never sent', async () => {
    const harness = makeHarness(baseOrder, {
      stuckOrders: [{ id: 'order_1', orgId: 'org_1', status: 'PENDING', upstreamOrderId: null, attempts: 0 }],
    });

    await harness.service.reconcileStuckOrders();

    expect(harness.queue.add).toHaveBeenCalledWith(
      'order.execute',
      { orderId: 'order_1' },
      expect.objectContaining({ jobId: expect.stringContaining('order_1:recover:') }),
    );
    expect(harness.audit.record).not.toHaveBeenCalled();
  });

  it('never auto-resends an old PENDING order that already consumed an attempt', async () => {
    const harness = makeHarness(baseOrder, {
      stuckOrders: [{ id: 'order_1', orgId: 'org_1', status: 'PENDING', upstreamOrderId: null, attempts: 1 }],
    });

    await harness.service.reconcileStuckOrders();

    expect(harness.queue.add).not.toHaveBeenCalled();
    expect(harness.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'order.reconcile_required' }),
    );
    expect(harness.prisma.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PENDING' }),
        data: expect.objectContaining({ status: 'PROCESSING', failureCode: 'RECONCILE_REQUIRED' }),
      }),
    );
  });

  it('keeps a reconcile-required order out of the refundable failed state', async () => {
    // The wallet refunds on a definitive failure (FAILED/REFUNDED). A reconcile-required
    // order must stay PROCESSING, whatever the reason it was flagged.
    const processing = { ...baseOrder, status: 'PROCESSING' } as unknown as Order;
    const harness = makeHarness(processing, {
      stuckOrders: [
        { id: 'order_1', orgId: 'org_1', status: 'PROCESSING', upstreamOrderId: null, attempts: 1 },
        { id: 'order_2', orgId: 'org_1', status: 'PENDING', upstreamOrderId: null, attempts: 2 },
      ],
    });

    await harness.service.reconcileStuckOrders();

    const statuses = harness.prisma.updateMany.mock.calls.map((call) => call[0].data.status);
    expect(statuses).toEqual(['PROCESSING', 'PROCESSING']);
    expect(statuses).not.toContain('FAILED');
    expect(statuses).not.toContain('REFUNDED');
  });

  it('refunds exactly once and releases the quota on a definitive failure', async () => {
    const order = { ...baseOrder, quotaDay: new Date('2026-12-08T00:00:00.000Z') } as unknown as Order;
    const harness = makeHarness(order, {
      createTopup: jest.fn().mockRejectedValue(
        new UpstreamError('SHOP2TOPUP', 'INVALID_PLAYER', 'player rejected', false),
      ),
    });

    await harness.service.execute(baseOrder.id);

    expect(harness.store.row.status).toBe('FAILED');
    expect(harness.wallet.credit).toHaveBeenCalledTimes(1);
    expect(harness.wallet.credit).toHaveBeenCalledWith(
      'org_1',
      expect.objectContaining({ type: 'REFUND_CREDIT', refType: 'order', refId: 'order_1' }),
    );
    expect(harness.quotas.release).toHaveBeenCalledWith('org_1', 'TOPUP', '2026-12-08', expect.anything());
  });

  it('never refunds twice when the same failure is settled again', async () => {
    const inFlight = { ...baseOrder, status: 'PROCESSING', upstreamOrderId: 'up_1' } as unknown as Order;
    const harness = makeHarness(inFlight);

    await harness.service.settleFromWebhook({ upstreamOrderId: 'up_1', provider: 'SHOP2TOPUP', status: 'failed' });
    await harness.service.settleFromWebhook({ upstreamOrderId: 'up_1', provider: 'SHOP2TOPUP', status: 'failed' });

    expect(harness.wallet.credit).toHaveBeenCalledTimes(1);
  });

  it('moves SUCCESS to REFUNDED and credits once when the upstream refunds later', async () => {
    const inFlight = { ...baseOrder, status: 'PROCESSING', upstreamOrderId: 'up_1' } as unknown as Order;
    const harness = makeHarness(inFlight);

    await harness.service.settleFromWebhook({ upstreamOrderId: 'up_1', provider: 'SHOP2TOPUP', status: 'success' });
    await harness.service.settleFromWebhook({ upstreamOrderId: 'up_1', provider: 'SHOP2TOPUP', status: 'refunded' });

    expect(harness.store.row.status).toBe('REFUNDED');
    expect(harness.wallet.credit).toHaveBeenCalledTimes(1);
    expect(harness.wallet.credit).toHaveBeenCalledWith(
      'org_1',
      expect.objectContaining({ type: 'REFUND_CREDIT', refId: 'order_1' }),
    );
  });

  it('flags a partial delivery for manual review without crediting the wallet', async () => {
    const inFlight = { ...baseOrder, status: 'PROCESSING', upstreamOrderId: 'up_1' } as unknown as Order;
    const harness = makeHarness(inFlight);

    await harness.service.settleFromWebhook({ upstreamOrderId: 'up_1', provider: 'SHOP2TOPUP', status: 'partial' });

    expect(harness.store.row).toMatchObject({ status: 'PROCESSING', failureCode: 'RECONCILE_REQUIRED' });
    expect(harness.wallet.credit).not.toHaveBeenCalled();
  });

  it('flags a provider timeout without refunding or polling', async () => {
    const old = {
      ...baseOrder,
      status: 'PROCESSING',
      upstreamOrderId: 'up_1',
      createdAt: new Date(Date.now() - 30 * 60_000),
    } as unknown as Order;
    const harness = makeHarness(old, { getStatus: jest.fn() });

    await harness.service.poll(baseOrder.id);

    expect(harness.store.row).toMatchObject({ status: 'PROCESSING', failureCode: 'RECONCILE_REQUIRED' });
    expect(harness.registry.getStatus).not.toHaveBeenCalled();
    expect(harness.wallet.credit).not.toHaveBeenCalled();
  });

  it('leaves upstreamOrderId untouched when the failure happened before any upstream call', async () => {
    // Two such failures must coexist: writing '' would collide with the unique
    // (upstream, upstreamOrderId) index and block the second refund.
    const order = { ...baseOrder, upstreamOrderId: null } as unknown as Order;
    const harness = makeHarness(order, {
      createTopup: jest
        .fn()
        .mockRejectedValue(new UpstreamError('SHOP2TOPUP', 'PRICE_INCREASED', 'price increased', false)),
    });

    await harness.service.execute(baseOrder.id);

    const failedWrite = harness.prisma.updateMany.mock.calls
      .map((call) => call[0])
      .find((args) => args.data?.status === 'FAILED');
    expect(failedWrite).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(failedWrite!.data, 'upstreamOrderId')).toBe(false);
  });
});
