import { Injectable } from '@nestjs/common';
import { BillingInterval, SubscriptionStatus } from '@prisma/client';
import type { AppConfig } from '../../config/app-config';
import { AppError, ERROR_CODES } from '../../common/errors';
import { recordOf, stringOf } from '../../integrations/http';
import { BillingProviderPort, CheckoutInput, CheckoutResult, NormalizedBillingEvent } from '../billing.types';
import { constantTimeEquals, hmacSha256Hex } from '../webhook-signature';

const FAKE_SECRET = 'dev-fake-billing-secret';

/**
 * Local/staging billing provider: returns a panel URL instead of a hosted checkout
 * and accepts HMAC-signed fake webhooks so upgrade flows can be exercised end-to-end.
 */
@Injectable()
export class FakeBillingProvider implements BillingProviderPort {
  readonly code: 'POLAR' | 'LEMON_SQUEEZY';

  constructor(private readonly config: AppConfig) {
    this.code = config.billingProvider === 'lemonsqueezy' ? 'LEMON_SQUEEZY' : 'POLAR';
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const params = new URLSearchParams({
      fakeCheckout: '1',
      plan: input.planCode,
      interval: input.interval,
      org: input.orgId,
    });
    return { url: `${this.config.panelUrl}/billing/fake-checkout?${params.toString()}` };
  }

  async cancelSubscription(): Promise<void> {
    // Nothing to call in fake mode: the local subscription row is authoritative.
  }

  async resumeSubscription(): Promise<void> {
    // Nothing to call in fake mode.
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): void {
    const secret = this.secret();
    const signature = headers['x-signature'];
    if (!signature || !constantTimeEquals(signature, hmacSha256Hex(secret, rawBody))) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Invalid fake billing webhook signature');
    }
  }

  parseEvent(payload: unknown): NormalizedBillingEvent | null {
    const body = recordOf(payload);
    if (!body) return null;
    const data = recordOf(body.data) ?? body;
    const eventId = stringOf(body, 'id');
    if (!eventId) return null;

    const statusRaw = stringOf(data, 'status')?.toUpperCase();
    const intervalRaw = stringOf(data, 'interval')?.toUpperCase();
    const status = statusRaw && statusRaw in SubscriptionStatus ? (statusRaw as SubscriptionStatus) : undefined;
    const interval =
      intervalRaw === BillingInterval.MONTH || intervalRaw === BillingInterval.YEAR
        ? (intervalRaw as BillingInterval)
        : undefined;

    return {
      eventId,
      eventType: stringOf(body, 'type') ?? 'subscription.updated',
      orgId: stringOf(data, 'orgId'),
      planCode: stringOf(data, 'planCode'),
      interval,
      status,
      currentPeriodStart: this.dateOf(data, 'currentPeriodStart'),
      currentPeriodEnd: this.dateOf(data, 'currentPeriodEnd'),
      trialEndsAt: this.dateOf(data, 'trialEndsAt'),
      cancelAtPeriodEnd:
        typeof data.cancelAtPeriodEnd === 'boolean' ? data.cancelAtPeriodEnd : undefined,
      providerSubscriptionId: stringOf(data, 'providerSubscriptionId'),
      providerCustomerId: stringOf(data, 'providerCustomerId'),
    };
  }

  /** Test helper: builds a signed payload for the fake webhook endpoint. */
  static sign(payload: unknown): { body: string; signature: string } {
    const body = JSON.stringify(payload);
    return { body, signature: hmacSha256Hex(FAKE_SECRET, body) };
  }

  secret(): string {
    return (
      (this.config.billingProvider === 'lemonsqueezy'
        ? this.config.lemonsqueezy.webhookSecret
        : this.config.polar.webhookSecret) ?? FAKE_SECRET
    );
  }

  private dateOf(record: Record<string, unknown>, key: string): Date | undefined {
    const value = stringOf(record, key);
    if (!value) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
}
