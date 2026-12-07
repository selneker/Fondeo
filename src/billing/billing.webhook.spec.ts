import type { PrismaService } from '../prisma/prisma.module';
import type { AuditService } from '../audit/audit.module';
import type { AppConfig } from '../config/app-config';
import type { EntitlementsCache } from '../subscriptions/entitlements-cache';
import type { BillingProviderPort, NormalizedBillingEvent } from './billing.types';
import { BillingService } from './billing.service';

function setup(event: NormalizedBillingEvent, existing: unknown) {
  const subscriptionUpdate = jest.fn().mockResolvedValue({});
  const subscriptionCreate = jest.fn().mockResolvedValue({});
  const prisma = {
    webhookEvent: {
      create: jest.fn().mockResolvedValue({ id: 'wh_1' }),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    subscription: {
      findFirst: jest.fn().mockResolvedValue(existing),
      update: subscriptionUpdate,
      create: subscriptionCreate,
    },
    subscriptionEvent: { create: jest.fn().mockResolvedValue({}) },
  } as unknown as PrismaService;
  const provider = {
    code: 'POLAR',
    verifyWebhook: jest.fn(),
    parseEvent: jest.fn().mockReturnValue(event),
  } as unknown as BillingProviderPort;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const config = { panelUrl: 'https://panel.example' } as AppConfig;
  const cache = { invalidate: jest.fn() } as unknown as EntitlementsCache;

  const service = new BillingService(prisma, audit, config, provider, cache);
  return { service, subscriptionUpdate, subscriptionCreate };
}

describe('BillingService.handleWebhook organization isolation', () => {
  const base: NormalizedBillingEvent = {
    eventId: 'evt_1',
    eventType: 'subscription.updated',
    orgId: 'org_attacker',
    providerSubscriptionId: 'sub_of_other_org',
    status: 'ACTIVE',
  };

  it('refuses an event whose orgId does not match the subscription it targets', async () => {
    const { service, subscriptionUpdate } = setup(base, {
      id: 'sub_local',
      orgId: 'org_real',
      planId: 'plan_pro',
      status: 'ACTIVE',
    });

    await expect(service.handleWebhook('polar', Buffer.from('{}'), {})).rejects.toMatchObject({
      code: 'BILLING_ERROR',
    });
    expect(subscriptionUpdate).not.toHaveBeenCalled();
  });

  it('applies an event when the orgId matches', async () => {
    const { service, subscriptionUpdate } = setup(
      { ...base, orgId: 'org_real' },
      { id: 'sub_local', orgId: 'org_real', planId: 'plan_pro', status: 'ACTIVE' },
    );

    await expect(service.handleWebhook('polar', Buffer.from('{}'), {})).resolves.toEqual({
      received: true,
      ignored: false,
    });
    expect(subscriptionUpdate).toHaveBeenCalled();
  });
});
