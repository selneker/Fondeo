import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';
import { InvitationsService } from '../src/invitations/invitations.service';
import { MAIL_PORT, type MailPort } from '../src/mail/mail.port';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

const registration = (email: string, invitationCode?: string) => ({
  email,
  password: 'correct-horse-battery',
  name: 'New Reseller',
  organizationName: `Shop ${email.split('@')[0]}`,
  ...(invitationCode ? { invitationCode } : {}),
});

describe('Beta invites (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;
  let invitations: InvitationsService;
  const superSession = () => session(fixture.tokens.super);

  beforeAll(async () => {
    process.env.REGISTRATION_MODE = 'invite';
    app = await createTestApp();
    invitations = app.get(InvitationsService);
  });

  afterAll(async () => {
    delete process.env.REGISTRATION_MODE;
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prismaOf(app));
    fixture = await seedTenants(prismaOf(app));
    // The in-memory rate limiter would otherwise leak its counters between tests.
    (app.get('CACHE_PROVIDER') as { clear?: () => void }).clear?.();
    // register() starts a trial; seedTenants only creates the paid plans.
    await prismaOf(app).plan.create({
      data: {
        id: 'plan_trial',
        code: 'TRIAL',
        name: 'Free trial',
        currency: 'USD',
        trialDays: 14,
        maxGames: 4,
        dailyPlayerChecks: 25,
        dailyTopups: 10,
        maxApiKeys: 0,
        apiAccess: false,
        nameVerification: true,
      },
    });
  });

  it('creates a code as super admin and registers an invited reseller with the right cohort', async () => {
    const created = await request(app.getHttpServer())
      .post('/v1/admin/invitations')
      .set(superSession())
      .send({ email: 'invitee@example.test', cohort: 'FUN' })
      .expect(201);
    expect(created.body.code).toEqual(expect.any(String));
    expect(created.body.invitation.codeHash).toBeUndefined();

    const registered = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('invitee@example.test', created.body.code))
      .expect(201);
    expect(registered.body.organization.cohort).toBe('FUN');
    // The session token never travels in the body: the httpOnly cookie carries it.
    expect(registered.body.session).toBeUndefined();
    expect(String(registered.headers['set-cookie'])).toContain('fondeo_session=');

    // The panel authenticates on the cookie alone: /auth/me works with the cookie, and not without it.
    const cookie = String(registered.headers['set-cookie']);
    const me = await request(app.getHttpServer()).get('/v1/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.email).toBe('invitee@example.test');
    await request(app.getHttpServer()).get('/v1/auth/me').expect(401);

    const org = await prismaOf(app).organization.findUniqueOrThrow({ where: { id: registered.body.organization.id } });
    expect(org.cohort).toBe('FUN');

    // A code is single-use even for the same email.
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('invitee2@example.test', created.body.code))
      .expect(400);
  });

  it('rejects a missing, email-mismatched, expired or revoked code with the same generic error', async () => {
    const noCode = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('nobody@example.test'))
      .expect(400);
    expect(noCode.body.code).toBe('INVALID_TOKEN');

    const bound = await invitations.create({ email: 'bound@example.test' });
    const mismatch = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('someone-else@example.test', bound.code))
      .expect(400);
    expect(mismatch.body.code).toBe('INVALID_TOKEN');

    const expired = await invitations.create({});
    await prismaOf(app).invitation.update({
      where: { id: expired.invitation.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('expired@example.test', expired.code))
      .expect(400);

    const revocable = await invitations.create({});
    await request(app.getHttpServer())
      .post(`/v1/admin/invitations/${revocable.invitation.id}/revoke`)
      .set(superSession())
      .expect(200);
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('revoked@example.test', revocable.code))
      .expect(400);
  });

  it('consumes a code only once under concurrent registrations', async () => {
    const created = await invitations.create({});

    const results = await Promise.allSettled([
      request(app.getHttpServer())
        .post('/v1/auth/register')
        .send(registration('racer-one@example.test', created.code)),
      request(app.getHttpServer())
        .post('/v1/auth/register')
        .send(registration('racer-two@example.test', created.code)),
    ]);
    const statuses = results
      .map((result) => (result.status === 'fulfilled' ? result.value.status : 500))
      .sort();
    expect(statuses).toEqual([201, 400]);

    const users = await prismaOf(app).user.findMany({
      where: { email: { in: ['racer-one@example.test', 'racer-two@example.test'] } },
    });
    expect(users).toHaveLength(1);
  });

  it('runs the waitlist: consent required, approve issues a bound code, delete erases the entry', async () => {
    const entryBody = {
      name: 'Waitlist Person',
      whatsapp: '+261 34 00 000 00',
      email: 'waitlisted@example.test',
      gamesSold: 'MLBB, Free Fire',
      volume: '50/day',
    };

    await request(app.getHttpServer()).post('/v1/waitlist').send(entryBody).expect(422); // consent missing
    await request(app.getHttpServer()).post('/v1/waitlist').send({ ...entryBody, consent: false }).expect(422);
    await request(app.getHttpServer()).post('/v1/waitlist').send({ ...entryBody, consent: true }).expect(202);

    const listed = await request(app.getHttpServer()).get('/v1/admin/waitlist').set(superSession()).expect(200);
    expect(listed.body.meta.total).toBe(1);
    const entryId = listed.body.data[0].id as string;
    expect(listed.body.data[0].status).toBe('PENDING');

    const approved = await request(app.getHttpServer())
      .post(`/v1/admin/waitlist/${entryId}/approve`)
      .set(superSession())
      .send({})
      .expect(201);
    expect(approved.body.code).toEqual(expect.any(String));

    // The issued code is bound to the waitlisted email.
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(registration('waitlisted@example.test', approved.body.code))
      .expect(201);

    const left = await prismaOf(app).waitlistEntry.count();
    await request(app.getHttpServer()).delete(`/v1/admin/waitlist/${entryId}`).set(superSession()).expect(204);
    expect(await prismaOf(app).waitlistEntry.count()).toBe(left - 1);
  });

  it('automates waitlist prospection, skips unsubscribed and decided entries', async () => {
    const mail = app.get<MailPort>(MAIL_PORT);
    const send = jest.spyOn(mail, 'send').mockResolvedValue(undefined);
    const post = (email: string) =>
      request(app.getHttpServer()).post('/v1/waitlist').send({ email, consent: true }).expect(202);

    await post('prospect-a@example.test');
    await post('prospect-b@example.test');

    // D0: both get the first email exactly once, then the step waits for D+2.
    expect(await invitations.runProspection()).toEqual({ sent: 2 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(await invitations.runProspection()).toEqual({ sent: 0 });

    // The signed unsubscribe link works and is idempotent; a bad token is refused.
    const first = send.mock.calls.find(([message]) => message.to === 'prospect-b@example.test')![0];
    const token = /unsubscribe\?token=([^\s]+)/.exec(first.text)![1];
    await request(app.getHttpServer())
      .get(`/v1/waitlist/unsubscribe?token=${encodeURIComponent(token)}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/v1/waitlist/unsubscribe?token=${encodeURIComponent(token)}`)
      .expect(200);
    await request(app.getHttpServer()).get('/v1/waitlist/unsubscribe?token=bad').expect(400);
    const entryB = await prismaOf(app).waitlistEntry.findFirstOrThrow({
      where: { email: 'prospect-b@example.test' },
    });
    expect(entryB.unsubscribedAt).not.toBeNull();

    // D+3: only A advances; B is unsubscribed.
    await prismaOf(app).waitlistEntry.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    send.mockClear();
    expect(await invitations.runProspection()).toEqual({ sent: 1 });
    expect(send.mock.calls[0][0].to).toBe('prospect-a@example.test');

    // An approved entry leaves the sequence.
    const entryA = await prismaOf(app).waitlistEntry.findFirstOrThrow({
      where: { email: 'prospect-a@example.test' },
    });
    await prismaOf(app).waitlistEntry.update({
      where: { id: entryA.id },
      data: { status: 'APPROVED', createdAt: new Date(Date.now() - 10 * 86_400_000) },
    });
    send.mockClear();
    expect(await invitations.runProspection()).toEqual({ sent: 0 });

    send.mockRestore();
  });

  it('issues one invitation when two approvals race, and refuses to reject an approved entry', async () => {
    await request(app.getHttpServer())
      .post('/v1/waitlist')
      .send({ name: 'Racer', whatsapp: '+261 34 00 000 01', email: 'race@example.test', consent: true })
      .expect(202);
    const listed = await request(app.getHttpServer()).get('/v1/admin/waitlist').set(superSession()).expect(200);
    const entryId = listed.body.data[0].id as string;

    const results = await Promise.allSettled([
      request(app.getHttpServer()).post(`/v1/admin/waitlist/${entryId}/approve`).set(superSession()).send({}),
      request(app.getHttpServer()).post(`/v1/admin/waitlist/${entryId}/approve`).set(superSession()).send({}),
    ]);
    const statuses = results.map((result) => (result.status === 'fulfilled' ? result.value.status : 500)).sort();
    expect(statuses).toEqual([201, 409]);

    const entry = await prismaOf(app).waitlistEntry.findUniqueOrThrow({ where: { id: entryId } });
    expect(entry.status).toBe('APPROVED');
    expect(entry.invitationId).not.toBeNull();
    expect(await prismaOf(app).invitation.count()).toBe(1);

    await request(app.getHttpServer())
      .post(`/v1/admin/waitlist/${entryId}/reject`)
      .set(superSession())
      .send({})
      .expect(409);
  });

  it('ignores a cohort sent to the public waitlist', async () => {
    await request(app.getHttpServer())
      .post('/v1/waitlist')
      .send({
        name: 'Cohort Person',
        whatsapp: '+261 34 00 000 02',
        email: 'cohort@example.test',
        consent: true,
        cohort: 'FUN',
      })
      .expect(202);

    const entry = await prismaOf(app).waitlistEntry.findFirstOrThrow({ where: { email: 'cohort@example.test' } });
    expect(entry.cohort).toBe('RESELLER');
  });

  it('keeps invite administration super-admin only', async () => {
    await request(app.getHttpServer()).post('/v1/admin/invitations').send({}).expect(401);
    await request(app.getHttpServer())
      .post('/v1/admin/invitations')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .get('/v1/admin/waitlist')
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(403);
    await request(app.getHttpServer()).get('/v1/admin/invitations').set(superSession()).expect(200);
  });
});
