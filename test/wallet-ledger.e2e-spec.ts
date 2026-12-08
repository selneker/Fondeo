import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, prismaOf } from './helpers/app';
import { resetDatabase } from './helpers/db';
import { seedTenants, TenantFixture } from './helpers/fixtures';
import { WalletService } from '../src/wallet/wallet.service';

const session = (token: string, orgId: string) => ({
  Authorization: `Bearer ${token}`,
  'x-organization-id': orgId,
});

describe('Wallet ledger (e2e)', () => {
  let app: INestApplication;
  let fixture: TenantFixture;
  let wallet: WalletService;

  beforeAll(async () => {
    app = await createTestApp();
    wallet = app.get(WalletService);
  });

  beforeEach(async () => {
    await resetDatabase(prismaOf(app));
    fixture = await seedTenants(prismaOf(app));
  });

  afterAll(async () => {
    await app.close();
  });

  it('credits a deposit, floors the amount, and exposes balance and ledger over HTTP', async () => {
    const first = await wallet.credit(fixture.orgA, {
      type: 'DEPOSIT',
      amount: '100.0000009',
      refType: 'deposit',
      refId: 'dep_1',
    });
    expect(first.replayed).toBe(false);
    expect(first.entry.amount.toFixed(6)).toBe('100.000000');

    const summary = await request(app.getHttpServer())
      .get('/v1/wallet')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);
    expect(summary.body).toMatchObject({ organizationId: fixture.orgA, currency: 'USD', balance: '100.000000' });

    const entries = await request(app.getHttpServer())
      .get('/v1/wallet/entries')
      .set(session(fixture.tokens.ownerA, fixture.orgA))
      .expect(200);
    expect(entries.body.meta.total).toBe(1);
    expect(entries.body.data[0]).toMatchObject({ type: 'DEPOSIT', refType: 'deposit', refId: 'dep_1' });
  });

  it('never lets a wallet go negative under concurrent debits', async () => {
    await wallet.credit(fixture.orgA, { type: 'DEPOSIT', amount: '100', refType: 'deposit', refId: 'dep_conc' });

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        wallet.debit(fixture.orgA, {
          type: 'ORDER_DEBIT',
          amount: '10',
          refType: 'order',
          refId: `conc_${index}`,
        }),
      ),
    );

    const fulfilled = results.filter((result) => result.status === 'fulfilled').length;
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toBe(10);
    expect(rejected).toHaveLength(10);
    for (const result of rejected) {
      if (result.status === 'rejected') expect((result.reason as { code?: string }).code).toBe('INSUFFICIENT_FUNDS');
    }

    const row = await prismaOf(app).wallet.findUniqueOrThrow({ where: { orgId: fixture.orgA } });
    expect(row.balance.toFixed(6)).toBe('0.000000');
    expect(await prismaOf(app).walletEntry.count({ where: { orgId: fixture.orgA, type: 'ORDER_DEBIT' } })).toBe(10);
  });

  it('isolates balances and ledger between organizations', async () => {
    await wallet.credit(fixture.orgA, { type: 'DEPOSIT', amount: '50', refType: 'deposit', refId: 'dep_a' });

    const summaryB = await request(app.getHttpServer())
      .get('/v1/wallet')
      .set(session(fixture.tokens.ownerB, fixture.orgB))
      .expect(200);
    expect(summaryB.body.balance).toBe('0.000000');

    const entriesB = await request(app.getHttpServer())
      .get('/v1/wallet/entries')
      .set(session(fixture.tokens.ownerB, fixture.orgB))
      .expect(200);
    expect(entriesB.body.meta.total).toBe(0);
  });

  it('applies the same reference only once (idempotent by refType + refId + type)', async () => {
    const first = await wallet.credit(fixture.orgA, {
      type: 'DEPOSIT',
      amount: '25',
      refType: 'deposit',
      refId: 'dep_dup',
    });
    const second = await wallet.credit(fixture.orgA, {
      type: 'DEPOSIT',
      amount: '25',
      refType: 'deposit',
      refId: 'dep_dup',
    });

    expect(second.replayed).toBe(true);
    expect(second.entry.id).toBe(first.entry.id);
    const row = await prismaOf(app).wallet.findUniqueOrThrow({ where: { orgId: fixture.orgA } });
    expect(row.balance.toFixed(6)).toBe('25.000000');
  });

  it('lets two organizations reuse the same external reference', async () => {
    const entryA = await wallet.credit(fixture.orgA, {
      type: 'DEPOSIT',
      amount: '10',
      refType: 'deposit',
      refId: 'shared_reference',
    });
    const entryB = await wallet.credit(fixture.orgB, {
      type: 'DEPOSIT',
      amount: '20',
      refType: 'deposit',
      refId: 'shared_reference',
    });

    expect(entryA.replayed).toBe(false);
    expect(entryB.replayed).toBe(false);
    expect(entryB.entry.id).not.toBe(entryA.entry.id);
    const balanceA = await prismaOf(app).wallet.findUniqueOrThrow({ where: { orgId: fixture.orgA } });
    const balanceB = await prismaOf(app).wallet.findUniqueOrThrow({ where: { orgId: fixture.orgB } });
    expect(balanceA.balance.toFixed(6)).toBe('10.000000');
    expect(balanceB.balance.toFixed(6)).toBe('20.000000');
  });
});
