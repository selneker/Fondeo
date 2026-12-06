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

function makeService(order: Order, createTopup: jest.Mock) {
  const prisma = {
    order: {
      findUnique: jest.fn().mockResolvedValue(order),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue(order),
    },
  } as unknown as PrismaService;
  const registry = { createTopup } as unknown as ProviderRegistry;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const queue = {
    add: jest.fn().mockResolvedValue(undefined),
    process: jest.fn(),
    drain: jest.fn().mockResolvedValue(undefined),
  } as unknown as QueuePort;
  const config = { orderMaxAttempts: 3 } as AppConfig;
  return { service: new OrderExecutionService(prisma, registry, audit, queue, config), prisma, queue };
}

describe('OrderExecutionService', () => {
  it('claims a pending order and marks it successful', async () => {
    const createTopup = jest.fn().mockResolvedValue({
      provider: 'SHOP2TOPUP',
      result: { upstreamOrderId: 'up_1', status: 'success' },
    });
    const { service, prisma } = makeService(baseOrder, createTopup);
    await service.execute(baseOrder.id);

    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order_1', status: 'PENDING' },
      data: { status: 'PROCESSING', attempts: { increment: 1 } },
    });
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order_1' },
        data: expect.objectContaining({ status: 'SUCCESS', upstreamOrderId: 'up_1' }),
      }),
    );
  });

  it('re-queues a retryable upstream failure', async () => {
    const createTopup = jest.fn().mockRejectedValue(
      new UpstreamError('SHOP2TOPUP', 'TIMEOUT', 'upstream timed out', true),
    );
    const { service, prisma, queue } = makeService(baseOrder, createTopup);
    await service.execute(baseOrder.id);

    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING', failureCode: 'RETRYING' }),
      }),
    );
    expect(queue.add).toHaveBeenCalledWith(
      'order.execute',
      { orderId: 'order_1' },
      expect.objectContaining({ delayMs: 15000 }),
    );
  });

  it('marks the order failed when the error is not retryable', async () => {
    const createTopup = jest.fn().mockRejectedValue(
      new UpstreamError('SHOP2TOPUP', 'INVALID_PLAYER', 'player rejected', false),
    );
    const { service, prisma, queue } = makeService(baseOrder, createTopup);
    await service.execute(baseOrder.id);

    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED', failureCode: 'INVALID_PLAYER' }),
      }),
    );
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('ignores an order that another worker already claimed', async () => {
    const createTopup = jest.fn();
    const { service, prisma } = makeService(baseOrder, createTopup);
    (prisma.order.updateMany as jest.Mock).mockResolvedValueOnce({ count: 0 });
    await service.execute(baseOrder.id);
    expect(createTopup).not.toHaveBeenCalled();
  });
});
