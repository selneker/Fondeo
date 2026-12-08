import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

describe('Admin wallet deposits and adjustments (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;
  const superSession = () => session(fixture.tokens.super);
  const depositUrl = (orgId: string) => `/v1/admin/organizations/${orgId}/wallet/deposits`;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(prismaOf(app));
    fixture = await seedTenants(prismaOf(app));
  });

  afterAll(async () => {
    await app.close();
  });

  it('records an offline deposit, credits the wallet, and keeps the original amount, currency and rate', async () => {
    const created = await request(app.getHttpServer())
      .post(depositUrl(fixture.orgA))
      .set(superSession())
      .send({ reference: 'TXID-0001', amount: '45000', currency: 'mga', rate: '4500', note: 'MVola' })
      .expect(201);

    expect(created.body.deposit).toMatchObject({
      reference: 'TXID-0001',
      originalAmount: '45000.000000',
      originalCurrency: 'MGA',
      rate: '4500.000000',
      amountUsd: '10.000000',
    });
    expect(created.body.entry).toMatchObject({ type: 'DEPOSIT', amount: '10.000000', balanceAfter: '10.000000' });

    const wallet = await request(app.getHttpServer())
      .get(`/v1/admin/organizations/${fixture.orgA}/wallet`)
      .set(superSession())
      .expect(200);
    expect(wallet.body).toMatchObject({ organizationId: fixture.orgA, currency: 'USD', balance: '10.000000' });
  });

  it('refuses a deposit whose reference was already recorded', async () => {
    const body = { reference: 'TXID-DUP', amount: '4500', currency: 'MGA', rate: '4500' };
    await request(app.getHttpServer()).post(depositUrl(fixture.orgA)).set(superSession()).send(body).expect(201);

    const duplicate = await request(app.getHttpServer())
      .post(depositUrl(fixture.orgA))
      .set(superSession())
      .send(body)
      .expect(409);
    expect(duplicate.body.code).toBe('CONFLICT');

    const wallet = await request(app.getHttpServer())
      .get(`/v1/admin/organizations/${fixture.orgA}/wallet`)
      .set(superSession())
      .expect(200);
    expect(wallet.body.balance).toBe('1.000000');
  });

  it('refuses a deposit that converts to zero USD with a clear error', async () => {
    const response = await request(app.getHttpServer())
      .post(depositUrl(fixture.orgA))
      .set(superSession())
      .send({ reference: 'TXID-ZERO', amount: '0.000001', currency: 'USD', rate: '2' })
      .expect(422);

    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.body.detail).toMatch(/converts to 0 USD/);
  });

  it('lets two organizations record the same deposit reference', async () => {
    const body = { reference: 'SHARED-TXID', amount: '4500', currency: 'MGA', rate: '4500' };
    await request(app.getHttpServer()).post(depositUrl(fixture.orgA)).set(superSession()).send(body).expect(201);
    await request(app.getHttpServer()).post(depositUrl(fixture.orgB)).set(superSession()).send(body).expect(201);
  });

  it('adjusts a balance by hand and refuses a debit that would go negative', async () => {
    await request(app.getHttpServer())
      .post(`/v1/admin/organizations/${fixture.orgA}/wallet/adjustments`)
      .set(superSession())
      .send({ amount: '5', note: 'goodwill credit' })
      .expect(201);

    const tooMuch = await request(app.getHttpServer())
      .post(`/v1/admin/organizations/${fixture.orgA}/wallet/adjustments`)
      .set(superSession())
      .send({ amount: '-20', note: 'clawback' })
      .expect(409);
    expect(tooMuch.body.code).toBe('INSUFFICIENT_FUNDS');

    const wallet = await request(app.getHttpServer())
      .get(`/v1/admin/organizations/${fixture.orgA}/wallet`)
      .set(superSession())
      .expect(200);
    expect(wallet.body.balance).toBe('5.000000');
  });

  it('sums internal balances and reports the upstream reseller balance', async () => {
    await request(app.getHttpServer())
      .post(depositUrl(fixture.orgA))
      .set(superSession())
      .send({ reference: 'TXID-A', amount: '9000', currency: 'MGA', rate: '4500' })
      .expect(201);
    await request(app.getHttpServer())
      .post(depositUrl(fixture.orgB))
      .set(superSession())
      .send({ reference: 'TXID-B', amount: '4500', currency: 'MGA', rate: '4500' })
      .expect(201);

    const totals = await request(app.getHttpServer()).get('/v1/admin/wallet/totals').set(superSession()).expect(200);
    expect(totals.body.internal).toEqual([{ currency: 'USD', total: '3.000000' }]);
    // FakeShop2Topup exposes a deterministic account balance.
    expect(totals.body.upstream).toEqual({ provider: 'SHOP2TOPUP', balance: '1000.000000', currency: 'USD' });
  });

  it('is closed to everyone except a super admin and refuses an unknown organization', async () => {
    const body = { reference: 'TXID-X', amount: '4500', currency: 'MGA', rate: '4500' };
    await request(app.getHttpServer()).post(depositUrl(fixture.orgA)).send(body).expect(401);
    await request(app.getHttpServer())
      .post(depositUrl(fixture.orgA))
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .send(body)
      .expect(403);
    await request(app.getHttpServer())
      .post(depositUrl(fixture.orgA))
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .send(body)
      .expect(403);

    await request(app.getHttpServer())
      .post(depositUrl('org_missing'))
      .set(superSession())
      .send(body)
      .expect(404);
  });
});
