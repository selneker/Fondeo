import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Order, OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { ProviderRegistry } from '../integrations/provider-registry';
import { QueuePort } from '../queue/queue.port';
import { InjectQueue } from '../queue/queue.module';
import { AuditService } from '../audit/audit.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { UpstreamError, type TopupStatus } from '../integrations/types';
import { WalletService } from '../wallet/wallet.service';
import { QuotasService } from '../quotas/quotas.service';
import { AppError, ERROR_CODES } from '../common/errors';
import { uuidFromSeed } from '../common/utils';

const POLL_DELAY_MS = 30_000;
/** Marks an order that needs a human to reconcile it (never auto-settled, never auto-refunded). */
export const RECONCILE_FLAG = 'RECONCILE_REQUIRED';

/**
 * Allowed order status transitions. Every status write is conditioned on the
 * order still being in the expected `from` state, so a webhook or a second
 * worker can never overwrite a settlement that already happened.
 * SUCCESS -> REFUNDED exists in the model but is reserved to the wallet.
 */
const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['PROCESSING', 'FAILED'],
  PROCESSING: ['SUCCESS', 'FAILED', 'PENDING'],
  SUCCESS: ['REFUNDED'],
  FAILED: [],
  REFUNDED: [],
  CANCELED: [],
};

interface UpstreamOutcome {
  status: TopupStatus;
  upstreamOrderId: string;
  failureCode?: string;
  failureMessage?: string;
}

@Injectable()
export class OrderExecutionService implements OnModuleInit {
  private readonly logger = new Logger(OrderExecutionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
    private readonly quotas: QuotasService,
    @InjectQueue() private readonly queue: QueuePort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.queue.process('order.execute', async (payload) => {
      const orderId = typeof payload.orderId === 'string' ? payload.orderId : undefined;
      if (orderId) await this.execute(orderId);
    });
    this.queue.process('order.poll', async (payload) => {
      const orderId = typeof payload.orderId === 'string' ? payload.orderId : undefined;
      if (orderId) await this.poll(orderId);
    });
    this.queue.process('order.reconcile', async () => {
      await this.reconcileStuckOrders();
    });
    // Recovers orders stranded by a crash or a lost job.
    this.queue.schedule('order.reconcile', this.reconcileIntervalMs());
  }

  /** Claims and executes a pending order. Safe to call concurrently. */
  async execute(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== 'PENDING') return;

    // Claim: PENDING -> PROCESSING, conditional so a single worker wins.
    const claimed = await this.transition(orderId, 'PENDING', 'PROCESSING', { attempts: { increment: 1 } });
    if (!claimed) return; // another worker won the claim

