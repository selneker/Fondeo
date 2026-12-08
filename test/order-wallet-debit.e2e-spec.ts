import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, clearEntitlements, drainQueue, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { fundWallet, seedTenants, TenantFixture } from './helpers/fixtures';
import { OrderExecutionService } from '../src/orders/order-execution.service';
import { WalletService } from '../src/wallet/wallet.service';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

const ORDER = { gameCode: 'MLBB', productExternalId: 'mlbb-100', playerId: 'walletPlayer1' };

describe('Order wallet debit and refunds (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;

  const createOrder = (body: Record<string, unknown> = ORDER, key = `key-${Math.random()}`) =>
    request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .set('idempotency-key', key)
      .send(body);

  const balanceOf = async (orgId: string) => {
    const wallet = await prismaOf(app).wallet.findUniqueOrThrow({ where: { orgId } });
    return wallet.balance.toFixed(6);
  };

  const ledgerSum = async (orgId: string) => {
    const rows = await prismaOf(app).walletEntry.findMany({ where: { orgId }, select: { amount: true } });
    return rows.reduce((sum, row) => sum + Number(row.amount), 0);
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(prismaOf(app));
    fixture = await seedTenants(prismaOf(app));
    await fundWallet(prismaOf(app), fixture.orgA);
    await fundWallet(prismaOf(app), fixture.orgB);
    clearEntitlements(app, [fixture.orgA, fixture.orgB]);
  });

  afterEach(async () => {
    await drainQueue(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses an order with insufficient funds before creating anything', async () => {
    await prismaOf(app).wallet.update({ where: { orgId: fixture.orgA }, data: { balance: 0 } });

    const response = await createOrder().expect(409);
    expect(response.body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await prismaOf(app).order.count({ where: { orgId: fixture.orgA, playerId: ORDER.playerId } })).toBe(0);
    expect(await prismaOf(app).quotaUsage.count({ where: { orgId: fixture.orgA, metric: 'TOPUP' } })).toBe(0);
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'ORDER_DEBIT' } }),
    ).toBe(0);
  });

  it('replays the same idempotency key without a second debit', async () => {
    const first = await createOrder(ORDER, 'idem-key-0001').expect(201);
    const second = await createOrder(ORDER, 'idem-key-0001').expect(201);

    expect(second.body.replayed).toBe(true);
    expect(second.body.order.id).toBe(first.body.order.id);
    expect(await prismaOf(app).order.count({ where: { orgId: fixture.orgA, playerId: ORDER.playerId } })).toBe(1);
    expect(
      await prismaOf(app).walletEntry.count({
        where: { orgId: fixture.orgA, type: 'ORDER_DEBIT', refId: first.body.order.id },
      }),
    ).toBe(1);
    expect(await balanceOf(fixture.orgA)).toBe('990.000000');
  });

  it('lets exactly k concurrent orders through when the balance funds k', async () => {
    // Start from a clean balance of 3 orders (unit price 10) and a coherent ledger.
    await prismaOf(app).wallet.deleteMany({ where: { orgId: fixture.orgA } });
    await fundWallet(prismaOf(app), fixture.orgA, '30');

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        createOrder({ ...ORDER, playerId: `concPlayer${index}` }, `conc-key-${index}`),
      ),
    );

    const created = results.filter((result) => result.status === 201);
    const refused = results.filter((result) => result.status === 409);
    expect(created).toHaveLength(3);
    expect(refused).toHaveLength(7);
    for (const result of refused) expect(result.body.code).toBe('INSUFFICIENT_FUNDS');

    expect(await balanceOf(fixture.orgA)).toBe('0.000000');
    expect(await prismaOf(app).order.count({ where: { orgId: fixture.orgA, playerId: { startsWith: 'concPlayer' } } })).toBe(3);
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'ORDER_DEBIT' } }),
    ).toBe(3);
    const quota = await prismaOf(app).quotaUsage.findFirstOrThrow({
      where: { orgId: fixture.orgA, metric: 'TOPUP' },
    });
    expect(quota.used).toBe(3);
    // Invariant: the signed ledger sums back to the stored balance.
    expect(await ledgerSum(fixture.orgA)).toBe(0);
  });

  it('refuses a product priced in another currency than the wallet', async () => {
    await prismaOf(app).product.create({
      data: {
        upstream: 'SHOP2TOPUP',
        externalId: 'mlbb-eur',
        gameCode: 'MLBB',
        name: 'MLBB EUR product',
        currency: 'EUR',
        price: 10,
        minQuantity: 1,
        maxQuantity: 10,
      },
    });

    const response = await createOrder({ ...ORDER, productExternalId: 'mlbb-eur' }).expect(422);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(await prismaOf(app).order.count({ where: { orgId: fixture.orgA, productExternalId: 'mlbb-eur' } })).toBe(0);
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'ORDER_DEBIT' } }),
    ).toBe(0);
  });

  it('refunds once when the upstream refuses a price increase (nothing was spent upstream)', async () => {
    const created = await createOrder({ ...ORDER, playerId: 'pricePlayer1' }).expect(201);
    await drainQueue(app);

    const order = await prismaOf(app).order.findUniqueOrThrow({ where: { id: created.body.order.id } });
    expect(order.status).toBe('FAILED');
    expect(order.failureCode).toBe('PRICE_INCREASED');
    expect(
      await prismaOf(app).walletEntry.count({
        where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: order.id },
      }),
    ).toBe(1);
    expect(await balanceOf(fixture.orgA)).toBe('1000.000000');
    const quota = await prismaOf(app).quotaUsage.findFirstOrThrow({
      where: { orgId: fixture.orgA, metric: 'TOPUP' },
    });
    expect(quota.used).toBe(0);
  });

  it('refunds a terminal refunded order once and refuses to retry it', async () => {
    const created = await createOrder({ ...ORDER, playerId: 'refundPlayer1' }).expect(201);
    await drainQueue(app);

    const order = await prismaOf(app).order.findUniqueOrThrow({ where: { id: created.body.order.id } });
    expect(order.status).toBe('FAILED');
    expect(order.failureCode).toBe('REFUNDED');
    expect(
      await prismaOf(app).walletEntry.count({
        where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: order.id },
      }),
    ).toBe(1);
    expect(await balanceOf(fixture.orgA)).toBe('1000.000000');

    const retry = await request(app.getHttpServer())
      .post(`/v1/orders/${order.id}/retry`)
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(409);
    expect(retry.body.code).toBe('ORDER_NOT_RETRYABLE');
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'ORDER_DEBIT', refId: order.id } }),
    ).toBe(1);
  });

  it('flags a partial delivery, never refunds it automatically, and lets an admin resolve it', async () => {
    const created = await createOrder({ ...ORDER, playerId: 'partialPlayer1' }).expect(201);
    await drainQueue(app);

    const flagged = await prismaOf(app).order.findUniqueOrThrow({ where: { id: created.body.order.id } });
    expect(flagged.status).toBe('PROCESSING');
    expect(flagged.failureCode).toBe('RECONCILE_REQUIRED');
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'REFUND_CREDIT' } }),
    ).toBe(0);

    const queue = await request(app.getHttpServer())
      .get('/v1/admin/orders/reconcile')
      .set(session(fixture.tokens.super))
      .expect(200);
    expect(queue.body.data.map((row: { id: string }) => row.id)).toContain(flagged.id);

    const resolved = await request(app.getHttpServer())
      .post(`/v1/admin/orders/${flagged.id}/resolve`)
      .set(session(fixture.tokens.super))
      .send({ resolution: 'FAILED', reason: 'partial delivery, manual refund' })
      .expect(200);
    expect(resolved.body.status).toBe('FAILED');
    expect(
      await prismaOf(app).walletEntry.count({
        where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: flagged.id },
      }),
    ).toBe(1);
    expect(await balanceOf(fixture.orgA)).toBe('1000.000000');

    await request(app.getHttpServer())
      .post(`/v1/admin/orders/${flagged.id}/resolve`)
      .set(session(fixture.tokens.super))
      .send({ resolution: 'FAILED', reason: 'second attempt' })
      .expect(409);
  });

  it('marks a flagged order succeeded without moving money', async () => {
    const created = await createOrder({ ...ORDER, playerId: 'partialPlayer2' }).expect(201);
    await drainQueue(app);

    const flagged = await prismaOf(app).order.findUniqueOrThrow({ where: { id: created.body.order.id } });
    const resolved = await request(app.getHttpServer())
      .post(`/v1/admin/orders/${flagged.id}/resolve`)
      .set(session(fixture.tokens.super))
      .send({ resolution: 'SUCCESS', reason: 'delivered, confirmed upstream' })
      .expect(200);

    expect(resolved.body.status).toBe('SUCCESS');
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'REFUND_CREDIT' } }),
    ).toBe(0);
    expect(await balanceOf(fixture.orgA)).toBe('990.000000');
  });

  it('never credits a flagged order even when a late refunded callback arrives', async () => {
    const created = await createOrder({ ...ORDER, playerId: 'partialPlayer3' }).expect(201);
    await drainQueue(app);

    const flagged = await prismaOf(app).order.findUniqueOrThrow({ where: { id: created.body.order.id } });
    const execution = app.get(OrderExecutionService);
    await execution.settleFromWebhook({
      upstreamOrderId: flagged.upstreamOrderId!,
      provider: 'SHOP2TOPUP',
      status: 'refunded',
      failureCode: 'REFUNDED',
    });

    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'REFUND_CREDIT' } }),
    ).toBe(0);
    const after = await prismaOf(app).order.findUniqueOrThrow({ where: { id: flagged.id } });
    expect(after.failureCode).toBe('RECONCILE_REQUIRED');
    expect(after.status).toBe('PROCESSING');
  });

  const seedProcessingOrder = (upstreamOrderId: string) =>
    prismaOf(app).order.create({
      data: {
        orgId: fixture.orgA,
        idempotencyKey: `seed-${upstreamOrderId}-${Date.now()}`,
        upstream: 'SHOP2TOPUP',
        upstreamOrderId,
        gameCode: 'MLBB',
        productExternalId: 'mlbb-100',
        playerId: 'racePlayer',
        quantity: 1,
        costPrice: 10,
        salePrice: 10,
        unitPrice: 10,
        totalPrice: 10,
        currency: 'USD',
        status: 'PROCESSING',
        quotaDay: new Date('2026-12-08T00:00:00.000Z'),
      },
    });

  it('credits once when two refunds settle the same order concurrently', async () => {
    const order = await seedProcessingOrder('up_conc_refund');

    await Promise.all([
      app.get(OrderExecutionService).settleFromWebhook({
        upstreamOrderId: 'up_conc_refund',
        provider: 'SHOP2TOPUP',
        status: 'refunded',
        failureCode: 'REFUNDED',
      }),
      app.get(OrderExecutionService).settleFromWebhook({
        upstreamOrderId: 'up_conc_refund',
        provider: 'SHOP2TOPUP',
        status: 'refunded',
        failureCode: 'REFUNDED',
      }),
    ]);

    expect(
      await prismaOf(app).walletEntry.count({
        where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: order.id },
      }),
    ).toBe(1);
    expect(await balanceOf(fixture.orgA)).toBe('1010.000000');
  });

  it('credits once when a webhook, two polls and the reconciler race on one order', async () => {
    const order = await seedProcessingOrder('up_race_refund');
    const execution = app.get(OrderExecutionService);

    await Promise.all([
      execution.settleFromWebhook({
        upstreamOrderId: 'up_race_refund',
        provider: 'SHOP2TOPUP',
        status: 'refunded',
        failureCode: 'REFUNDED',
      }),
      execution.poll(order.id),
      execution.poll(order.id),
      execution.reconcileStuckOrders(),
    ]);

    expect(
      await prismaOf(app).walletEntry.count({
        where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: order.id },
      }),
    ).toBe(1);
    expect(await balanceOf(fixture.orgA)).toBe('1010.000000');
  });

  it('keeps refunds and balances isolated between organizations', async () => {
    await createOrder({ ...ORDER, playerId: 'refundPlayerIso' }).expect(201);
    await drainQueue(app);

    expect(await balanceOf(fixture.orgA)).toBe('1000.000000');
    expect(await balanceOf(fixture.orgB)).toBe('1000.000000');
    expect(
      await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgB, type: 'REFUND_CREDIT' } }),
    ).toBe(0);
  });

  it('refunds two definitive failures that never reached the upstream', async () => {
    const first = await createOrder({ ...ORDER, playerId: 'priceFirst' }, 'price-key-1').expect(201);
    const second = await createOrder({ ...ORDER, playerId: 'priceSecond' }, 'price-key-2').expect(201);
    await drainQueue(app);

    for (const created of [first, second]) {
      const order = await prismaOf(app).order.findUniqueOrThrow({ where: { id: created.body.order.id } });
      expect(order.status).toBe('FAILED');
      // No upstream id: the column must stay NULL, never an empty string.
      expect(order.upstreamOrderId).toBeNull();
      expect(
        await prismaOf(app).walletEntry.count({
          where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: order.id },
        }),
      ).toBe(1);
    }
    expect(await balanceOf(fixture.orgA)).toBe('1000.000000');
  });

  it('resolves two flagged orders that never got an upstream id', async () => {
    const wallet = app.get(WalletService);
    const seedFlaggedCandidate = async (key: string) => {
      const order = await prismaOf(app).order.create({
        data: {
          orgId: fixture.orgA,
          idempotencyKey: key,
          upstream: 'SHOP2TOPUP',
          gameCode: 'MLBB',
          productExternalId: 'mlbb-100',
          playerId: 'flaggedPlayer',
          quantity: 1,
          costPrice: 10,
          salePrice: 10,
          unitPrice: 10,
          totalPrice: 10,
          currency: 'USD',
          status: 'PROCESSING',
          updatedAt: new Date(Date.now() - 11 * 60_000),
        },
      });
      await wallet.debit(fixture.orgA, { type: 'ORDER_DEBIT', amount: '10', refType: 'order', refId: order.id });
      return order;
    };

    const one = await seedFlaggedCandidate('flagged-key-1');
    const two = await seedFlaggedCandidate('flagged-key-2');
    await app.get(OrderExecutionService).reconcileStuckOrders();

    for (const order of [one, two]) {
      const resolved = await request(app.getHttpServer())
        .post(`/v1/admin/orders/${order.id}/resolve`)
        .set(session(fixture.tokens.super))
        .send({ resolution: 'FAILED', reason: 'provider never confirmed the order' })
        .expect(200);
      expect(resolved.body.status).toBe('FAILED');
    }

    for (const order of [one, two]) {
      expect(
        await prismaOf(app).walletEntry.count({
          where: { orgId: fixture.orgA, type: 'REFUND_CREDIT', refId: order.id },
        }),
      ).toBe(1);
    }
    expect(await balanceOf(fixture.orgA)).toBe('1000.000000');
  });
});