import type { AppConfig } from '../../config/app-config';
import { PolarBillingProvider } from './polar.provider';
import { LemonSqueezyBillingProvider } from './lemonsqueezy.provider';

const config = {
  polar: { products: {} },
  lemonsqueezy: { variants: {} },
} as unknown as AppConfig;

describe('PolarBillingProvider.parseEvent', () => {
  const provider = new PolarBillingProvider(config);

  it('ignores order events so an order id never becomes providerSubscriptionId', () => {
    expect(
      provider.parseEvent({
        type: 'order.paid',
        data: { id: 'order_abc123', status: 'paid', metadata: { orgId: 'org_1' } },
      }),
    ).toBeNull();
  });

  it('reads the subscription id and status from a subscription event', () => {
    const event = provider.parseEvent({
      type: 'subscription.created',
      data: {
        id: 'sub_real_1',
        status: 'active',
        metadata: { orgId: 'org_1', planCode: 'STARTER', interval: 'MONTH' },
      },
    });
    expect(event).not.toBeNull();
    expect(event?.providerSubscriptionId).toBe('sub_real_1');
    expect(event?.orgId).toBe('org_1');
    expect(event?.status).toBe('ACTIVE');
  });
});

describe('LemonSqueezyBillingProvider.parseEvent', () => {
  const provider = new LemonSqueezyBillingProvider(config);

  it('ignores order_created so an order id never becomes providerSubscriptionId', () => {
    expect(
      provider.parseEvent({
        meta: { event_name: 'order_created' },
        data: { id: '12345', attributes: { status: 'paid' } },
      }),
    ).toBeNull();
  });

  it('reads the subscription id from a subscription event', () => {
    const event = provider.parseEvent({
      meta: {
        event_name: 'subscription_created',
        custom_data: { org_id: 'org_1', plan_code: 'STARTER' },
      },
      data: { id: '12345', type: 'subscriptions', attributes: { status: 'active' } },
    });
    expect(event).not.toBeNull();
    expect(event?.providerSubscriptionId).toBe('12345');
    expect(event?.orgId).toBe('org_1');
    expect(event?.status).toBe('ACTIVE');
  });
});
