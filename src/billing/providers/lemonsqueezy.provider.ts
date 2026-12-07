import { Injectable } from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import type { AppConfig } from '../../config/app-config';
import { AppError, ERROR_CODES } from '../../common/errors';
import { fetchJson, recordOf, stringOf } from '../../integrations/http';
import { BillingProviderPort, CheckoutInput, CheckoutResult, NormalizedBillingEvent } from '../billing.types';
import { constantTimeEquals, hmacSha256Hex } from '../webhook-signature';

const API_BASE = 'https://api.lemonsqueezy.com';

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: 'ACTIVE',
  on_trial: 'TRIALING',
  past_due: 'PAST_DUE',
  unpaid: 'PAST_DUE',
  paused: 'PAST_DUE',
  cancelled: 'CANCELED',
  canceled: 'CANCELED',
  expired: 'EXPIRED',
};

@Injectable()
export class LemonSqueezyBillingProvider implements BillingProviderPort {
  readonly code = 'LEMON_SQUEEZY' as const;

  constructor(private readonly config: AppConfig) {}

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const { apiKey, storeId, variants } = this.config.lemonsqueezy;
    if (!apiKey || !storeId) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Lemon Squeezy is not configured');
    }
    const variantId = variants[`${input.planCode}:${input.interval}`];
    if (!variantId) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, `No Lemon Squeezy variant for ${input.planCode}/${input.interval}`);
    }

    const { body } = await fetchJson(this.code, `${API_BASE}/v1/checkouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
      },
      body: JSON.stringify({
        data: {
          type: 'checkouts',
          attributes: {
            checkout_data: {
              email: input.customerEmail,
              custom: { org_id: input.orgId, plan_code: input.planCode, interval: input.interval },
            },
            product_options: {
              redirect_url: input.successUrl,
            },
          },
          relationships: {
            store: { data: { type: 'stores', id: storeId } },
            variant: { data: { type: 'variants', id: variantId } },
          },
        },
      }),
      timeoutMs: 15_000,
    });

    const record = recordOf(body);
    const data = recordOf(record?.data);
    const attributes = recordOf(data?.attributes);
    const url = stringOf(attributes, 'url');
    if (!url) throw new AppError(ERROR_CODES.BILLING_ERROR, 'Lemon Squeezy did not return a checkout URL');
    return { url, providerRef: stringOf(data, 'id') };
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    await this.setCancelled(providerSubscriptionId, true);
  }

  async resumeSubscription(providerSubscriptionId: string): Promise<void> {
    await this.setCancelled(providerSubscriptionId, false);
  }

  // shortcut: Lemon Squeezy may not support un-cancelling; the local row is reverted
  // only after a 2xx, so a rejected resume surfaces as BILLING_ERROR.
  private async setCancelled(providerSubscriptionId: string, cancelled: boolean): Promise<void> {
    const { apiKey } = this.config.lemonsqueezy;
    if (!apiKey) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Lemon Squeezy is not configured');
    }
    await fetchJson(this.code, `${API_BASE}/v1/subscriptions/${encodeURIComponent(providerSubscriptionId)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
      },
      body: JSON.stringify({
        data: {
          type: 'subscriptions',
          id: providerSubscriptionId,
          attributes: { cancelled },
        },
      }),
      timeoutMs: 15_000,
    });
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): void {
    const secret = this.config.lemonsqueezy.webhookSecret;
    if (!secret) throw new AppError(ERROR_CODES.BILLING_ERROR, 'Lemon Squeezy webhook secret is not configured');
    const signature = headers['x-signature'];
    if (!signature) throw new AppError(ERROR_CODES.BILLING_ERROR, 'Missing Lemon Squeezy signature');
    const expected = hmacSha256Hex(secret, rawBody);
    if (!constantTimeEquals(signature, expected)) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Invalid Lemon Squeezy webhook signature');
    }
  }

  parseEvent(payload: unknown): NormalizedBillingEvent | null {
    const body = recordOf(payload);
    if (!body) return null;
    const meta = recordOf(body.meta);
    const eventType = stringOf(meta, 'event_name') ?? stringOf(body, 'event_name') ?? 'unknown';
    // Allowlist: order_created carries an order id in `data.id`, not a subscription id.
    if (!eventType.startsWith('subscription_')) return null;
    const data = recordOf(body.data) ?? body;
    const attributes = recordOf(data.attributes) ?? data;
    const custom = recordOf(meta?.custom_data) ?? recordOf(attributes.custom_data) ?? {};

    const variantId = stringOf(attributes, 'variant_id');
    const planCode = stringOf(custom, 'plan_code', 'planCode') ?? this.planFromVariant(variantId);
    const intervalRaw = stringOf(custom, 'interval')?.toUpperCase();
    const interval = intervalRaw === 'MONTH' || intervalRaw === 'YEAR' ? intervalRaw : undefined;
    const orgId = stringOf(custom, 'org_id', 'orgId');
    const statusRaw = stringOf(attributes, 'status')?.toLowerCase();
    const id = stringOf(data, 'id');

    if (!id) return null;
    return {
      eventId: `${eventType}:${id}:${stringOf(attributes, 'updated_at') ?? ''}`,
      eventType,
      orgId,
      planCode,
      interval,
      status: statusRaw ? STATUS_MAP[statusRaw] : undefined,
      currentPeriodStart: this.dateOf(attributes, 'created_at'),
      currentPeriodEnd: this.dateOf(attributes, 'renews_at', 'ends_at'),
      trialEndsAt: this.dateOf(attributes, 'trial_ends_at'),
      cancelAtPeriodEnd:
        typeof attributes.cancelled === 'boolean' ? attributes.cancelled : undefined,
      providerSubscriptionId: id,
      providerCustomerId: stringOf(attributes, 'customer_id'),
    };
  }

  private planFromVariant(variantId: string | undefined): string | undefined {
    if (!variantId) return undefined;
    for (const [key, value] of Object.entries(this.config.lemonsqueezy.variants)) {
      if (value === variantId) return key.split(':')[0];
    }
    return undefined;
  }

  private dateOf(record: Record<string, unknown> | undefined, ...keys: string[]): Date | undefined {
    const value = stringOf(record, ...keys);
    if (!value) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
}
