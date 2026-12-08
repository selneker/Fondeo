import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

const MOBILE = {
  method: 'MOBILE_MONEY',
  operator: 'MVOLA',
  payerNumber: '0340000001',
  payerName: 'Rina',
  amount: '45000',
};

describe('Deposit requests (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;

  const reseller = (org = fixture?.orgA, token = fixture?.tokens.ownerA) => session(token, org);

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

  it('opens a 60-minute mobile money request and claims the payer number', async () => {
    const created = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send(MOBILE)
      .expect(201);

    expect(created.body).toMatchObject({
      orgId: fixture.orgA,
      method: 'MOBILE_MONEY',
      status: 'PENDING',
      operator: 'MVOLA',
      payerNumber: MOBILE.payerNumber,
      expectedAmount: '45000.000000',
      currency: 'MGA',
    });
    const minutes = (new Date(created.body.expiresAt).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(58);
    expect(minutes).toBeLessThan(61);

    const claim = await prismaOf(app).payerNumber.findFirstOrThrow({ where: { orgId: fixture.orgA } });
    expect(claim).toMatchObject({ operator: 'MVOLA', number: MOBILE.payerNumber });

    const list = await request(app.getHttpServer())
      .get('/v1/wallet/deposit-requests')
      .set(reseller())
      .expect(200);
    expect(list.body.data.map((row: { id: string }) => row.id)).toEqual([created.body.id]);
  });

  it('exposes the deposit destinations from configuration', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/wallet/deposit-instructions')
      .set(reseller())
      .expect(200);
    expect(res.body.usdt).toMatchObject({ network: 'BEP20' });
    expect(Array.isArray(res.body.mobileMoney)).toBe(true);
    await request(app.getHttpServer()).get('/v1/wallet/deposit-instructions').expect(401);
  });

  it('sends a second organization declaring the same payer number to manual review', async () => {
    await request(app.getHttpServer()).post('/v1/wallet/deposit-requests').set(reseller()).send(MOBILE).expect(201);

    const conflict = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller(fixture.orgB, fixture.tokens.ownerB))
      .send(MOBILE)
      .expect(201);
    expect(conflict.body).toMatchObject({
      orgId: fixture.orgB,
      status: 'REVIEW',
      reviewReason: 'PAYER_NUMBER_CONFLICT',
    });

    const claim = await prismaOf(app).payerNumber.findFirstOrThrow({ where: { number: MOBILE.payerNumber } });
    expect(claim.orgId).toBe(fixture.orgA);
  });

  it('opens a 24-hour USDT request with a unique expected amount', async () => {
    const first = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'USDT_BEP20', amount: '10' })
      .expect(201);
    const second = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'USDT_BEP20', amount: '10' })
      .expect(201);

    expect(first.body).toMatchObject({ method: 'USDT_BEP20', status: 'PENDING', currency: 'USD' });
    expect(Number(first.body.expectedAmount)).toBeGreaterThanOrEqual(10.000001);
    expect(Number(first.body.expectedAmount)).toBeLessThan(10.001);
    expect(first.body.expectedAmount).not.toBe(second.body.expectedAmount);
    const hours = (new Date(first.body.expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23);
    expect(hours).toBeLessThan(24.1);
  });

  it('expires a stale request lazily and refuses to approve it', async () => {
    const created = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send(MOBILE)
      .expect(201);
    await prismaOf(app).depositRequest.update({
      where: { id: created.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const read = await request(app.getHttpServer())
      .get(`/v1/wallet/deposit-requests/${created.body.id}`)
      .set(reseller())
      .expect(200);
    expect(read.body.status).toBe('EXPIRED');

    await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${created.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'TX-EXPIRED', amount: '4500', currency: 'MGA', rate: '4500' })
      .expect(409);
  });

  it('credits an approved mobile money deposit once and refuses a duplicate', async () => {
    const created = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send(MOBILE)
      .expect(201);

    const approved = await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${created.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'TX-MOBILE-1', amount: '45000', currency: 'MGA', rate: '4500' })
      .expect(200);

    expect(approved.body.request.status).toBe('CREDITED');
    expect(approved.body.deposit.deposit).toMatchObject({ reference: 'TX-MOBILE-1', amountUsd: '10.000000' });
    const wallet = await prismaOf(app).wallet.findUniqueOrThrow({ where: { orgId: fixture.orgA } });
    expect(wallet.balance.toFixed(6)).toBe('10.000000');

    await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${created.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'TX-MOBILE-1', amount: '45000', currency: 'MGA', rate: '4500' })
      .expect(409);
  });

  it('refuses a duplicate deposit reference on a second request', async () => {
    const one = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'USDT_BEP20', amount: '5' })
      .expect(201);
    const two = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'USDT_BEP20', amount: '5' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${one.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'USDT-DUP', amount: one.body.expectedAmount, currency: 'USD', rate: '1' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${two.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'USDT-DUP', amount: two.body.expectedAmount, currency: 'USD', rate: '1' })
      .expect(409);

    expect(await prismaOf(app).walletDeposit.count({ where: { orgId: fixture.orgA } })).toBe(1);
    const second = await prismaOf(app).depositRequest.findUniqueOrThrow({ where: { id: two.body.id } });
    expect(second.status).toBe('PENDING');
  });

  it('refuses to approve a payer number claimed by another organization', async () => {
    await request(app.getHttpServer()).post('/v1/wallet/deposit-requests').set(reseller()).send(MOBILE).expect(201);
    const conflict = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller(fixture.orgB, fixture.tokens.ownerB))
      .send(MOBILE)
      .expect(201);

    await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${conflict.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'TX-CONFLICT', amount: '4500', currency: 'MGA', rate: '4500' })
      .expect(409);
  });

  it('accepts an overpayment but refuses an underpayment at approval', async () => {
    const declared = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send(MOBILE)
      .expect(201);

    // Under the declared 45 000 Ar: refused, the request stays pending.
    await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${declared.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'TX-UNDER', amount: '40000', currency: 'MGA', rate: '4500' })
      .expect(422);
    const stillPending = await prismaOf(app).depositRequest.findUniqueOrThrow({ where: { id: declared.body.id } });
    expect(stillPending.status).toBe('PENDING');

    // Above the declared amount is accepted; the wallet is credited with the amount received.
    const approved = await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${declared.body.id}/approve`)
      .set(session(fixture.tokens.super))
      .send({ reference: 'TX-OVER', amount: '47000', currency: 'MGA', rate: '4500' })
      .expect(200);
    expect(approved.body.deposit.deposit).toMatchObject({ reference: 'TX-OVER', amountUsd: '10.444444' });
  });

  it('rejects a request and isolates organizations', async () => {
    const created = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send(MOBILE)
      .expect(201);

    const foreign = await request(app.getHttpServer())
      .get(`/v1/wallet/deposit-requests/${created.body.id}`)
      .set(reseller(fixture.orgB, fixture.tokens.ownerB))
      .expect(404);
    expect(foreign.body.code).toBe('NOT_FOUND');

    const rejected = await request(app.getHttpServer())
      .post(`/v1/admin/deposit-requests/${created.body.id}/reject`)
      .set(session(fixture.tokens.super))
      .send({ note: 'payment not received' })
      .expect(200);
    expect(rejected.body.status).toBe('REJECTED');

    const adminList = await request(app.getHttpServer())
      .get('/v1/admin/deposit-requests')
      .set(session(fixture.tokens.super))
      .expect(200);
    expect(adminList.body.data.map((row: { id: string }) => row.id)).toContain(created.body.id);

    await request(app.getHttpServer()).get('/v1/admin/deposit-requests').expect(401);
    await request(app.getHttpServer())
      .get('/v1/admin/deposit-requests')
      .set(reseller())
      .expect(403);
  });

  it('releases a payer number so another organization can claim it', async () => {
    await request(app.getHttpServer()).post('/v1/wallet/deposit-requests').set(reseller()).send(MOBILE).expect(201);
    const claims = await request(app.getHttpServer())
      .get('/v1/admin/payer-numbers')
      .set(session(fixture.tokens.super))
      .expect(200);
    const claimId = claims.body.data[0].id;

    await request(app.getHttpServer())
      .delete(`/v1/admin/payer-numbers/${claimId}`)
      .set(session(fixture.tokens.super))
      .expect(204);

    const claimed = await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller(fixture.orgB, fixture.tokens.ownerB))
      .send(MOBILE)
      .expect(201);
    expect(claimed.body.status).toBe('PENDING');
  });

  it('validates the method-specific fields', async () => {
    await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'MOBILE_MONEY', operator: 'MVOLA' })
      .expect(422);
    await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'MOBILE_MONEY', operator: 'MVOLA', payerNumber: MOBILE.payerNumber })
      .expect(422);
    await request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(reseller())
      .send({ method: 'USDT_BEP20' })
      .expect(422);
  });
});