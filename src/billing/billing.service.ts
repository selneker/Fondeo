import { Inject, Injectable, Logger } from '@nestjs/common';
import { BillingInterval, Plan, Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AuditService } from '../audit/audit.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { BillingProviderPort, NormalizedBillingEvent } from './billing.types';
import { claimWebhookEvent } from '../webhooks/webhook-events';
import { EntitlementsCache } from '../subscriptions/entitlements-cache';

export interface CheckoutRequest {
  planCode: string;
  interval: BillingInterval;
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject('BILLING_PROVIDER') private readonly provider: BillingProviderPort,
    private readonly entitlementsCache: EntitlementsCache,
  ) {}

  /** The billing mode the panel must advertise: polar, lemonsqueezy or manual. */
  billingMode(): 'polar' | 'lemonsqueezy' | 'manual' {
    return this.config.billingProvider;
  }

  async listPlans() {
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    return plans.map((plan) => this.serializePlan(plan));
  }

  async checkout(orgId: string, user: { id: string; email: string; emailVerifiedAt: Date | null }, input: CheckoutRequest) {
    if (!user.emailVerifiedAt) {
      throw new AppError(ERROR_CODES.EMAIL_NOT_VERIFIED, 'Verify your email address before subscribing');
    }
    const plan = await this.prisma.plan.findUnique({ where: { code: input.planCode.toUpperCase() } });
    if (!plan || !plan.isActive || plan.code === 'TRIAL') {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Plan not found');
    }

    // One organization has a single subscription row (Subscription.orgId is unique).
    // Starting a second checkout while a provider subscription is live would create a
    // second paying subscription the database can no longer track or cancel.
    const current = await this.prisma.subscription.findUnique({
      where: { orgId },
      select: { status: true, providerSubscriptionId: true },
    });
    if (
      current?.providerSubscriptionId &&
      (current.status === SubscriptionStatus.ACTIVE ||
        current.status === SubscriptionStatus.TRIALING ||
        current.status === SubscriptionStatus.PAST_DUE)
    ) {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        'This organization already has an active subscription. Cancel it before starting a new checkout.',
      );
    }

    const result = await this.provider.createCheckout({
      orgId,
      planCode: plan.code,
      interval: input.interval,
      customerEmail: user.email,
      successUrl: `${this.config.panelUrl}/billing/success`,
      cancelUrl: `${this.config.panelUrl}/billing/cancel`,
    });

    await this.audit.record({
      orgId,
      actorUserId: user.id,
      action: 'billing.checkout_started',
      targetType: 'plan',
      targetId: plan.code,
      metadata: { interval: input.interval, provider: this.provider.code },
    });
    return { url: result.url, provider: this.provider.code };
  }

  async cancelProviderSubscription(providerSubscriptionId: string): Promise<void> {
    await this.provider.cancelSubscription(providerSubscriptionId);
  }

  async resumeProviderSubscription(providerSubscriptionId: string): Promise<void> {
    await this.provider.resumeSubscription(providerSubscriptionId);
  }

  /**
   * Verifies, de-duplicates and applies a billing webhook.
   * Invalid signatures are rejected before any write.
   */
  async handleWebhook(
    providerParam: string,
    rawBody: Buffer,
    headers: Record<string, string | undefined>,
  ) {
    const expected = this.provider.code.toLowerCase().replace(/[_-]/g, '');
    const received = providerParam.toLowerCase().replace(/[_-]/g, '');
    if (received !== expected) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'This billing provider is not configured');
    }

    this.provider.verifyWebhook(rawBody, headers);

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Invalid webhook payload');
    }

    const event = this.provider.parseEvent(payload);
    if (!event) return { received: true, ignored: true };

    const claimed = await claimWebhookEvent(this.prisma, {
      provider: this.provider.code,
      externalId: event.eventId,
      eventType: event.eventType,
      payload: payload as Prisma.InputJsonValue,
    });
    if (!claimed) return { received: true, duplicate: true };
    const webhookEventId = claimed.id;

    try {
      const ignored = await this.applyEvent(event);
      await this.prisma.webhookEvent.update({
        where: { id: webhookEventId },
        data: {
          status: ignored ? 'IGNORED' : 'PROCESSED',
          processedAt: new Date(),
          attempts: { increment: 1 },
        },
      });
      return { received: true, ignored };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Billing webhook ${event.eventId} failed: ${message}`);
      await this.prisma.webhookEvent.update({
        where: { id: webhookEventId },
        data: { status: 'FAILED', error: message.slice(0, 1000), attempts: { increment: 1 } },
      });
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Could not process billing webhook', { cause: error });
    }
  }

  private async applyEvent(event: NormalizedBillingEvent): Promise<boolean> {
    // Prefer the provider subscription id (unique) over the organization id, and never
    // let an event carrying an orgId write a subscription that belongs to another org.
    let existing = event.providerSubscriptionId
      ? await this.prisma.subscription.findFirst({
          where: { providerSubscriptionId: event.providerSubscriptionId },
          include: { plan: true },
        })
      : null;
    if (!existing && event.orgId) {
      existing = await this.prisma.subscription.findFirst({
        where: { orgId: event.orgId },
        include: { plan: true },
      });
    }
    if (existing && event.orgId && existing.orgId !== event.orgId) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Billing event references a different organization');
    }

    const orgId = event.orgId ?? existing?.orgId;
    if (!orgId) return true; // Nothing to attach this event to.

    const planId = await this.resolvePlanId(event, existing?.planId);
    if (!planId) {
      throw new AppError(ERROR_CODES.BILLING_ERROR, 'Could not resolve the plan for this subscription');
    }
    const now = new Date();

    let status = event.status ?? existing?.status ?? SubscriptionStatus.ACTIVE;
    let cancelAtPeriodEnd = event.cancelAtPeriodEnd ?? existing?.cancelAtPeriodEnd ?? false;
    // A cancellation keeps read/write access until the paid period ends.
    if (status === SubscriptionStatus.CANCELED && event.currentPeriodEnd && event.currentPeriodEnd > now) {
      status = SubscriptionStatus.ACTIVE;
      cancelAtPeriodEnd = true;
    }

    const interval = event.interval ?? existing?.interval ?? BillingInterval.MONTH;
    const currentPeriodStart = event.currentPeriodStart ?? existing?.currentPeriodStart ?? now;
    const currentPeriodEnd =
      event.currentPeriodEnd ??
      existing?.currentPeriodEnd ??
      new Date(currentPeriodStart.getTime() + (interval === BillingInterval.YEAR ? 365 : 30) * 86_400_000);

    if (existing) {
      await this.prisma.subscription.update({
        where: { id: existing.id },
        data: {
          planId,
          status,
          interval,
          currentPeriodStart,
          currentPeriodEnd,
          trialEndsAt: event.trialEndsAt ?? existing.trialEndsAt,
          cancelAtPeriodEnd,
          canceledAt: status === SubscriptionStatus.CANCELED ? existing.canceledAt ?? now : null,
          provider: this.provider.code === 'POLAR' ? 'POLAR' : 'LEMON_SQUEEZY',
          providerSubscriptionId: event.providerSubscriptionId ?? existing.providerSubscriptionId,
          providerCustomerId: event.providerCustomerId ?? existing.providerCustomerId,
        },
      });
      await this.logEvent(existing.id, event, existing.status, status);
      await this.audit.record({
        orgId,
        action: 'billing.subscription_updated',
        targetType: 'subscription',
        targetId: existing.id,
        metadata: { eventType: event.eventType, status },
      });
      this.entitlementsCache.invalidate(orgId);
      return false;
    }

    const subscription = await this.prisma.subscription.create({
      data: {
        orgId,
        planId,
        status,
        interval,
        currentPeriodStart,
        currentPeriodEnd,
        trialEndsAt: event.trialEndsAt,
        cancelAtPeriodEnd,
        provider: this.provider.code === 'POLAR' ? 'POLAR' : 'LEMON_SQUEEZY',
        providerSubscriptionId: event.providerSubscriptionId,
        providerCustomerId: event.providerCustomerId,
      },
    });
    await this.logEvent(subscription.id, event, null, status);
    await this.audit.record({
      orgId,
      action: 'billing.subscription_created',
      targetType: 'subscription',
      targetId: subscription.id,
      metadata: { eventType: event.eventType, status },
    });
    this.entitlementsCache.invalidate(orgId);
    return false;
  }

  private async resolvePlanId(event: NormalizedBillingEvent, fallbackPlanId?: string): Promise<string | null> {
    if (event.planCode) {
      const plan = await this.prisma.plan.findUnique({ where: { code: event.planCode.toUpperCase() } });
      if (plan) return plan.id;
    }
    return fallbackPlanId ?? null;
  }

  private async logEvent(
    subscriptionId: string,
    event: NormalizedBillingEvent,
    fromStatus: SubscriptionStatus | null,
    toStatus: SubscriptionStatus,
  ): Promise<void> {
    await this.prisma.subscriptionEvent.create({
      data: {
        subscriptionId,
        type: `billing.${event.eventType}`,
        fromStatus: fromStatus ?? undefined,
        toStatus,
        provider: this.provider.code === 'POLAR' ? 'POLAR' : 'LEMON_SQUEEZY',
        payload: {
          eventId: event.eventId,
          planCode: event.planCode ?? null,
          interval: event.interval ?? null,
        },
      },
    });
  }

  serializePlan(plan: Plan) {
    return {
      code: plan.code,
      name: plan.name,
      description: plan.description,
      priceMonthly: plan.priceMonthly.toString(),
      priceYearly: plan.priceYearly.toString(),
      currency: plan.currency,
      trialDays: plan.trialDays,
      limits: {
        maxGames: plan.maxGames,
        dailyPlayerChecks: plan.dailyPlayerChecks,
        dailyTopups: plan.dailyTopups,
        maxApiKeys: plan.maxApiKeys,
      },
      apiAccess: plan.apiAccess,
      nameVerification: plan.nameVerification,
      prioritySupport: plan.prioritySupport,
    };
  }
}
