import { Inject, Injectable, Logger } from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import type { AppConfig } from '../config/app-config';
import { APP_CONFIG } from '../config/app-config.module';
import type { Plan, QuotaOverride, Subscription } from '@prisma/client';
import { EntitlementsCache } from './entitlements-cache';

export interface EffectiveLimits {
  maxGames: number | null;
  dailyPlayerChecks: number | null;
  dailyTopups: number | null;
  maxApiKeys: number;
}

export interface Entitlements {
  subscription: Subscription | null;
  plan: Plan | null;
  override: QuotaOverride | null;
  status: SubscriptionStatus | null;
  /** Trial or paid period currently grants access. */
  active: boolean;
  /** Active and not in a payment-failure state: writes allowed. */
  writeAccess: boolean;
  apiAccess: boolean;
  nameVerification: boolean;
  trial: boolean;
  limits: EffectiveLimits;
}

const INACTIVE_LIMITS: EffectiveLimits = {
  maxGames: 0,
  dailyPlayerChecks: 0,
  dailyTopups: 0,
  maxApiKeys: 0,
};

@Injectable()
export class EntitlementsService {
  private readonly logger = new Logger(EntitlementsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly cache: EntitlementsCache = new EntitlementsCache(),
  ) {}

  /** Drops the cached entitlements of an organization after a write that can change them. */
  invalidate(orgId: string): void {
    this.cache.invalidate(orgId);
  }

  async get(orgId: string): Promise<Entitlements> {
    const cached = this.cache.get<Entitlements>(orgId);
    if (cached) return cached;

    const entitlements = await this.load(orgId);
    this.cache.set(orgId, entitlements);
    return entitlements;
  }

  private async load(orgId: string): Promise<Entitlements> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { orgId },
      include: { plan: true },
    });

    if (!subscription) {
      return {
        subscription: null,
        plan: null,
        override: null,
        status: null,
        active: false,
        writeAccess: false,
        apiAccess: false,
        nameVerification: false,
        trial: false,
        limits: INACTIVE_LIMITS,
      };
    }

    const { plan, ...subscriptionOnly } = subscription;
    const override = await this.prisma.quotaOverride.findUnique({ where: { orgId } });
    const now = new Date();

    const periodValid =
      subscription.status === SubscriptionStatus.TRIALING
        ? (subscription.trialEndsAt ?? subscription.currentPeriodEnd) > now
        : subscription.currentPeriodEnd > now;

    const active =
      (subscription.status === SubscriptionStatus.TRIALING ||
        subscription.status === SubscriptionStatus.ACTIVE ||
        subscription.status === SubscriptionStatus.PAST_DUE) &&
      periodValid;

    const writeAccess = active && subscription.status !== SubscriptionStatus.PAST_DUE;
    const trial = subscription.status === SubscriptionStatus.TRIALING;

    return {
      subscription: subscriptionOnly,
      plan,
      override,
      status: subscription.status,
      active,
      writeAccess,
      apiAccess: active && plan.apiAccess,
      nameVerification: active && plan.nameVerification,
      trial,
      limits: {
        maxGames: override?.maxGames ?? plan.maxGames,
        dailyPlayerChecks: override?.dailyPlayerChecks ?? plan.dailyPlayerChecks,
        dailyTopups: override?.dailyTopups ?? plan.dailyTopups,
        maxApiKeys: override?.maxApiKeys ?? plan.maxApiKeys,
      },
    };
  }

  /** True when the plan allows this game (trial plans restrict the catalog). */
  gameAllowed(entitlements: Entitlements, game: { trialAllowed: boolean }): boolean {
    return !entitlements.trial || game.trialAllowed;
  }

  softLimitFor(limit: number | null): number | null {
    if (limit === null) return null;
    return Math.max(1, Math.ceil(limit * this.config.quotaSoftLimitRatio));
  }

  isTrialExpired(entitlements: Entitlements, now = new Date()): boolean {
    if (!entitlements.subscription?.trialEndsAt) return false;
    return entitlements.subscription.trialEndsAt <= now;
  }
}
