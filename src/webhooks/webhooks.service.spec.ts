import { createHmac } from 'node:crypto';
import type { AppConfig } from '../config/app-config';
import type { OrderExecutionService } from '../orders/order-execution.service';
import type { PrismaService } from '../prisma/prisma.module';
import { WebhooksService } from './webhooks.service';

const SECRET = 'webhook-secret';

function setup() {
  const prisma = {
    webhookEvent: {
      create: jest.fn().mockResolvedValue({ id: 'wh_1' }),
      update: jest.fn().mockResolvedValue({}),
    },
  } as unknown as PrismaService;
  const execution = {
    settleFromWebhook: jest.fn().mockResolvedValue({ id: 'ord_1' }),
  } as unknown as OrderExecutionService;
  const config = {
    integrationsMode: 'fake',
    shop2topup: { webhookSecret: SECRET },
  } as unknown as AppConfig;
  return { prisma, execution, service: new WebhooksService(prisma, execution, config) };
}

function sign(body: string): string {
  return `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
}

describe('WebhooksService.handleTopup', () => {
  it('accepts the documented sha256= signature and settles the order', async () => {
    const { service, execution, prisma } = setup();
    const body = JSON.stringify({
      event: 'order.completed',
      timestamp: '2026-03-11T14:30:00.000Z',
      data: { order_id: 'o_1', status: 'completed' },
    });

    await expect(
      service.handleTopup('shop2topup', Buffer.from(body), {
        'x-shop2topup-signature': sign(body),
        'x-shop2topup-event': 'order.completed',
      }),
    ).resolves.toEqual({ received: true, ignored: false });

    expect(execution.settleFromWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ upstreamOrderId: 'o_1', provider: 'SHOP2TOPUP', status: 'success' }),
    );
    expect(prisma.webhookEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ provider: 'SHOP2TOPUP', externalId: 'o_1:completed' }),
      }),
    );
  });

  it('rejects a signature computed over a different body', async () => {
    const { service, execution } = setup();
    const body = JSON.stringify({ event: 'order.completed', data: { order_id: 'o_1', status: 'completed' } });

    await expect(
      service.handleTopup('shop2topup', Buffer.from(body), { 'x-shop2topup-signature': sign('other') }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(execution.settleFromWebhook).not.toHaveBeenCalled();
  });

  it('passes the terminal refunded status to the settlement', async () => {
    const { service, execution } = setup();
    const body = JSON.stringify({ event: 'order.refunded', data: { order_id: 'o_2', status: 'refunded' } });

    await service.handleTopup('shop2topup', Buffer.from(body), { 'x-shop2topup-signature': sign(body) });

    expect(execution.settleFromWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ upstreamOrderId: 'o_2', status: 'refunded', failureCode: 'REFUNDED' }),
    );
  });

  it('ignores the signed webhook.test delivery', async () => {
    const { service, prisma } = setup();
    const body = JSON.stringify({ event: 'webhook.test', data: {} });

    await expect(
      service.handleTopup('shop2topup', Buffer.from(body), { 'x-shop2topup-signature': sign(body) }),
    ).resolves.toEqual({ received: true, ignored: true });
    expect(prisma.webhookEvent.create).not.toHaveBeenCalled();
  });
});
