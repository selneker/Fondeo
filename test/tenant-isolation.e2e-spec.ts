import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, clearEntitlements, drainQueue, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { fundWallet, seedTenants, TenantFixture } from './helpers/fixtures';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

describe('Tenant isolation (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;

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

  it('point 1: an organization only reads its own orders, checks, keys, plan and stats', async () => {
    const orders = await request(app.getHttpServer())
      .get('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);
    expect(orders.body.data.map((order: { id: string }) => order.id).sort()).toEqual([fixture.orderA, fixture.orderA2]);
    expect(orders.body.data.every((order: { orgId: string }) => order.orgId === fixture.orgA)).toBe(true);

    const foreignOrder = await request(app.getHttpServer())
      .get(`/v1/orders/${fixture.orderB}`)
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(404);
    expect(foreignOrder.body.code).toBe('NOT_FOUND');

    const checks = await request(app.getHttpServer())
      .get('/v1/player-checks')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);
    expect(checks.body.meta.total).toBe(1);
    expect(checks.body.data[0].id).toBe(fixture.checkA);

    const keys = await request(app.getHttpServer())
      .get('/v1/api-keys')
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(200);
    expect(keys.body).toHaveLength(2);
    expect(keys.body.map((key: { id: string }) => key.id)).not.toContain(fixture.keys.writeBId);

    const foreignUsage = await request(app.getHttpServer())
      .get(`/v1/api-keys/${fixture.keys.writeBId}/usage`)
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(404);
    expect(foreignUsage.body.code).toBe('NOT_FOUND');

    const planA = await request(app.getHttpServer())
      .get('/v1/subscriptions/current')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);
    expect(planA.body.plan.code).toBe('STARTER');

    const planB = await request(app.getHttpServer())
      .get('/v1/subscriptions/current')
      .set(session(fixture.tokens.ownerB, fixture.orgB))
      .expect(200);
    expect(planB.body.plan.code).toBe('PRO');

    const statsA = await request(app.getHttpServer())
      .get('/v1/dashboard/stats')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);
    expect(statsA.body.orders.total).toBe(2);

    const statsB = await request(app.getHttpServer())
      .get('/v1/dashboard/stats')
      .set(session(fixture.tokens.ownerB, fixture.orgB))
      .expect(200);
    expect(statsB.body.orders.total).toBe(1);
  });

  it('point 2: a foreign organization header is refused for sessions and ignored by API keys', async () => {
    const refused = await request(app.getHttpServer())
      .get('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgB))
      .expect(403);
    expect(refused.body.code).toBe('FORBIDDEN');

    const created = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('x-api-key', fixture.keys.writeA)
      .set('x-organization-id', fixture.orgB)
      .set('idempotency-key', 'header-key-0001')
      .send({ gameCode: 'MLBB', productExternalId: 'mlbb-100', playerId: 'headerPlayer1' })
      .expect(201);
    expect(created.body.order.orgId).toBe(fixture.orgA);

    await request(app.getHttpServer())
      .get(`/v1/orders/${fixture.orderB}`)
      .set('x-api-key', fixture.keys.writeA)
      .set('x-organization-id', fixture.orgB)
      .expect(404);
  });

  it('point 3: cross-organization actions have no effect', async () => {
    const retry = await request(app.getHttpServer())
      .post(`/v1/orders/${fixture.orderB}/retry`)
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(404);
    expect(retry.body.code).toBe('NOT_FOUND');

    const orderB = await prismaOf(app).order.findUniqueOrThrow({ where: { id: fixture.orderB } });
    expect(orderB.status).toBe('PENDING');

    const revoke = await request(app.getHttpServer())
      .delete(`/v1/api-keys/${fixture.keys.writeBId}`)
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(404);
    expect(revoke.body.code).toBe('NOT_FOUND');

    const keyB = await prismaOf(app).apiKey.findUniqueOrThrow({ where: { id: fixture.keys.writeBId } });
    expect(keyB.revokedAt).toBeNull();

    await request(app.getHttpServer())
      .post('/v1/subscriptions/cancel')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);

    const subA = await prismaOf(app).subscription.findUniqueOrThrow({ where: { orgId: fixture.orgA } });
    const subB = await prismaOf(app).subscription.findUniqueOrThrow({ where: { orgId: fixture.orgB } });
    expect(subA.status).toBe('CANCELED');
    expect(subB.status).toBe('ACTIVE');
  });

  it('point 8: the same idempotency key in two organizations creates two distinct orders', async () => {
    const body = { gameCode: 'MLBB', productExternalId: 'mlbb-100', playerId: 'idemPlayer1' };

    const first = await request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .set('idempotency-key', 'shared-key-0001')
      .send(body)
      .expect(201);
    expect(first.body.order.orgId).toBe(fixture.orgA);

    const second = await request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerB, fixture.orgB))
      .set('idempotency-key', 'shared-key-0001')
      .send(body)
      .expect(201);
    expect(second.body.order.orgId).toBe(fixture.orgB);
    expect(second.body.order.id).not.toBe(first.body.order.id);

    await request(app.getHttpServer())
      .get(`/v1/orders/${second.body.order.id}`)
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(404);

    const replay = await request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .set('idempotency-key', 'shared-key-0001')
      .send(body)
      .expect(201);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.order.id).toBe(first.body.order.id);
  });
});
