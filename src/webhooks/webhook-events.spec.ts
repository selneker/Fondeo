import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.module';
import { claimWebhookEvent } from './webhook-events';

const input = {
  provider: 'POLAR',
  externalId: 'evt_1',
  eventType: 'subscription.updated',
  payload: { id: 'evt_1' } as Prisma.InputJsonValue,
};

function duplicateError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: '6.19.3',
  });
}

describe('claimWebhookEvent', () => {
  it('claims a brand new event', async () => {
    const prisma = {
      webhookEvent: { create: jest.fn().mockResolvedValue({ id: 'wh_1' }) },
    } as unknown as PrismaService;

    await expect(claimWebhookEvent(prisma, input)).resolves.toEqual({ id: 'wh_1' });
  });

  it('skips a duplicate that was already processed', async () => {
    const prisma = {
      webhookEvent: {
        create: jest.fn().mockRejectedValue(duplicateError()),
        findUnique: jest.fn().mockResolvedValue({ id: 'wh_1', status: 'PROCESSED' }),
      },
    } as unknown as PrismaService;

    await expect(claimWebhookEvent(prisma, input)).resolves.toBeNull();
  });

  it('re-claims a FAILED event so provider retries are replayed', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      webhookEvent: {
        create: jest.fn().mockRejectedValue(duplicateError()),
        findUnique: jest.fn().mockResolvedValue({ id: 'wh_1', status: 'FAILED' }),
        updateMany,
      },
    } as unknown as PrismaService;

    await expect(claimWebhookEvent(prisma, input)).resolves.toEqual({ id: 'wh_1' });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'wh_1', status: 'FAILED' },
      data: expect.objectContaining({ status: 'RECEIVED', error: null }),
    });
  });

  it('returns null when another retry already re-claimed the failed event', async () => {
    const prisma = {
      webhookEvent: {
        create: jest.fn().mockRejectedValue(duplicateError()),
        findUnique: jest.fn().mockResolvedValue({ id: 'wh_1', status: 'FAILED' }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    } as unknown as PrismaService;

    await expect(claimWebhookEvent(prisma, input)).resolves.toBeNull();
  });

  it('replays a claim left in RECEIVED by a crashed worker', async () => {
    const prisma = {
      webhookEvent: {
        create: jest.fn().mockRejectedValue(duplicateError()),
        findUnique: jest.fn().mockResolvedValue({
          id: 'wh_1',
          status: 'RECEIVED',
          receivedAt: new Date(Date.now() - 10 * 60_000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    } as unknown as PrismaService;

    await expect(claimWebhookEvent(prisma, input)).resolves.toEqual({ id: 'wh_1' });
  });

  it('does not steal a fresh claim that is still in flight', async () => {
    const prisma = {
      webhookEvent: {
        create: jest.fn().mockRejectedValue(duplicateError()),
        findUnique: jest.fn().mockResolvedValue({
          id: 'wh_1',
          status: 'RECEIVED',
          receivedAt: new Date(),
        }),
        updateMany: jest.fn(),
      },
    } as unknown as PrismaService;

    await expect(claimWebhookEvent(prisma, input)).resolves.toBeNull();
    expect(prisma.webhookEvent.updateMany).not.toHaveBeenCalled();
  });
});
