import { BillingInterval, SubscriptionStatus } from '@prisma/client';

export interface CheckoutInput {
  orgId: string;
  planCode: string;
  interval: BillingInterval;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutResult {
  url: string;
  providerRef?: string;
}

export interface NormalizedBillingEvent {
  eventId: string;
  eventType: string;
  orgId?: string;
  planCode?: string;
  interval?: BillingInterval;
  status?: SubscriptionStatus;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  trialEndsAt?: Date;
  cancelAtPeriodEnd?: boolean;
  providerSubscriptionId?: string;
  providerCustomerId?: string;
}

export interface BillingProviderPort {
  readonly code: 'POLAR' | 'LEMON_SQUEEZY' | 'MANUAL';
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** Schedule cancellation at the end of the paid period. */
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  /** Revert a scheduled cancellation. */
  resumeSubscription(providerSubscriptionId: string): Promise<void>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): void;
  parseEvent(payload: unknown): NormalizedBillingEvent | null;
}
