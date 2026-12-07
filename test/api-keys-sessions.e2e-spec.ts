import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, clearEntitlements, drainQueue, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';

const session = (token: string, orgId?: string) => ({
  Authorization: `Bearer ${token}`,
  ...(orgId ? { 'x-organization-id': orgId } : {}),
});

describe('API keys and sessions (e2e)', () => {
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

  it('point 6: revoked, expired, under-scoped and foreign keys are rejected', async () => {
    const revoked = await request(app.getHttpServer())
      .get('/v1/orders')
      .set('x-api-key', fixture.keys.revokedB)
      .expect(401);
    expect(revoked.body.code).toBe('API_KEY_REVOKED');

    const expired = await request(app.getHttpServer())
      .get('/v1/orders')
      .set('x-api-key', fixture.keys.expiredB)
      .expect(401);
    expect(expired.body.code).toBe('API_KEY_INVALID');

    const underScoped = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('x-api-key', fixture.keys.readA)
      .send({ gameCode: 'MLBB', productExternalId: 'mlbb-100', playerId: 'scopePlayer1' })
      .expect(403);
    expect(underScoped.body.code).toBe('FORBIDDEN');

    const foreign = await request(app.getHttpServer())
      .get(`/v1/orders/${fixture.orderB}`)
      .set('x-api-key', fixture.keys.writeA)
      .expect(404);
    expect(foreign.body.code).toBe('NOT_FOUND');
  });

  it('point 7: revoked and expired sessions are rejected, unverified e-mail blocks key creation', async () => {
    const revoked = await request(app.getHttpServer())
      .get('/v1/orders')
      .set(session(fixture.tokens.revokedSession, fixture.orgA))
      .expect(401);
    expect(revoked.body.code).toBe('UNAUTHENTICATED');

    const expired = await request(app.getHttpServer())
      .get('/v1/orders')
      .set(session(fixture.tokens.expiredSession, fixture.orgA))
      .expect(401);
    expect(expired.body.code).toBe('UNAUTHENTICATED');

    const unverified = await request(app.getHttpServer())
      .post('/v1/api-keys')
      .set(session(fixture.tokens.unverifiedAdminA, fixture.orgA))
      .send({ name: 'unverified-key' })
      .expect(403);
    expect(unverified.body.code).toBe('EMAIL_NOT_VERIFIED');
  });
});
