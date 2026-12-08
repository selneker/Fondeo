import type { PrismaService } from '../prisma/prisma.module';
import type { AuthContext } from '../auth/auth-context';
import { OrdersService } from './orders.service';

const auth = { kind: 'session', userId: 'user_1', orgId: 'org_1' } as unknown as AuthContext;

function setup(existing: unknown) {
  const prisma = {
    order: { findUnique: jest.fn().mockResolvedValue(existing) },
  } as unknown as PrismaService;
  const stub = {} as never;
  // prisma, entitlements, games, catalog, playerVerification, quotas, wallet,
  // registry, audit, queue, config
  return new OrdersService(prisma, stub, stub, stub, stub, stub, stub, stub, stub, stub, stub);
}

const existingOrder = {
  id: 'order_1',
  gameCode: 'FREE_FIRE',
  productExternalId: 'ff-100',
  playerId: 'player_1',
  quantity: 1,
};

describe('OrdersService.create idempotency', () => {
  it('replays the same request for the same idempotency key', async () => {
    const service = setup(existingOrder);

    await expect(
      service.create('org_1', auth, {
        gameCode: 'FREE_FIRE',
        productExternalId: 'ff-100',
        playerId: 'player_1',
        quantity: 1,
        idempotencyKey: 'key_1',
      }),
    ).resolves.toMatchObject({ replayed: true, order: { id: 'order_1' } });
  });

  it('rejects a reused key with a different body instead of replaying the old order', async () => {
    const service = setup(existingOrder);

    await expect(
      service.create('org_1', auth, {
        gameCode: 'FREE_FIRE',
        productExternalId: 'ff-310',
        playerId: 'player_1',
        quantity: 1,
        idempotencyKey: 'key_1',
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('rejects a reused key with a different delivery zone', async () => {
    const service = setup({ ...existingOrder, metadata: { server: '1001' } });

    await expect(
      service.create('org_1', auth, {
        gameCode: 'FREE_FIRE',
        productExternalId: 'ff-100',
        playerId: 'player_1',
        quantity: 1,
        server: '2002',
        idempotencyKey: 'key_1',
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('replays the same request with the same delivery zone', async () => {
    const service = setup({ ...existingOrder, metadata: { server: '1001' } });

    await expect(
      service.create('org_1', auth, {
        gameCode: 'FREE_FIRE',
        productExternalId: 'ff-100',
        playerId: 'player_1',
        quantity: 1,
        server: '1001',
        idempotencyKey: 'key_1',
      }),
    ).resolves.toMatchObject({ replayed: true });
  });
});