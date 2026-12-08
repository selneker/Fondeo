import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Order, OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { ProviderRegistry } from '../integrations/provider-registry';
import { QueuePort } from '../queue/queue.port';
import { InjectQueue } from '../queue/queue.module';
import { AuditService } from '../audit/audit.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { UpstreamError } from '../integrations/types';
import { AppError, ERROR_CODES } from '../common/errors';
import { uuidFromSeed } from '../common/utils';

const POLL_DELAY_MS = 30_000;
const MAX_POLLS = 120;
/** Marks an order that needs a human to reconcile it (never auto-retried). */
const RECONCILE_FLAG = 'RECONCILE_REQUIRED';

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
  FAILED: ['PENDING'],
  REFUNDED: [],
  CANCELED: [],
};

@Injectable()
export class OrderExecutionService implements OnModuleInit {
  private readonly logger = new Logger(OrderExecutionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
    private readonly audit: AuditService,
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
        expectedUnitPrice: order.unitPrice.toFixed(2),
      });

      if (result.status === 'success') {
        await this.finish(order, 'SUCCESS', provider, result.upstreamOrderId, result.failureCode, result.failureMessage);
      } else if (result.status === 'failed') {
        await this.finish(order, 'FAILED', provider, result.upstreamOrderId, result.failureCode, result.failureMessage);
      } else {
        // Record the upstream id only while the order is still PROCESSING: if a
        // webhook already settled it, this write affects zero rows and we must
        // not touch upstreamOrderId or schedule a poll.
        const recorded = await this.prisma.order.updateMany({
          where: { id: order.id, status: 'PROCESSING' },
          data: { upstream: provider, upstreamOrderId: result.upstreamOrderId },
        });
        if (recorded.count > 0) {
          await this.queue.add('order.poll', { orderId: order.id }, { delayMs: POLL_DELAY_MS, jobId: `order.poll:${order.id}:1` });
        }
      }
    } catch (error) {
      await this.onExecutionError(order, attempt, error);
    }
  }

  /** Polls the upstream as a fallback when no webhook is delivered. */
  async poll(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || !order.upstreamOrderId || order.status !== 'PROCESSING') return;

    const polls = order.pollAttempts + 1;
    if (polls > MAX_POLLS) {
      const failureMessage = `Upstream did not settle after ${MAX_POLLS} polls`;
      const timedOut = await this.transition(order.id, 'PROCESSING', 'FAILED', {
        failureCode: 'POLL_TIMEOUT',
        failureMessage,
        completedAt: new Date(),
      });
      if (!timedOut) return; // a webhook settled the order while we were polling
      await this.audit.record({
        orgId: order.orgId,
        action: 'order.failed',
        targetType: 'order',
        targetId: order.id,
        metadata: { failureCode: 'POLL_TIMEOUT', polls: MAX_POLLS },
      });
      this.logger.error(`Order ${order.id} failed after ${MAX_POLLS} polls, manual retry required`);
      return;
    }
    // CAS on pollAttempts: two workers polling the same order must not both advance the
    // counter (which could mark the order FAILED while the upstream had in fact settled).
    const claimedPoll = await this.prisma.order.updateMany({
      where: { id: order.id, status: 'PROCESSING', pollAttempts: order.pollAttempts },
      data: { pollAttempts: polls },
    });
    if (claimedPoll.count === 0) return;

    try {
      const result = await this.registry.getStatus(order.upstream, order.upstreamOrderId);
      if (result.status === 'success') {
        await this.finish(order, 'SUCCESS', order.upstream, order.upstreamOrderId, undefined, undefined);
      } else if (result.status === 'failed') {
        await this.finish(order, 'FAILED', order.upstream, order.upstreamOrderId, result.failureCode, result.failureMessage);
      } else {
        await this.queue.add('order.poll', { orderId: order.id }, { delayMs: POLL_DELAY_MS, jobId: `order.poll:${order.id}:${polls + 1}` });
      }
    } catch (error) {
      this.logger.warn(
        `Polling order ${order.id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.queue.add('order.poll', { orderId: order.id }, { delayMs: POLL_DELAY_MS, jobId: `order.poll:${order.id}:${polls + 1}` });
    }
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
      select: { id: true, orgId: true, status: true, upstreamOrderId: true, attempts: true },
      take: 100,
    });

    for (const order of stuck) {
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

  private async flagForReconcile(
    orderId: string,
    orgId: string,
    reason: string,
    fromStatus: 'PENDING' | 'PROCESSING',
  ): Promise<void> {
    const flagged = await this.prisma.order.updateMany({
      where: { id: orderId, status: fromStatus, failureCode: { not: RECONCILE_FLAG } },
      data: {
        // Keep the order PROCESSING, never FAILED: the wallet refunds on a definitive
        // failure (FAILED/REFUNDED), so a reconcile-required order must stay out of it.
        status: 'PROCESSING',
        failureCode: RECONCILE_FLAG,
        failureMessage: 'Automatic recovery is unsafe; manual reconciliation required',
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
    const failed = await this.transition(order.id, 'PROCESSING', 'FAILED', {
      failureCode,
      failureMessage: message.slice(0, 500),
      completedAt: new Date(),
    });
    if (!failed) return;
    await this.audit.record({
      orgId: order.orgId,
      action: 'order.failed',
      targetType: 'order',
      targetId: order.id,
      metadata: { failureCode, attempts: attempt },
    });
    this.logger.error(`Order ${order.id} failed permanently after ${attempt} attempts: ${message}`);
  }

  private async finish(
    order: Order,
    status: 'SUCCESS' | 'FAILED',
    provider: string,
    upstreamOrderId: string,
    failureCode?: string,
    failureMessage?: string,
  ): Promise<void> {
    const settled = await this.transition(order.id, 'PROCESSING', status, {
      upstream: provider,
      upstreamOrderId,
      failureCode: failureCode?.slice(0, 100),
      failureMessage: failureMessage?.slice(0, 500),
      completedAt: new Date(),
    });
    if (!settled) {
      // Lost the race: a webhook or another worker already settled this order.
      this.logger.warn(`Order ${order.id} was already settled; ignoring ${status} from ${provider}`);
      return;
    }
    await this.audit.record({
      orgId: order.orgId,
      action: status === 'SUCCESS' ? 'order.succeeded' : 'order.failed',
      targetType: 'order',
      targetId: order.id,
      metadata: { provider, upstreamOrderId, failureCode },
    });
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
    status: 'success' | 'failed' | 'pending';
    failureCode?: string;
    failureMessage?: string;
  }): Promise<Order | null> {
    const order = await this.prisma.order.findFirst({
      where: { upstream: input.provider, upstreamOrderId: input.upstreamOrderId },
    });
    if (!order) return null;
    // Only a PROCESSING order can be settled; anything else is already final.
    if (order.status !== 'PROCESSING') return order;

    if (input.status === 'pending') return order; // already PROCESSING: nothing to change
    if (input.status === 'success') {
      await this.finish(order, 'SUCCESS', input.provider, input.upstreamOrderId);
    } else {
      await this.finish(order, 'FAILED', input.provider, input.upstreamOrderId, input.failureCode, input.failureMessage);
    }
    return this.prisma.order.findUnique({ where: { id: order.id } });
  }

  async requireSettled(orderId: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw AppError.notFound('Order', orderId);
    return order;
  }
}
