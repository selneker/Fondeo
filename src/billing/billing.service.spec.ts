import type { PrismaService } from '../prisma/prisma.module';
import type { AuditService } from '../audit/audit.module';
import type { AppConfig } from '../config/app-config';
import type { EntitlementsCache } from '../subscriptions/entitlements-cache';
import type { BillingProviderPort } from './billing.types';
import { BillingService } from './billing.service';

const user = { id: 'user_1', email: 'owner@example.com', emailVerifiedAt: new Date() };

const plan = {
  id: 'plan_starter',
  code: 'STARTER',
  name: 'Starter',
  isActive: true,
  priceMonthly: 4.99,
  priceYearly: 49.9,
  currency: 'USD',
};

function setup(subscription: unknown) {
  const prisma = {
    plan: { findUnique: jest.fn().mockResolvedValue(plan) },
    subscription: {
      findUnique: jest.fn().mockResolvedValue(subscription),
      findFirst: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    webhookEvent: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  } as unknown as PrismaService;
  const provider = {
    code: 'POLAR',
    createCheckout: jest.fn().mockResolvedValue({ url: 'https://checkout.example/x' }),
  } as unknown as BillingProviderPort;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const config = { panelUrl: 'https://panel.example' } as AppConfig;
  const cache = { invalidate: jest.fn() } as unknown as EntitlementsCache;

  const service = new BillingService(prisma, audit, config, provider, cache);
  return { service, prisma, provider };
}

describe('BillingService.checkout', () => {
  it('refuses a new checkout while a provider subscription is live', async () => {
    const { service, provider } = setup({ status: 'ACTIVE', providerSubscriptionId: 'polar_sub_1' });

    await expect(service.checkout('org_1', user, { planCode: 'STARTER', interval: 'MONTH' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });

  it('refuses a new checkout while a past-due provider subscription exists', async () => {
    const { service, provider } = setup({ status: 'PAST_DUE', providerSubscriptionId: 'polar_sub_1' });

    await expect(service.checkout('org_1', user, { planCode: 'STARTER', interval: 'MONTH' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });

  it('allows checkout for a trial/manual subscription without a provider id', async () => {
    const { service, provider } = setup({ status: 'TRIALING', providerSubscriptionId: null });

    await expect(service.checkout('org_1', user, { planCode: 'STARTER', interval: 'MONTH' })).resolves.toEqual({
      url: 'https://checkout.example/x',
      provider: 'POLAR',
    });
    expect(provider.createCheckout).toHaveBeenCalledTimes(1);
  });

  it('allows checkout when the previous subscription was canceled', async () => {
    const { service, provider } = setup({ status: 'CANCELED', providerSubscriptionId: 'polar_sub_old' });

    await expect(service.checkout('org_1', user, { planCode: 'STARTER', interval: 'MONTH' })).resolves.toBeTruthy();
    expect(provider.createCheckout).toHaveBeenCalledTimes(1);
  });
});
