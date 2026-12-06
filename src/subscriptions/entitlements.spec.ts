import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../prisma/prisma.module';
import { EntitlementsService } from './entitlements.service';

function subscription(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: 'sub_1',
    orgId: 'org_1',
    planId: 'plan_pro',
    status: 'ACTIVE',
    interval: 'MONTH',
    currentPeriodStart: new Date(now - 86_400_000),
    currentPeriodEnd: new Date(now + 10 * 86_400_000),
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    provider: 'POLAR',
    providerSubscriptionId: 'polar_sub_1',
    providerCustomerId: null,
    createdAt: new Date(now - 86_400_000),
    updatedAt: new Date(now),
    plan: {
      id: 'plan_pro',
      code: 'PRO',
      name: 'Pro',
      description: null,
      priceMonthly: 49.9,
      priceYearly: 499,
      currency: 'EUR',
      trialDays: 0,
      maxGames: null,
      dailyPlayerChecks: 2000,
      dailyTopups: 2000,
      maxApiKeys: 10,
      apiAccess: true,
      nameVerification: true,
      prioritySupport: true,
      isActive: true,
      sortOrder: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    ...overrides,
  };
}

function makeService(sub: unknown, override: unknown = null) {
  const prisma = {
    subscription: { findUnique: jest.fn().mockResolvedValue(sub) },
    quotaOverride: { findUnique: jest.fn().mockResolvedValue(override) },
  } as unknown as PrismaService;
  const config = { quotaSoftLimitRatio: 0.8 } as AppConfig;
  return new EntitlementsService(prisma, config);
}

describe('EntitlementsService', () => {
  it('grants access on an active paid period', async () => {
    const entitlements = await makeService(subscription()).get('org_1');
    expect(entitlements.active).toBe(true);
    expect(entitlements.writeAccess).toBe(true);
    expect(entitlements.apiAccess).toBe(true);
    expect(entitlements.trial).toBe(false);
    expect(entitlements.limits.dailyTopups).toBe(2000);
  });

  it('disables writes but keeps reads for PAST_DUE', async () => {
    const entitlements = await makeService(subscription({ status: 'PAST_DUE' })).get('org_1');
    expect(entitlements.active).toBe(true);
    expect(entitlements.writeAccess).toBe(false);
    expect(entitlements.apiAccess).toBe(true);
  });

  it('blocks everything once the period has ended', async () => {
    const entitlements = await makeService(
      subscription({ currentPeriodEnd: new Date(Date.now() - 1000) }),
    ).get('org_1');
    expect(entitlements.active).toBe(false);
    expect(entitlements.writeAccess).toBe(false);
    expect(entitlements.apiAccess).toBe(false);
  });

  it('keeps a trial active until its trial end date', async () => {
    const entitlements = await makeService(
      subscription({
        status: 'TRIALING',
        trialEndsAt: new Date(Date.now() + 5 * 86_400_000),
        currentPeriodEnd: new Date(Date.now() + 5 * 86_400_000),
        plan: { ...subscription().plan, code: 'TRIAL', apiAccess: false, maxGames: 4, dailyPlayerChecks: 25, maxApiKeys: 0 },
      }),
    ).get('org_1');
    expect(entitlements.active).toBe(true);
    expect(entitlements.trial).toBe(true);
    expect(entitlements.apiAccess).toBe(false);
    expect(entitlements.limits.maxGames).toBe(4);
  });

  it('expires a trial when trialEndsAt has passed', async () => {
    const entitlements = await makeService(
      subscription({
        status: 'TRIALING',
        trialEndsAt: new Date(Date.now() - 1000),
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      }),
    ).get('org_1');
    expect(entitlements.active).toBe(false);
    expect(entitlements.writeAccess).toBe(false);
  });

  it('applies admin quota overrides on top of the plan', async () => {
    const entitlements = await makeService(subscription(), {
      id: 'qo_1',
      orgId: 'org_1',
      dailyPlayerChecks: 5000,
      dailyTopups: null,
      maxApiKeys: null,
      maxGames: null,
      note: 'VIP',
      updatedById: 'admin_1',
      updatedAt: new Date(),
    }).get('org_1');
    expect(entitlements.limits.dailyPlayerChecks).toBe(5000);
    expect(entitlements.limits.dailyTopups).toBe(2000);
    expect(entitlements.limits.maxApiKeys).toBe(10);
  });

  it('returns inactive limits when the organization has no subscription', async () => {
    const entitlements = await makeService(null).get('org_1');
    expect(entitlements.active).toBe(false);
    expect(entitlements.limits.dailyTopups).toBe(0);
    expect(entitlements.limits.maxGames).toBe(0);
  });

  it('computes the soft limit at 80% of the hard limit', () => {
    const service = makeService(subscription());
    expect(service.softLimitFor(100)).toBe(80);
    expect(service.softLimitFor(25)).toBe(20);
    expect(service.softLimitFor(null)).toBeNull();
  });

  it('reuses cached entitlements and reloads them after invalidation', async () => {
    const prisma = {
      subscription: { findUnique: jest.fn().mockResolvedValue(subscription()) },
      quotaOverride: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const service = new EntitlementsService(prisma, { quotaSoftLimitRatio: 0.8 } as AppConfig);

    await service.get('org_1');
    await service.get('org_1');
    expect(prisma.subscription.findUnique).toHaveBeenCalledTimes(1);

    service.invalidate('org_1');
    await service.get('org_1');
    expect(prisma.subscription.findUnique).toHaveBeenCalledTimes(2);
  });
});
