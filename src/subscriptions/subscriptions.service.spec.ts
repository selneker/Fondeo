import type { PrismaService } from '../prisma/prisma.module';
import type { AuditService } from '../audit/audit.module';
import type { BillingService } from '../billing/billing.service';
import type { EntitlementsService } from './entitlements.service';
import { SubscriptionsService } from './subscriptions.service';

function setup(overrides: Record<string, unknown> = {}) {
  const subscription = {
    id: 'sub_1',
    orgId: 'org_1',
    planId: 'plan_pro',
    status: 'ACTIVE',
    interval: 'MONTH',
    currentPeriodStart: new Date(),
    currentPeriodEnd: new Date(Date.now() + 86_400_000),
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    provider: 'POLAR',
    providerSubscriptionId: 'polar_sub_1',
    providerCustomerId: null,
    ...overrides,
  };

  const prisma = {
    plan: { findUnique: jest.fn().mockResolvedValue({ id: 'plan_pro', code: 'PRO' }) },
    subscription: {
      findUnique: jest.fn().mockResolvedValue(subscription),
      update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
        ...subscription,
        ...data,
      })),
    },
    subscriptionEvent: { create: jest.fn().mockResolvedValue({}) },
  } as unknown as PrismaService;
  const cancelProvider = jest.fn().mockResolvedValue(undefined);
  const resumeProvider = jest.fn().mockResolvedValue(undefined);
  const billing = {
    cancelProviderSubscription: cancelProvider,
    resumeProviderSubscription: resumeProvider,
    billingMode: jest.fn().mockReturnValue('polar'),
  } as unknown as BillingService;
  const entitlements = {
    get: jest.fn().mockResolvedValue({ status: 'ACTIVE', plan: null, subscription: null }),
    invalidate: jest.fn(),
  } as unknown as EntitlementsService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

  return {
    subscription,
    prisma,
    billing,
    cancelProvider,
    resumeProvider,
    entitlements,
    service: new SubscriptionsService(prisma, entitlements, billing, audit),
  };
}

describe('SubscriptionsService', () => {
  it('cancels at the payment provider before updating the local row', async () => {
    const { service, billing, prisma, entitlements, subscription, cancelProvider } = setup();

    await service.cancel('org_1', 'user_1');

    expect(billing.cancelProviderSubscription).toHaveBeenCalledWith('polar_sub_1');
    expect(prisma.subscription.update).toHaveBeenCalledWith({
      where: { id: subscription.id },
      data: { cancelAtPeriodEnd: true },
    });
    expect(cancelProvider.mock.invocationCallOrder[0]).toBeLessThan(
      (prisma.subscription.update as jest.Mock).mock.invocationCallOrder[0]!,
    );
    expect(entitlements.invalidate).toHaveBeenCalledWith('org_1');
  });

  it('cancels immediately for a manual subscription without a provider call', async () => {
    const { service, billing, prisma } = setup({ provider: 'MANUAL', providerSubscriptionId: null });

    await service.cancel('org_1', 'user_1');

    expect(billing.cancelProviderSubscription).not.toHaveBeenCalled();
    expect(prisma.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub_1' },
      data: expect.objectContaining({ status: 'CANCELED', cancelAtPeriodEnd: false }),
    });
  });

  it('does not revert a cancellation locally when the provider rejects the resume', async () => {
    const { service, billing, prisma } = setup({ cancelAtPeriodEnd: true });
    (billing.resumeProviderSubscription as jest.Mock).mockRejectedValue(new Error('provider down'));

    await expect(service.resume('org_1', 'user_1')).rejects.toThrow('provider down');
    expect(prisma.subscription.update).not.toHaveBeenCalled();
  });

  it('records the manual payment reference and amount on an admin activation', async () => {
    const { service, prisma } = setup({ provider: 'MANUAL', providerSubscriptionId: null });

    await service.adminChange('org_1', 'user_admin', {
      planCode: 'PRO',
      paymentReference: 'TXID-abc123',
      amount: '9.99',
    });

    expect(prisma.subscriptionEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'admin.plan_changed',
        payload: expect.objectContaining({ paymentReference: 'TXID-abc123', amount: '9.99' }),
      }),
    });
  });

  it('refuses an admin change on a subscription managed by a payment provider', async () => {
    // A local-only change would diverge from what the provider keeps billing.
    const { service, prisma } = setup({ provider: 'POLAR', providerSubscriptionId: 'polar_sub_1' });

    await expect(
      service.adminChange('org_1', 'user_admin', { planCode: 'STARTER' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(prisma.subscription.update).not.toHaveBeenCalled();
    expect(prisma.subscriptionEvent.create).not.toHaveBeenCalled();
  });
});
