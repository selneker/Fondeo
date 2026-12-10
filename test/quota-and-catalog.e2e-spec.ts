import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, clearEntitlements, drainQueue, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { fundWallet, seedTenants, TenantFixture } from './helpers/fixtures';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

describe('Quota and catalog isolation (e2e)', () => {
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

  it('(b) refuses a game that the organization has not activated, without creating an order', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .send({ gameCode: 'FREE_FIRE', productExternalId: 'ff-100', playerId: 'catalogPlayer1' })
      .expect(403);
    expect(response.body.code).toBe('FEATURE_NOT_AVAILABLE');

    const orders = await prismaOf(app).order.count({ where: { orgId: fixture.orgA, gameCode: 'FREE_FIRE' } });
    expect(orders).toBe(0);

    const quota = await prismaOf(app).quotaUsage.findMany({ where: { orgId: fixture.orgA, metric: 'TOPUP' } });
    expect(quota).toHaveLength(0);
  });

  it('(c) a top-up only moves the quota counter of its own organization', async () => {
    await request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .send({ gameCode: 'MLBB', productExternalId: 'mlbb-100', playerId: 'quotaPlayerA' })
      .expect(201);

    const quotaA = await prismaOf(app).quotaUsage.findMany({ where: { orgId: fixture.orgA, metric: 'TOPUP' } });
    const quotaB = await prismaOf(app).quotaUsage.findMany({ where: { orgId: fixture.orgB, metric: 'TOPUP' } });
    expect(quotaA.map((row) => row.used)).toEqual([1]);
    expect(quotaB).toHaveLength(0);

    await request(app.getHttpServer())
      .post('/v1/orders')
      .set(session(fixture.tokens.ownerB, fixture.orgB))
      .send({ gameCode: 'MLBB', productExternalId: 'mlbb-100', playerId: 'quotaPlayerB' })
      .expect(201);

    const quotaAAfter = await prismaOf(app).quotaUsage.findMany({ where: { orgId: fixture.orgA, metric: 'TOPUP' } });
    const quotaBAfter = await prismaOf(app).quotaUsage.findMany({ where: { orgId: fixture.orgB, metric: 'TOPUP' } });
    expect(quotaAAfter.map((row) => row.used)).toEqual([1]);
    expect(quotaBAfter.map((row) => row.used)).toEqual([1]);
  });

  it('(d) advertises the effective order quantity cap, never more than ORDER_MAX_QUANTITY', async () => {
    // Fixtures seed maxQuantity = 10; the default ORDER_MAX_QUANTITY is 1 in tests.
    const response = await request(app.getHttpServer())
      .get('/v1/catalog/products')
      .query({ gameCode: 'MLBB' })
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);

    const row = response.body.data.find((p: { externalId: string }) => p.externalId === 'mlbb-100');
    expect(row).toBeDefined();
    expect(row.maxQuantity).toBe(1);
  });
});
