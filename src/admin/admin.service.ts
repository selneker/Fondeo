import { Injectable } from '@nestjs/common';
import { Cohort, Prisma, UpstreamKind, UpstreamProvider, WaitlistStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';
import { SubscriptionsService, AdminSubscriptionInput } from '../subscriptions/subscriptions.service';
import { EntitlementsCache } from '../subscriptions/entitlements-cache';
import { ProviderRegistry } from '../integrations/provider-registry';
import { CatalogService } from '../catalog/catalog.service';
import { CreateInvitationInput, InvitationsService } from '../invitations/invitations.service';
import { WalletAdjustmentInput, WalletDepositInput, WalletService } from '../wallet/wallet.service';
import { OrderExecutionService } from '../orders/order-execution.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly audit: AuditService,
    private readonly registry: ProviderRegistry,
    private readonly catalog: CatalogService,
    private readonly entitlementsCache: EntitlementsCache,
    private readonly invitations: InvitationsService,
    private readonly wallet: WalletService,
    private readonly execution: OrderExecutionService,
  ) {}

  async listOrganizations(query: { search?: string; page?: number; pageSize?: number }) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.OrganizationWhereInput = query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { slug: { contains: query.search, mode: 'insensitive' } },
            { owner: { email: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {};

    const [organizations, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          subscription: { include: { plan: { select: { code: true, name: true } } } },
          _count: { select: { memberships: true, orders: true, apiKeys: true } },
        },
      }),
      this.prisma.organization.count({ where }),
    ]);

    return paginated(
      organizations.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        status: org.status,
        createdAt: org.createdAt,
        owner: org.owner,
        plan: org.subscription?.plan.code ?? null,
        subscriptionStatus: org.subscription?.status ?? null,
        currentPeriodEnd: org.subscription?.currentPeriodEnd ?? null,
        counts: org._count,
      })),
      total,
      page,
      pageSize,
    );
  }

  async getOrganization(orgId: string) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        subscription: { include: { plan: true } },
        quotaOverride: true,
        memberships: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
        _count: { select: { orders: true, apiKeys: true, playerChecks: true } },
      },
    });
    if (!organization) throw AppError.notFound('Organization', orgId);
    return organization;
  }

  async changeSubscription(orgId: string, actorUserId: string, input: AdminSubscriptionInput) {
    return this.subscriptions.adminChange(orgId, actorUserId, input);
  }

  private async requireOrg(orgId: string): Promise<void> {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } });
    if (!org) throw AppError.notFound('Organization', orgId);
  }

  createInvitation(actorUserId: string, input: CreateInvitationInput) {
    return this.invitations.create(input, actorUserId);
  }

  listInvitations(query: { page?: number; pageSize?: number }) {
    return this.invitations.list(query);
  }

  revokeInvitation(id: string, actorUserId: string) {
    return this.invitations.revoke(id, actorUserId);
  }

  listWaitlist(query: { status?: WaitlistStatus; page?: number; pageSize?: number }) {
    return this.invitations.listWaitlist(query);
  }

  approveWaitlist(id: string, actorUserId: string, input: { expiresInDays?: number; note?: string }) {
    return this.invitations.approveWaitlist(id, actorUserId, input);
  }

  rejectWaitlist(id: string, actorUserId: string, note?: string) {
    return this.invitations.rejectWaitlist(id, actorUserId, note);
  }

  deleteWaitlist(id: string, actorUserId: string) {
    return this.invitations.deleteWaitlist(id, actorUserId);
  }

  async setOrganizationCohort(orgId: string, actorUserId: string, cohort: Cohort) {
    await this.requireOrg(orgId);
    const organization = await this.prisma.organization.update({ where: { id: orgId }, data: { cohort } });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'admin.cohort_updated',
      targetType: 'organization',
      targetId: orgId,
      metadata: { cohort },
    });
    return { id: organization.id, cohort: organization.cohort };
  }

  async organizationWallet(orgId: string) {
    await this.requireOrg(orgId);
    return this.wallet.summary(orgId);
  }

  async organizationWalletEntries(orgId: string, query: { page?: number; pageSize?: number }) {
    await this.requireOrg(orgId);
    return this.wallet.entries(orgId, query);
  }

  async organizationWalletDeposits(orgId: string, query: { page?: number; pageSize?: number }) {
    await this.requireOrg(orgId);
    return this.wallet.deposits(orgId, query);
  }

  async depositWallet(orgId: string, actorUserId: string, input: WalletDepositInput) {
    await this.requireOrg(orgId);
    const result = await this.wallet.deposit(orgId, input, actorUserId);
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'wallet.deposit',
      targetType: 'organization',
      targetId: orgId,
      metadata: {
        reference: input.reference,
        originalAmount: input.amount,
        originalCurrency: input.currency.toUpperCase(),
        rate: input.rate,
        amountUsd: result.deposit.amountUsd,
      },
    });
    return result;
  }

  async adjustWallet(orgId: string, actorUserId: string, input: WalletAdjustmentInput) {
    await this.requireOrg(orgId);
    const result = await this.wallet.adjust(orgId, input, actorUserId);
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'wallet.adjustment',
      targetType: 'organization',
      targetId: orgId,
      metadata: { amount: result.entry.amount, note: input.note },
    });
    return result;
  }

  /** Internal liability (sum of every wallet) plus the up-to-date upstream reseller balance. */
  async walletTotals() {
    const [internal, upstream] = await Promise.all([
      this.wallet.totals(),
      this.registry.account().catch(() => null),
    ]);
    return { internal, upstream };
  }

  /** Orders flagged RECONCILE_REQUIRED across every organization, newest first. */
  async listReconcileOrders(query: { page?: number; pageSize?: number } = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.OrderWhereInput = { failureCode: 'RECONCILE_REQUIRED' };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        skip,
        take,
        orderBy: { updatedAt: 'desc' },
        include: { organization: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.order.count({ where }),
    ]);
    return paginated(rows.map((order) => this.serializeOrder(order)), total, page, pageSize);
  }

  async resolveOrder(orderId: string, actorUserId: string, input: { resolution: 'SUCCESS' | 'FAILED'; reason: string }) {
    const order = await this.execution.resolve(orderId, input.resolution, input.reason, actorUserId);
    return this.serializeOrder(order);
  }

  private serializeOrder<
    T extends {
      costPrice: Prisma.Decimal;
      salePrice: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      totalPrice: Prisma.Decimal;
    },
  >(order: T) {
    return {
      ...order,
      costPrice: order.costPrice.toString(),
      salePrice: order.salePrice.toString(),
      unitPrice: order.unitPrice.toString(),
      totalPrice: order.totalPrice.toString(),
    };
  }

  async setQuotaOverride(
    orgId: string,
    actorUserId: string,
    input: {
      dailyPlayerChecks?: number | null;
      dailyTopups?: number | null;
      maxApiKeys?: number | null;
      maxGames?: number | null;
      note?: string | null;
    },
  ) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } });
    if (!org) throw AppError.notFound('Organization', orgId);

    const override = await this.prisma.quotaOverride.upsert({
      where: { orgId },
      create: {
        orgId,
        dailyPlayerChecks: input.dailyPlayerChecks ?? null,
        dailyTopups: input.dailyTopups ?? null,
        maxApiKeys: input.maxApiKeys ?? null,
        maxGames: input.maxGames ?? null,
        note: input.note ?? null,
        updatedById: actorUserId,
      },
      update: {
        dailyPlayerChecks: input.dailyPlayerChecks,
        dailyTopups: input.dailyTopups,
        maxApiKeys: input.maxApiKeys,
        maxGames: input.maxGames,
        note: input.note,
        updatedById: actorUserId,
      },
    });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'admin.quota_override_updated',
      targetType: 'organization',
      targetId: orgId,
      metadata: { ...input },
    });
    this.entitlementsCache.invalidate(orgId);
    return override;
  }

  async listAuditLogs(query: {
    orgId?: string;
    action?: string;
    actorUserId?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.AuditLogWhereInput = {
      ...(query.orgId ? { orgId: query.orgId } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    };
    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: { actorUser: { select: { id: true, name: true, email: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return paginated(logs, total, page, pageSize);
  }

  async listProviders() {
    return this.prisma.upstreamProvider.findMany({ orderBy: [{ kind: 'asc' }, { priority: 'asc' }] });
  }

  async updateProvider(
    code: string,
    actorUserId: string,
    input: { enabled?: boolean; priority?: number; name?: string },
  ) {
    const existing = await this.prisma.upstreamProvider.findUnique({ where: { code } });
    if (!existing) throw AppError.notFound('Provider', code);
    const provider = await this.prisma.upstreamProvider.update({
      where: { code },
      data: {
        enabled: input.enabled,
        priority: input.priority,
        name: input.name,
      },
    });
    await this.registry.refresh();
    await this.audit.record({
      actorUserId,
      action: 'admin.provider_updated',
      targetType: 'upstream_provider',
      targetId: provider.id,
      metadata: { code, ...input },
    });
    return provider;
  }

  async createProvider(
    actorUserId: string,
    input: { code: string; name: string; kind: UpstreamKind; enabled?: boolean; priority?: number },
  ) {
    let provider: UpstreamProvider;
    try {
      provider = await this.prisma.upstreamProvider.create({
        data: {
          code: input.code.toUpperCase(),
          name: input.name,
          kind: input.kind,
          enabled: input.enabled ?? true,
          priority: input.priority ?? 100,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This provider code already exists');
      }
      throw error;
    }
    await this.registry.refresh();
    await this.audit.record({
      actorUserId,
      action: 'admin.provider_created',
      targetType: 'upstream_provider',
      targetId: provider.id,
    });
    return provider;
  }

  async stats() {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [organizations, activeSubscriptions, planDistribution, ordersByStatus, volumeByCurrency, recentOrders] =
      await Promise.all([
        this.prisma.organization.count(),
        this.prisma.subscription.count({ where: { status: { in: ['ACTIVE', 'TRIALING'] } } }),
        this.prisma.subscription.groupBy({ by: ['planId'], _count: { _all: true } }),
        this.prisma.order.groupBy({
          by: ['status'],
          where: { createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.order.groupBy({
          by: ['currency'],
          where: { createdAt: { gte: since }, status: 'SUCCESS' },
          _sum: { totalPrice: true },
        }),
        this.prisma.order.count({ where: { createdAt: { gte: since } } }),
      ]);

    const plans = await this.prisma.plan.findMany({ select: { id: true, code: true } });
    const planCodes = new Map(plans.map((plan) => [plan.id, plan.code]));

    return {
      organizations,
      activeSubscriptions,
      plans: planDistribution.map((row) => ({
        plan: planCodes.get(row.planId) ?? row.planId,
        count: row._count._all,
      })),
      ordersLast30d: {
        total: recentOrders,
        byStatus: Object.fromEntries(ordersByStatus.map((row) => [row.status, row._count._all])),
        // Amounts are never summed across currencies.
        volumeByCurrency: Object.fromEntries(
          volumeByCurrency.map((row) => [
            row.currency,
            row._sum.totalPrice ? Number(row._sum.totalPrice) : 0,
          ]),
        ),
      },
    };
  }

  async syncCatalog(actorUserId: string) {
    const result = await this.catalog.sync();
    await this.audit.record({
      actorUserId,
      action: 'admin.catalog_synced',
      targetType: 'catalog',
      metadata: result,
    });
    return result;
  }
}
