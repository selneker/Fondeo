import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, clearEntitlements, drainQueue, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

describe('Roles and /admin authorization (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(prismaOf(app));
    fixture = await seedTenants(prismaOf(app));
    clearEntitlements(app, [fixture.orgA, fixture.orgB]);
  });

  afterEach(async () => {
    await drainQueue(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('point 4: MEMBER cannot perform admin actions, ADMIN and OWNER can', async () => {
    const member = session(fixture.tokens.memberA, fixture.orgA);
    await request(app.getHttpServer()).patch('/v1/organizations/current').set(member).send({ name: 'Hijacked' }).expect(403);
    await request(app.getHttpServer()).post('/v1/api-keys').set(member).send({ name: 'member-key' }).expect(403);
    await request(app.getHttpServer()).post(`/v1/orders/${fixture.orderA}/retry`).set(member).expect(403);
    await request(app.getHttpServer()).post('/v1/subscriptions/cancel').set(member).expect(403);

    const admin = session(fixture.tokens.adminA, fixture.orgA);
    await request(app.getHttpServer()).patch('/v1/organizations/current').set(admin).send({ name: 'Org A renamed' }).expect(200);
    await request(app.getHttpServer()).post('/v1/api-keys').set(admin).send({ name: 'admin-key' }).expect(201);

    await request(app.getHttpServer()).post('/v1/subscriptions/cancel').set(session(fixture.tokens.ownerA, fixture.orgA)).expect(200);

    const org = await prismaOf(app).organization.findUniqueOrThrow({ where: { id: fixture.orgA } });
    expect(org.name).toBe('Org A renamed');
  });

  it('point 5: /admin is closed to everyone except a super admin', async () => {
    await request(app.getHttpServer()).get('/v1/admin/organizations').expect(401);

    const forbidden = await request(app.getHttpServer())
      .get('/v1/admin/organizations')
      .set(session(fixture.tokens.memberA, fixture.orgA))
      .expect(403);
    expect(forbidden.body.code).toBe('FORBIDDEN');

    await request(app.getHttpServer())
      .get('/v1/admin/organizations')
      .set(session(fixture.tokens.adminA, fixture.orgA))
      .expect(403);

    await request(app.getHttpServer())
      .get('/v1/admin/organizations')
      .set('x-api-key', fixture.keys.writeA)
      .expect(403);

    const admin = await request(app.getHttpServer())
      .get('/v1/admin/organizations')
      .set(session(fixture.tokens.super))
      .expect(200);
    expect(admin.body.data.length).toBeGreaterThanOrEqual(2);
  });
});
