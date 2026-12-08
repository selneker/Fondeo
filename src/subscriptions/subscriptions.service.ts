import { Injectable } from '@nestjs/common';
import { BillingInterval, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { EntitlementsService } from './entitlements.service';
import { BillingService } from '../billing/billing.service';

export interface AdminSubscriptionInput {
  planCode: string;
  status?: SubscriptionStatus;
  interval?: BillingInterval;
  currentPeriodEnd?: Date;
  /** Manual payment reference (txid) recorded in the subscription event. */
  paymentReference?: string;
  /** Amount received for this activation, as given by the administrator. */
  amount?: string;
}

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly billing: BillingService,
    private readonly audit: AuditService,
  ) {}

  async current(orgId: string) {
    const entitlements = await this.entitlements.get(orgId);
    return {
      billingProvider: this.billing.billingMode(),
      status: entitlements.status,
      active: entitlements.active,
      writeAccess: entitlements.writeAccess,
      trial: entitlements.trial,
      apiAccess: entitlements.apiAccess,
      nameVerification: entitlements.nameVerification,
      limits: entitlements.limits,
      plan: entitlements.plan ? this.billing.serializePlan(entitlements.plan) : null,
      subscription: entitlements.subscription
        ? {
            id: entitlements.subscription.id,
            interval: entitlements.subscription.interval,
            currentPeriodStart: entitlements.subscription.currentPeriodStart,
            currentPeriodEnd: entitlements.subscription.currentPeriodEnd,
            trialEndsAt: entitlements.subscription.trialEndsAt,
            cancelAtPeriodEnd: entitlements.subscription.cancelAtPeriodEnd,
            canceledAt: entitlements.subscription.canceledAt,
            provider: entitlements.subscription.provider,
          }
        : null,
      override: entitlements.override
        ? {
            dailyPlayerChecks: entitlements.override.dailyPlayerChecks,
            dailyTopups: entitlements.override.dailyTopups,
            maxApiKeys: entitlements.override.maxApiKeys,
            maxGames: entitlements.override.maxGames,
            note: entitlements.override.note,
          }
        : null,
    };
  }

  async history(orgId: string) {
    const subscription = await this.prisma.subscription.findUnique({ where: { orgId } });
    if (!subscription) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'No subscription for this organization');
    }
    const events = await this.prisma.subscriptionEvent.findMany({
      where: { subscriptionId: subscription.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return events.map((event) => ({
      id: event.id,
      type: event.type,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      provider: event.provider,
      payload: event.payload,
      createdAt: event.createdAt,
    }));
  }

  async cancel(orgId: string, actorUserId: string) {
    const subscription = await this.prisma.subscription.findUnique({ where: { orgId } });
    if (!subscription) throw new AppError(ERROR_CODES.NOT_FOUND, 'No subscription for this organization');

    const immediate = subscription.provider === 'MANUAL' || !subscription.providerSubscriptionId;
    // Never report a cancellation the payment provider does not know about.
    if (!immediate) {
      await this.billing.cancelProviderSubscription(subscription.providerSubscriptionId!);
    }
    const updated = await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: immediate
        ? { status: 'CANCELED', canceledAt: new Date(), cancelAtPeriodEnd: false }
        : { cancelAtPeriodEnd: true },
    });
    this.entitlements.invalidate(orgId);
    await this.prisma.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        type: immediate ? 'subscription.canceled' : 'subscription.cancel_scheduled',
        fromStatus: subscription.status,
        toStatus: updated.status,
        payload: { immediate },
      },
    });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'subscription.canceled',
      targetType: 'subscription',
      targetId: subscription.id,
      metadata: { immediate },
    });
    return this.current(orgId);
  }

  async resume(orgId: string, actorUserId: string) {
    const subscription = await this.prisma.subscription.findUnique({ where: { orgId } });
    if (!subscription) throw new AppError(ERROR_CODES.NOT_FOUND, 'No subscription for this organization');
    if (!subscription.cancelAtPeriodEnd) {
      throw new AppError(ERROR_CODES.CONFLICT, 'This subscription is not scheduled for cancellation');
    }
    if (subscription.providerSubscriptionId) {
      await this.billing.resumeProviderSubscription(subscription.providerSubscriptionId);
    }
    await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: { cancelAtPeriodEnd: false },
    });
    this.entitlements.invalidate(orgId);
    await this.prisma.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        type: 'subscription.cancel_reverted',
        fromStatus: subscription.status,
        toStatus: subscription.status,
      },
    });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'subscription.resumed',
      targetType: 'subscription',
      targetId: subscription.id,
    });
    return this.current(orgId);
  }

  /** Creates a hosted checkout for a plan upgrade. */
  async checkout(
    orgId: string,
    userId: string,
    input: { planCode: string; interval: BillingInterval },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    if (!user) throw AppError.notFound('User', userId);
    return this.billing.checkout(orgId, user, input);
  }

  /** Admin-only manual plan change (support, refunds, migrations). */
  async adminChange(orgId: string, actorUserId: string, input: AdminSubscriptionInput) {
    const plan = await this.prisma.plan.findUnique({ where: { code: input.planCode.toUpperCase() } });
    if (!plan) throw new AppError(ERROR_CODES.NOT_FOUND, 'Plan not found');
    const subscription = await this.prisma.subscription.findUnique({ where: { orgId } });
    if (!subscription) throw new AppError(ERROR_CODES.NOT_FOUND, 'No subscription for this organization');
    // A local-only change would diverge from what the payment provider keeps
    // billing: admin changes only apply to manual subscriptions.
    if (subscription.provider !== 'MANUAL') {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        `This subscription is managed by ${subscription.provider}; change it with the provider, not here`,
      );
    }

    const now = new Date();
    const interval = input.interval ?? subscription.interval;
    const currentPeriodEnd =
      input.currentPeriodEnd ??
      new Date(now.getTime() + (interval === 'YEAR' ? 365 : 30) * 86_400_000);
    const status = input.status ?? 'ACTIVE';

    const updated = await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        planId: plan.id,
        status,
        interval,
        currentPeriodStart: now,
        currentPeriodEnd,
        trialEndsAt: status === 'TRIALING' ? (subscription.trialEndsAt ?? currentPeriodEnd) : null,
        cancelAtPeriodEnd: false,
        canceledAt: status === 'CANCELED' ? now : null,
      },
    });
    await this.prisma.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        type: 'admin.plan_changed',
        fromStatus: subscription.status,
        toStatus: status,
        payload: {
          planCode: plan.code,
          interval,
          currentPeriodEnd: currentPeriodEnd.toISOString(),
          paymentReference: input.paymentReference ?? null,
          amount: input.amount ?? null,
        },
      },
    });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'admin.subscription_changed',
      targetType: 'subscription',
      targetId: subscription.id,
      metadata: { planCode: plan.code, status, interval },
    });
    this.entitlements.invalidate(orgId);
    return { subscription: updated, entitlements: await this.entitlements.get(orgId) };
  }
}