    const attempt = order.attempts + 1;
    try {
      const { provider, result } = await this.registry.createTopup({
        orderId: order.id,
        gameCode: order.gameCode,
        productExternalId: order.productExternalId,
        playerId: order.playerId,
        server: this.serverOf(order),
        quantity: order.quantity,
        // Deterministic UUID: Shop2Topup reuses order_id as its idempotency key, so a
        // retry after a timeout must send the same value or it charges twice.
        idempotencyKey: uuidFromSeed(`fondeo:order:${order.id}`),
        // Guard on what the upstream charges us, not on the reseller price.
        expectedUnitPrice: order.costPrice.toFixed(2),
      });

      await this.applyOutcome(order, provider, result);
    } catch (error) {
      await this.onExecutionError(order, attempt, error);
    }
  }

  /** Polls the upstream as a fallback when no webhook is delivered. */
  async poll(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || !order.upstreamOrderId || order.status !== 'PROCESSING') return;
    // A flagged order waits for a human: polling it would only re-read the same state.
    if (order.failureCode === RECONCILE_FLAG) return;

    // Past the provider's own window (expiry + margin) with no terminal state, the
    // order is handed to manual review and never refunded automatically.
    if (Date.now() > this.deadlineOf(order)) {
      await this.flagForReconcile(order.id, order.orgId, 'provider_timeout', 'PROCESSING');
      return;
    }

    const polls = order.pollAttempts + 1;
    // CAS on pollAttempts: two workers polling the same order must not both advance the
    // counter (which could settle the order from a stale read).
    const claimedPoll = await this.prisma.order.updateMany({
      where: { id: order.id, status: 'PROCESSING', pollAttempts: order.pollAttempts },
      data: { pollAttempts: polls },
    });
    if (claimedPoll.count === 0) return;

    try {
      const result = await this.registry.getStatus(order.upstream, order.upstreamOrderId);
      if (result.status === 'pending') {
        await this.queue.add('order.poll', { orderId: order.id }, { delayMs: POLL_DELAY_MS, jobId: `order.poll:${order.id}:${polls + 1}` });
        return;
      }
      await this.applyOutcome(order, order.upstream, result);
    } catch (error) {
      this.logger.warn(
        `Polling order ${order.id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.queue.add('order.poll', { orderId: order.id }, { delayMs: POLL_DELAY_MS, jobId: `order.poll:${order.id}:${polls + 1}` });
    }
  }

  /** Applies a provider outcome to a PROCESSING order. */
  private async applyOutcome(order: Order, provider: string, result: UpstreamOutcome): Promise<void> {
    if (result.status === 'success') {
      await this.settleSuccess(order, provider, result.upstreamOrderId);
      return;
    }
    if (result.status === 'failed') {
      // A definitive failure: fail the order and refund the reseller exactly once.
      await this.failAndRefund(order, provider, result.upstreamOrderId, result.failureCode, result.failureMessage);
      return;
    }
    if (result.status === 'refunded') {
      // The upstream already refunded our wallet: a terminal state, so the reseller
      // is credited automatically (cahier §5).
      await this.failAndRefund(
        order,
        provider,
        result.upstreamOrderId,
        result.failureCode ?? 'REFUNDED',
        result.failureMessage ?? 'Order refunded by the upstream',
      );
      return;
    }
    if (result.status === 'partial') {
      // Keep the upstream id for the human review, then flag without crediting anything.
      await this.prisma.order.updateMany({
        where: { id: order.id, status: 'PROCESSING' },
        data: { upstream: provider, upstreamOrderId: result.upstreamOrderId },
      });
      await this.flagForReconcile(order.id, order.orgId, 'partial_delivery', 'PROCESSING');
      return;
    }
    // pending: record the upstream id only while still PROCESSING, then poll.
    const recorded = await this.prisma.order.updateMany({
      where: { id: order.id, status: 'PROCESSING' },
      data: { upstream: provider, upstreamOrderId: result.upstreamOrderId },
    });
    if (recorded.count > 0) {
      await this.queue.add('order.poll', { orderId: order.id }, { delayMs: POLL_DELAY_MS, jobId: `order.poll:${order.id}:1` });
    }
  }

  /** PROCESSING -> SUCCESS, no wallet movement. */
  private async settleSuccess(order: Order, provider: string, upstreamOrderId: string): Promise<void> {
    const settled = await this.transition(order.id, 'PROCESSING', 'SUCCESS', {
      upstream: provider,
      upstreamOrderId,
      failureCode: null,
      failureMessage: null,
      completedAt: new Date(),
    });
    if (!settled) {
      this.logger.warn(`Order ${order.id} was already settled; ignoring SUCCESS from ${provider}`);
      return;
    }
    await this.audit.record({
      orgId: order.orgId,
      action: 'order.succeeded',
      targetType: 'order',
      targetId: order.id,
      metadata: { provider, upstreamOrderId },
    });
  }

  /**
   * Definitively fails a PROCESSING order and refunds the reseller once. The status
   * CAS locks the order row, so two concurrent callers (webhook, poll, reconcile)
   * cannot both credit: the loser updates zero rows and skips the refund.
   */
  private async failAndRefund(
    order: Order,
    provider: string,
    upstreamOrderId: string | undefined,
    failureCode?: string,
    failureMessage?: string,
  ): Promise<boolean> {
    const refunded = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: order.id, status: 'PROCESSING' },
        data: {
          status: 'FAILED',
          upstream: provider,
          // Only write a real id: '' would collide with the unique
          // (upstream, upstreamOrderId) index and block the next refund.
          ...(upstreamOrderId ? { upstreamOrderId } : {}),
          failureCode: failureCode?.slice(0, 100),
          failureMessage: failureMessage?.slice(0, 500),
          completedAt: new Date(),
        },
      });
      if (count === 0) return false; // already settled by a webhook or another worker
      // Lock order: order row -> quota -> wallet, same relative order as creation.
      await this.releaseQuota(order, tx);
      await this.creditRefund(order, failureCode, tx);
      return true;
    });

    if (!refunded) {
      this.logger.warn(`Order ${order.id} was already settled; skipping the refund`);
      return false;
    }
    await this.audit.record({
      orgId: order.orgId,
      action: 'order.failed',
      targetType: 'order',
      targetId: order.id,
      metadata: { provider, upstreamOrderId, failureCode, refunded: true },
    });
    return true;
  }

  /** SUCCESS -> REFUNDED when the upstream refunds an order we already settled. */
  private async refundSettledSuccess(order: Order, upstreamOrderId: string): Promise<boolean> {
    const refunded = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: order.id, status: 'SUCCESS' },
        data: {
          status: 'REFUNDED',
          upstreamOrderId,
          failureCode: 'REFUNDED',
          failureMessage: 'Order refunded by the upstream',
          completedAt: order.completedAt ?? new Date(),
        },
      });
      if (count === 0) return false;
      await this.releaseQuota(order, tx);
      await this.creditRefund(order, 'REFUNDED', tx);
      return true;
    });

    if (!refunded) return false;
    await this.audit.record({
      orgId: order.orgId,
      action: 'order.refunded',
      targetType: 'order',
      targetId: order.id,
      metadata: { upstreamOrderId },
    });
    return true;
  }

  /** One REFUND_CREDIT per order: the entry unique key replays instead of crediting twice. */
  private async creditRefund(order: Order, note: string | undefined, tx: Prisma.TransactionClient): Promise<void> {
    await this.wallet.credit(order.orgId, {
      type: 'REFUND_CREDIT',
      amount: order.totalPrice,
      refType: 'order',
      refId: order.id,
      currency: order.currency,
      note: note?.slice(0, 200),
      client: tx,
    });
  }

  private async releaseQuota(order: Order, tx: Prisma.TransactionClient): Promise<void> {
    if (!order.quotaDay) return; // legacy order: nothing was tracked to release
    await this.quotas.release(order.orgId, 'TOPUP', order.quotaDay.toISOString().slice(0, 10), tx);
    await tx.order.updateMany({ where: { id: order.id, quotaReleasedAt: null }, data: { quotaReleasedAt: new Date() } });
  }

  /**
   * Recovers orders stranded in PENDING or PROCESSING (crash, lost job, broken
   * poll chain). Never re-sends a top-up whose first send may have succeeded:
   * an order without an upstream id, or a PENDING order that already consumed
   * an attempt, is flagged for manual reconciliation instead.
   */
  async reconcileStuckOrders(): Promise<void> {
    const staleBefore = new Date(Date.now() - this.config.orderStuckMinutes * 60_000);
    const bucket = Math.floor(Date.now() / this.reconcileIntervalMs());
    const stuck = await this.prisma.order.findMany({
      where: {
        OR: [
          { status: 'PROCESSING', updatedAt: { lt: staleBefore } },
          { status: 'PENDING', updatedAt: { lt: staleBefore } },
        ],
      },
      select: { id: true, orgId: true, status: true, upstreamOrderId: true, attempts: true, failureCode: true },
      take: 100,
    });

    for (const order of stuck) {
      if (order.failureCode === RECONCILE_FLAG) continue; // already waiting for a human
      if (order.status === 'PROCESSING') {
        if (order.upstreamOrderId) {
          // Reading the upstream status is safe; the poll CAS discards extra polls.
          await this.queue.add(
            'order.poll',
            { orderId: order.id },
            { jobId: `order.poll:${order.id}:recover:${bucket}` },
          );
        } else {
          // The top-up may have been accepted before the crash: re-sending could
          // charge twice and we have no id to poll. Never automatic.
          await this.flagForReconcile(order.id, order.orgId, 'processing_without_upstream_id', 'PROCESSING');
        }
        continue;
      }
      if (order.attempts === 0) {
        // Never sent upstream: safe to re-run the execution job.
        await this.queue.add(
          'order.execute',
          { orderId: order.id },
          { jobId: `order.execute:${order.id}:recover:${bucket}` },
        );
      } else {
        // A send was already attempted; re-sending could charge twice.
        await this.flagForReconcile(order.id, order.orgId, 'pending_after_attempt', 'PENDING');
      }
    }
  }

  /** Admin decision for a flagged order: mark it succeeded, or fail it with a refund. */
  async resolve(orderId: string, resolution: 'SUCCESS' | 'FAILED', reason: string, actorUserId?: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw AppError.notFound('Order', orderId);
    if (order.status !== 'PROCESSING' || order.failureCode !== RECONCILE_FLAG) {
      throw new AppError(ERROR_CODES.CONFLICT, 'This order is not waiting for reconciliation', {
        details: { status: order.status, failureCode: order.failureCode },
      });
    }

    if (resolution === 'SUCCESS') {
      const { count } = await this.prisma.order.updateMany({
        where: { id: orderId, status: 'PROCESSING', failureCode: RECONCILE_FLAG },
        data: { status: 'SUCCESS', failureCode: null, failureMessage: null, completedAt: new Date() },
      });
      if (count === 0) throw new AppError(ERROR_CODES.CONFLICT, 'This order was already resolved');
    } else {
      const refunded = await this.failAndRefund(order, order.upstream, order.upstreamOrderId ?? undefined, 'RECONCILE_FAILED', reason);
      if (!refunded) throw new AppError(ERROR_CODES.CONFLICT, 'This order was already resolved');
    }

    await this.audit.record({
      orgId: order.orgId,
      actorUserId,
      action: 'admin.order_resolved',
      targetType: 'order',
      targetId: order.id,
      metadata: { resolution, reason: reason.slice(0, 500) },
    });
    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  }

  private async flagForReconcile(
    orderId: string,
    orgId: string,
    reason: string,
    fromStatus: 'PENDING' | 'PROCESSING',
  ): Promise<void> {
    const flagged = await this.prisma.order.updateMany({
      // Explicit null branch: `{ not: X }` excludes NULL rows in SQL three-valued logic.
      where: {
        id: orderId,
        status: fromStatus,
        OR: [{ failureCode: null }, { failureCode: { not: RECONCILE_FLAG } }],
      },
      data: {
        // Keep the order out of FAILED/REFUNDED: the wallet only refunds on those,
        // and a reconcile-required order must never be refunded automatically.
        status: 'PROCESSING',
        failureCode: RECONCILE_FLAG,
        failureMessage: 'Automatic settling is unsafe; manual reconciliation required',
      },
    });
    if (flagged.count === 0) return; // already flagged by a previous sweep
    await this.audit.record({
      orgId,
      action: 'order.reconcile_required',
      targetType: 'order',
      targetId: orderId,
      metadata: { reason },
    });
    this.logger.error(`Order ${orderId} needs manual reconciliation (${reason})`);
  }

  private reconcileIntervalMs(): number {
    return this.config.orderReconcileIntervalMinutes * 60_000;
  }

  /** Provider window + margin after which a still-pending order goes to manual review. */
  private deadlineOf(order: Order): number {
    const minutes = this.config.orderProviderExpiryMinutes + this.config.orderExpiryMarginMinutes;
    return order.createdAt.getTime() + minutes * 60_000;
  }

  /** Server/zone captured at order creation (required by some games). */
  private serverOf(order: Order): string | undefined {
    const metadata = order.metadata;
    if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
    const value = (metadata as Record<string, unknown>).server;
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private async onExecutionError(order: Order, attempt: number, error: unknown): Promise<void> {
    const retryable = error instanceof UpstreamError ? error.retryable : true;
    const message = error instanceof Error ? error.message : String(error);

    if (retryable && attempt < this.config.orderMaxAttempts) {
      const requeued = await this.transition(order.id, 'PROCESSING', 'PENDING', {
        failureCode: 'RETRYING',
        failureMessage: message.slice(0, 500),
      });
      if (!requeued) return; // already settled by a webhook or another worker
      await this.queue.add(
        'order.execute',
        { orderId: order.id },
        { delayMs: Math.min(attempt, 5) * 15_000, jobId: `order.execute:${order.id}:${attempt + 1}` },
      );
      this.logger.warn(`Order ${order.id} failed (attempt ${attempt}), retrying: ${message}`);
      return;
    }

    const failureCode = error instanceof UpstreamError ? error.code : ERROR_CODES.UPSTREAM_ERROR;
    // Definitive failure: refund the reseller (they were debited at creation).
    await this.failAndRefund(order, order.upstream, order.upstreamOrderId ?? undefined, failureCode, message);
  }

  /**
   * Applies a status change only if the order is still in `from`.
   * Returns true when this caller won the race, false when the order was
   * already settled (webhook, poll or another worker).
   */
  private async transition(
    orderId: string,
    from: OrderStatus,
    to: OrderStatus,
    data: Prisma.OrderUpdateManyMutationInput = {},
  ): Promise<boolean> {
    if (!ORDER_TRANSITIONS[from].includes(to)) {
      throw new Error(`Illegal order transition ${from} -> ${to}`);
    }
    const { count } = await this.prisma.order.updateMany({
      where: { id: orderId, status: from },
      data: { ...data, status: to },
    });
    return count > 0;
  }

  async settleFromWebhook(input: {
    upstreamOrderId: string;
    provider: string;
    status: TopupStatus;
    failureCode?: string;
    failureMessage?: string;
  }): Promise<Order | null> {
    const order = await this.prisma.order.findFirst({
      where: { upstream: input.provider, upstreamOrderId: input.upstreamOrderId },
    });
    if (!order) return null;

    // Once flagged, only the admin resolve endpoint may move the order: no automatic
    // refund, ever. Record the upstream state for the human and stop.
    if (order.failureCode === RECONCILE_FLAG) {
      await this.prisma.order.updateMany({
        where: { id: order.id, failureCode: RECONCILE_FLAG },
        data: { failureMessage: `Upstream reports ${input.status}; manual reconciliation required` },
      });
      return this.prisma.order.findUnique({ where: { id: order.id } });
    }

    if (input.status === 'pending') return order;
    if (input.status === 'success') {
      if (order.status === 'PROCESSING') await this.settleSuccess(order, input.provider, input.upstreamOrderId);
    } else if (input.status === 'failed') {
      if (order.status === 'PROCESSING') {
        await this.failAndRefund(order, input.provider, input.upstreamOrderId, input.failureCode, input.failureMessage);
      }
    } else if (input.status === 'refunded') {
      if (order.status === 'PROCESSING') {
        await this.failAndRefund(
          order,
          input.provider,
          input.upstreamOrderId,
          input.failureCode ?? 'REFUNDED',
          input.failureMessage ?? 'Order refunded by the upstream',
        );
      } else if (order.status === 'SUCCESS') {
        await this.refundSettledSuccess(order, input.upstreamOrderId);
      }
    } else if (input.status === 'partial' && order.status === 'PROCESSING') {
      await this.flagForReconcile(order.id, order.orgId, 'partial_delivery', 'PROCESSING');
    }
    return this.prisma.order.findUnique({ where: { id: order.id } });
  }

  async requireSettled(orderId: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw AppError.notFound('Order', orderId);
    return order;
  }
}
