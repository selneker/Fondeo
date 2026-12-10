import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';
import { SmsDepositService } from '../src/deposits/sms-deposit.service';

const GATEWAY_SECRET = 'test-sms-gateway-secret';
const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

// Fictional numbers and references; the layouts mirror the real operator SMS.
const MOBILE = {
  method: 'MOBILE_MONEY',
  operator: 'MVOLA',
  payerNumber: '0340000001',
  payerName: 'Rina',
  amount: '1000',
};
const MVOLA_SMS = '65 900 Ar recu de Rina 0340000001 le 06/12/26 a 18:46. Raison: H. Solde: 68 299 Ar. Ref 1217721001';
const ORANGE_SMS =
  'Vous avez recu un transfert de 42000Ar venant du 0340000001 Nouveau Solde: 44402Ar. Trans Id: PP261207.0744.1234. Orange Money vous remercie.';

describe('SMS deposit ingest (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;

  const post = (body: Record<string, unknown>, secret = GATEWAY_SECRET) =>
    request(app.getHttpServer()).post('/v1/webhooks/sms/deposit').set('X-SMS-Gateway-Secret', secret).send(body);

  const openRequest = (payload: Record<string, unknown> = MOBILE, org?: string, token?: string) =>
    request(app.getHttpServer())
      .post('/v1/wallet/deposit-requests')
      .set(session(token ?? fixture.tokens.ownerA, org ?? fixture.orgA))
      .send(payload)
      .expect(201);

  const expectNoCredit = async () => {
    const wallet = await prismaOf(app).wallet.findUnique({ where: { orgId: fixture.orgA } });
    expect(wallet?.balance.toFixed(6) ?? '0.000000').toBe('0.000000');
    expect(await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA } })).toBe(0);
  };

  beforeAll(async () => {
    process.env.SMS_GATEWAY_SECRET = GATEWAY_SECRET;
    process.env.SMS_GATEWAY_IP_ALLOWLIST = '';
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(prismaOf(app));
    fixture = await seedTenants(prismaOf(app));
  });

  afterAll(async () => {
    await app.close();
    delete process.env.SMS_GATEWAY_SECRET;
    delete process.env.SMS_GATEWAY_IP_ALLOWLIST;
  });

  it('refuses a missing or wrong gateway secret', async () => {
    await request(app.getHttpServer())
      .post('/v1/webhooks/sms/deposit')
      .send({ sender: 'Mvola', message: MVOLA_SMS })
      .expect(401);
    await post({ sender: 'Mvola', message: MVOLA_SMS }, 'wrong-secret').expect(401);
    expect(await prismaOf(app).smsDepositEvent.count()).toBe(0);
  });

  it('ignores a non-whitelisted sender and never credits', async () => {
    await openRequest();
    const res = await post({ sender: 'Promo', message: 'Gagnez 45 000 Ar avec 034 00 000 01' }).expect(200);

    expect(res.body).toMatchObject({ duplicate: false, status: 'IGNORED' });
    expect(res.body.requestId).toBeNull();
    expect(await prismaOf(app).smsDepositEvent.count({ where: { status: 'IGNORED' } })).toBe(1);
    await expectNoCredit();
  });

  it('matches a MVola receipt to the pending request without crediting', async () => {
    const created = await openRequest();
    const res = await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);

    expect(res.body).toMatchObject({ status: 'MATCHED', duplicate: false });
    expect(res.body.requestId).toBe(created.body.id);
    const event = await prismaOf(app).smsDepositEvent.findUniqueOrThrow({ where: { id: res.body.eventId } });
    expect(event).toMatchObject({
      operator: 'MVOLA',
      payerNumber: '0340000001',
      transactionRef: '1217721001',
      status: 'MATCHED',
    });
    expect(event.amount?.toFixed(6)).toBe('65900.000000');
    await expectNoCredit();
  });

  it('accepts an exact or higher amount than declared', async () => {
    const exact = await openRequest({ ...MOBILE, amount: '65900' });
    const res = await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);
    expect(res.body).toMatchObject({ status: 'MATCHED', requestId: exact.body.id });
  });

  it('does not match an amount below the declared minimum', async () => {
    const declared = await openRequest({ ...MOBILE, amount: '70000' });
    const res = await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);

    expect(res.body).toMatchObject({ status: 'REVIEW', matchReason: 'AMOUNT_BELOW_EXPECTED' });
    expect(res.body.requestId).toBeNull();
    const request = await prismaOf(app).depositRequest.findUniqueOrThrow({ where: { id: declared.body.id } });
    expect(request.status).toBe('PENDING');
    await expectNoCredit();
  });

  it('matches an Orange receipt by its documented Trans Id', async () => {
    const created = await openRequest({ ...MOBILE, operator: 'ORANGE_MONEY' });
    const res = await post({ sender: 'OrangeMoney', message: ORANGE_SMS }).expect(200);

    expect(res.body).toMatchObject({ status: 'MATCHED', requestId: created.body.id });
    const event = await prismaOf(app).smsDepositEvent.findUniqueOrThrow({ where: { id: res.body.eventId } });
    expect(event).toMatchObject({ operator: 'ORANGE_MONEY', transactionRef: 'PP261207.0744.1234' });
  });

  it('stores a replayed SMS once', async () => {
    const body = { sender: 'Mvola', message: MVOLA_SMS };
    const first = await post(body).expect(200);
    const second = await post(body).expect(200);

    expect(second.body).toMatchObject({ duplicate: true, eventId: first.body.eventId });
    expect(await prismaOf(app).smsDepositEvent.count()).toBe(1);
  });

  it('dedupes an Orange SMS by transaction id even when the body differs', async () => {
    await openRequest({ ...MOBILE, operator: 'ORANGE_MONEY' });
    const first = await post({ sender: 'OrangeMoney', message: ORANGE_SMS }).expect(200);
    const second = await post({
      sender: 'OrangeMoney',
      message: ORANGE_SMS,
      receivedAt: new Date().toISOString(),
    }).expect(200);

    expect(second.body).toMatchObject({ duplicate: true, eventId: first.body.eventId });
    expect(await prismaOf(app).smsDepositEvent.count()).toBe(1);
  });

  it('sends an SMS received outside the 60-minute window to review', async () => {
    await openRequest();
    const receivedAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    const res = await post({ sender: 'Mvola', message: MVOLA_SMS, receivedAt }).expect(200);

    expect(res.body).toMatchObject({ status: 'REVIEW', matchReason: 'NO_CANDIDATE' });
    expect(res.body.requestId).toBeNull();
    await expectNoCredit();
  });

  it('sends a wrong payer number to review', async () => {
    await openRequest();
    const res = await post({
      sender: 'Mvola',
      message: '65 900 Ar recu de Rina 0340000099 le 06/12/26 a 18:46. Raison: H. Solde: 68 299 Ar. Ref 1217721002',
    }).expect(200);

    expect(res.body).toMatchObject({ status: 'REVIEW', matchReason: 'NO_CANDIDATE' });
    expect(res.body.requestId).toBeNull();
  });

  it('sends two candidate requests to review', async () => {
    await openRequest();
    await openRequest();
    const res = await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);

    expect(res.body).toMatchObject({ status: 'REVIEW', matchReason: 'MULTIPLE_CANDIDATES' });
    expect(res.body.requestId).toBeNull();
  });

  it('files an unrecognised format as UNKNOWN', async () => {
    await openRequest();
    const res = await post({ sender: 'Mvola', message: 'Vous avez recu un paiement de 034 00 000 01.' }).expect(200);

    expect(res.body).toMatchObject({ status: 'UNKNOWN', matchReason: 'UNPARSED_BODY' });
    expect(res.body.requestId).toBeNull();
  });

  it('matches only the organization that claimed the payer number', async () => {
    const claimed = await openRequest();
    const conflicted = await openRequest(MOBILE, fixture.orgB, fixture.tokens.ownerB);
    expect(conflicted.body.status).toBe('REVIEW');

    const res = await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);
    expect(res.body.requestId).toBe(claimed.body.id);
    const event = await prismaOf(app).smsDepositEvent.findUniqueOrThrow({
      where: { id: res.body.eventId },
      include: { request: true },
    });
    expect(event.request?.orgId).toBe(fixture.orgA);
  });

  it('enforces at most one MATCHED event per deposit request', async () => {
    const prisma = prismaOf(app);
    const deposit = await openRequest();
    const base = {
      provider: 'sms-gateway',
      bodyHash: 'b'.repeat(64),
      sender: 'Mvola',
      status: 'MATCHED' as const,
      receivedAt: new Date(),
      requestId: deposit.body.id,
      payload: {},
    };
    await prisma.smsDepositEvent.create({ data: { ...base, externalId: 'tx:MVOLA:RACE1' } });
    await expect(
      prisma.smsDepositEvent.create({ data: { ...base, externalId: 'tx:MVOLA:RACE2' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('files the loser of two simultaneous matches as REVIEW', async () => {
    await openRequest();
    const second =
      '65 900 Ar recu de Rina 0340000001 le 06/12/26 a 18:50. Raison: H. Solde: 100 000 Ar. Ref 1217721099';
    const [a, b] = await Promise.all([
      post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200),
      post({ sender: 'Mvola', message: second }).expect(200),
    ]);

    expect([a.body.status, b.body.status].sort()).toEqual(['MATCHED', 'REVIEW']);
    expect(await prismaOf(app).smsDepositEvent.count({ where: { status: 'MATCHED' } })).toBe(1);
  });

  it('exposes the SMS review queue to a super admin only', async () => {
    await openRequest();
    await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);
    await post({ sender: 'Promo', message: 'spam' }).expect(200);

    const all = await request(app.getHttpServer())
      .get('/v1/admin/sms-events')
      .set(session(fixture.tokens.super))
      .expect(200);
    expect(all.body.data).toHaveLength(2);

    const matched = await request(app.getHttpServer())
      .get('/v1/admin/sms-events?status=MATCHED')
      .set(session(fixture.tokens.super))
      .expect(200);
    expect(matched.body.data).toHaveLength(1);
    expect(matched.body.data[0].amount).toBe('65900.000000');

    await request(app.getHttpServer()).get('/v1/admin/sms-events').expect(401);
    await request(app.getHttpServer())
      .get('/v1/admin/sms-events')
      .set(session(fixture.tokens.ownerA))
      .expect(403);
  });

  it('redacts the raw SMS of expired events and keeps the row', async () => {
    const prisma = prismaOf(app);
    const old = new Date(Date.now() - 31 * 86_400_000);
    const expired = await prisma.smsDepositEvent.create({
      data: {
        provider: 'sms-gateway',
        externalId: 'tx:MVOLA:OLD',
        bodyHash: 'a'.repeat(64),
        sender: 'Mvola',
        status: 'REVIEW',
        receivedAt: old,
        createdAt: old,
        payload: { sender: 'Mvola', message: MVOLA_SMS, receivedAt: old.toISOString() },
      },
    });
    await post({ sender: 'Mvola', message: MVOLA_SMS }).expect(200);

    const service = app.get(SmsDepositService);
    expect(await service.purgeExpiredPayloads()).toBe(1);
    // Idempotent: an already-redacted row is not written again.
    expect(await service.purgeExpiredPayloads()).toBe(0);

    const kept = await prisma.smsDepositEvent.findUniqueOrThrow({ where: { id: expired.id } });
    expect(kept.payload).toEqual({ redacted: true });
    expect(kept.status).toBe('REVIEW');

    const fresh = await prisma.smsDepositEvent.findFirstOrThrow({
      where: { externalId: { not: 'tx:MVOLA:OLD' } },
    });
    expect((fresh.payload as Record<string, unknown>).message).toBe(MVOLA_SMS);
  });
});