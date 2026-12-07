import { Injectable } from '@nestjs/common';
import { BillingInterval, SubscriptionStatus } from '@prisma/client';
import type { AppConfig } from '../../config/app-config';
import { AppError, ERROR_CODES } from '../../common/errors';
import { fetchJson, recordOf, stringOf } from '../../integrations/http';
import { BillingProviderPort, CheckoutInput, CheckoutResult, NormalizedBillingEvent } from '../billing.types';
import { verifyStandardWebhook } from '../webhook-signature';

const API_BASE = 'https://api.polar.sh';

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: 'ACTIVE',
  trialing: 'TRIALING',
  past_due: 'PAST_DUE',
  canceled: 'CANCELED',
  cancelled: 'CANCELED',
  unpaid: 'PAST_DUE',
  incomplete: 'PAST_DUE',
  incomplete_expired: 'EXPIRED',
  revoked: 'CANCELED',
};

@Injectable()
export class PolarBillingProvider implements BillingProviderPort {
  readonly code = 'POLAR' as const;

  constructor(private readonly config: AppConfig) {}

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    if (!this.config.polar.accessToken) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Polar is not configured (POLAR_ACCESS_TOKEN)');
    }
    const productId = this.config.polar.products[`${input.planCode}:${input.interval}`];
    if (!productId) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, `No Polar product configured for ${input.planCode}/${input.interval}`);
    }

    const { body } = await fetchJson(this.code, `${API_BASE}/v1/checkouts/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.polar.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        product_id: productId,
        success_url: input.successUrl,
        customer_email: input.customerEmail,
        metadata: { orgId: input.orgId, planCode: input.planCode, interval: input.interval },
      }),
      timeoutMs: 15_000,
    });
    const record = recordOf(body);
    const url = stringOf(record, 'url');
    if (!url) throw new AppError(ERROR_CODES.BILLING_ERROR, 'Polar did not return a checkout URL');
    return { url, providerRef: stringOf(record, 'id') };
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    await this.setCancelAtPeriodEnd(providerSubscriptionId, true);
  }

  async resumeSubscription(providerSubscriptionId: string): Promise<void> {
    await this.setCancelAtPeriodEnd(providerSubscriptionId, false);
  }

  private async setCancelAtPeriodEnd(providerSubscriptionId: string, cancelAtPeriodEnd: boolean): Promise<void> {
    if (!this.config.polar.accessToken) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Polar is not configured (POLAR_ACCESS_TOKEN)');
    }
    await fetchJson(this.code, `${API_BASE}/v1/subscriptions/${encodeURIComponent(providerSubscriptionId)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${this.config.polar.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cancel_at_period_end: cancelAtPeriodEnd }),
      timeoutMs: 15_000,
    });
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): void {
    const secret = this.config.polar.webhookSecret;
    if (!secret) throw new AppError(ERROR_CODES.BILLING_ERROR, 'Polar webhook secret is not configured');
    const valid = verifyStandardWebhook({
      secret,
      rawBody,
      id: headers['webhook-id'],
      timestamp: headers['webhook-timestamp'],
      signature: headers['webhook-signature'],
    });
    if (!valid) throw new AppError(ERROR_CODES.BILLING_ERROR, 'Invalid Polar webhook signature');
  }

  parseEvent(payload: unknown): NormalizedBillingEvent | null {
    const body = recordOf(payload);
    if (!body) return null;
    const eventType = stringOf(body, 'type') ?? 'unknown';
    // Allowlist: only subscription lifecycle events may touch a subscription. Order
    // events (order.paid, …) carry an order id in `data.id`, which would otherwise be
    // stored as providerSubscriptionId and break cancel/resume.
    if (!eventType.startsWith('subscription.')) return null;
    const data = recordOf(body.data) ?? body;
    const metadata = recordOf(data.metadata) ?? {};
    const productId = stringOf(data, 'product_id', 'productId');
    const planCode = stringOf(metadata, 'planCode') ?? this.planFromProduct(productId);
    const interval = (stringOf(metadata, 'interval')?.toUpperCase() as BillingInterval | undefined) ?? undefined;
    const statusRaw = stringOf(data, 'status')?.toLowerCase();
    const orgId = stringOf(metadata, 'orgId', 'org_id');

    const eventId =
      stringOf(body, 'id') ??
      (orgId && statusRaw ? `polar:${eventType}:${orgId}:${stringOf(data, 'current_period_end') ?? ''}` : undefined);
    if (!eventId) return null;

    return {
      eventId,
      eventType,
      orgId,
      planCode,
      interval,
      status: statusRaw ? STATUS_MAP[statusRaw] : undefined,
      currentPeriodStart: this.dateOf(data, 'current_period_start', 'currentPeriodStart'),
      currentPeriodEnd: this.dateOf(data, 'current_period_end', 'currentPeriodEnd'),
      trialEndsAt: this.dateOf(data, 'trial_ends_at', 'trialEndsAt'),
      cancelAtPeriodEnd:
        typeof data.cancel_at_period_end === 'boolean' ? data.cancel_at_period_end : undefined,
      providerSubscriptionId: stringOf(data, 'subscription_id', 'id'),
      providerCustomerId: stringOf(data, 'customer_id', 'customerId'),
    };
  }

  private planFromProduct(productId: string | undefined): string | undefined {
    if (!productId) return undefined;
    for (const [key, value] of Object.entries(this.config.polar.products)) {
      if (value === productId) return key.split(':')[0];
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
