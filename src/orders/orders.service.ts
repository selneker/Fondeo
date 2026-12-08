import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Order, OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { GamesService } from '../catalog/games.service';
import { CatalogService } from '../catalog/catalog.service';
import { PlayerVerificationService } from '../player-verification/player-verification.service';
import { QuotasService, QuotaState } from '../quotas/quotas.service';
import { ProviderRegistry } from '../integrations/provider-registry';
import { AuditService } from '../audit/audit.module';
import { QueuePort } from '../queue/queue.port';
import { InjectQueue } from '../queue/queue.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';
import { AuthContext } from '../auth/auth-context';

export interface CreateOrderInput {
  gameCode: string;
  productExternalId: string;
  playerId: string;
  /** Zone/server id required by some games (Mobile Legends). */
  server?: string;
  quantity?: number;
  idempotencyKey?: string;
  metadata?: Prisma.InputJsonValue;
}

export interface OrderListQuery {
  status?: OrderStatus;
  gameCode?: string;
  playerId?: string;
  search?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface CreateOrderResult {
  order: Order;
  replayed: boolean;
  quota?: QuotaState;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly games: GamesService,
    private readonly catalog: CatalogService,
    private readonly playerVerification: PlayerVerificationService,
    private readonly quotas: QuotasService,
    private readonly registry: ProviderRegistry,
    private readonly audit: AuditService,
    @InjectQueue() private readonly queue: QueuePort,
  ) {}

  async create(orgId: string, auth: AuthContext, input: CreateOrderInput): Promise<CreateOrderResult> {
    const idempotencyKey = input.idempotencyKey?.trim() || `auto:${randomUUID()}`;
    const gameCode = input.gameCode.trim().toUpperCase();
    const quantity = input.quantity ?? 1;

    // Fast path: a retried request returns the already-created order. A reused key
    // with a different body must fail loudly instead of silently replaying the old order.
    const existing = await this.prisma.order.findUnique({
      where: { orgId_idempotencyKey: { orgId, idempotencyKey } },
    });
    if (existing) {
      return {
        order: this.assertReplayMatches(existing, gameCode, input.productExternalId, input.playerId, quantity, input.server),
        replayed: true,
      };
    }

    const entitlements = await this.entitlements.get(orgId);
    if (!entitlements.writeAccess) {
      throw new AppError(ERROR_CODES.SUBSCRIPTION_REQUIRED, 'Your subscription is inactive');
    }

    await this.games.assertGameAllowed(orgId, gameCode, entitlements);
    const product = await this.catalog.findProduct(gameCode, input.productExternalId);
    if (quantity < product.minQuantity || quantity > product.maxQuantity) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Quantity is out of range for this product', {
        details: { min: product.minQuantity, max: product.maxQuantity, requested: quantity },
      });
    }

    // Player validation before spending anything.
    let nickname: string | undefined;
    if (entitlements.nameVerification) {
      const player = await this.playerVerification.resolve(
        orgId,
        auth,
        { gameCode, playerId: input.playerId, server: input.server },
        { consumeQuota: false, requireFound: true },
      );
      nickname = player.nickname ?? undefined;
    }

    // The upstream requires the zone at execution time; metadata survives the order row.
    const metadata = {
      ...(typeof input.metadata === 'object' && input.metadata !== null && !Array.isArray(input.metadata)
        ? input.metadata
        : {}),
      ...(input.server ? { server: input.server } : {}),
    };

    const upstream = this.registry.topupCandidates()[0]?.code ?? 'SHOP2TOPUP';
    const unitPrice = product.price;
    const totalPrice = unitPrice.mul(quantity);

    let created: { order: Order; quota: QuotaState };
    try {
      // Quota and order are written in one transaction: a duplicate key or any failure
      // rolls the quota unit back, so a retry never burns a second unit.
      created = await this.prisma.$transaction(async (tx) => {
        const quota = await this.quotas.consume(orgId, 'TOPUP', entitlements.limits.dailyTopups, {
          client: tx,
        });
        const order = await tx.order.create({
          data: {
            orgId,
            createdById: auth.kind === 'session' ? auth.userId : undefined,
            apiKeyId: auth.kind === 'api_key' ? auth.apiKeyId : undefined,
            source: auth.kind === 'api_key' ? 'API' : 'PANEL',
            idempotencyKey,
            upstream,
            gameCode,
            productExternalId: product.externalId,
            playerId: input.playerId,
            playerNickname: nickname,
            quantity,
            unitPrice,
            totalPrice,
            currency: product.currency,
            metadata: Object.keys(metadata).length > 0 ? (metadata as Prisma.InputJsonValue) : undefined,
          },
        });
        return { order, quota };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await this.prisma.order.findUnique({
          where: { orgId_idempotencyKey: { orgId, idempotencyKey } },
        });
        if (raced) {
          return {
            order: this.assertReplayMatches(raced, gameCode, input.productExternalId, input.playerId, quantity, input.server),
            replayed: true,
          };
        }
      }
      throw error;
    }

    const { order, quota } = created;
    await this.queue.add('order.execute', { orderId: order.id });
    await this.audit.record({
      orgId,
      actorUserId: auth.kind === 'session' ? auth.userId : undefined,
      actorApiKeyId: auth.kind === 'api_key' ? auth.apiKeyId : undefined,
      action: 'order.created',
      targetType: 'order',
      targetId: order.id,
      metadata: {
        gameCode,
        productExternalId: product.externalId,
        playerId: input.playerId,
        quantity,
        source: order.source,
      },
    });

    return { order, replayed: false, quota };
  }

  async list(orgId: string, query: OrderListQuery) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.OrderWhereInput = {
      orgId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.gameCode ? { gameCode: query.gameCode.toUpperCase() } : {}),
      ...(query.playerId ? { playerId: query.playerId } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { id: query.search },
              { playerId: { contains: query.search, mode: 'insensitive' as const } },
              { playerNickname: { contains: query.search, mode: 'insensitive' as const } },
              { upstreamOrderId: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          createdBy: { select: { id: true, name: true } },
          apiKey: { select: { id: true, prefix: true, name: true } },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    return paginated(orders.map((order) => this.serialize(order)), total, page, pageSize);
  }

  async get(orgId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, orgId },
      include: {
        createdBy: { select: { id: true, name: true } },
        apiKey: { select: { id: true, prefix: true, name: true } },
      },
    });
    if (!order) throw AppError.notFound('Order', orderId);
    return this.serialize(order);
  }

  async retry(orgId: string, orderId: string, auth: AuthContext): Promise<Order> {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, orgId } });
    if (!order) throw AppError.notFound('Order', orderId);
    if (order.status !== 'FAILED') {
      throw new AppError(ERROR_CODES.ORDER_NOT_RETRYABLE, 'Only failed orders can be retried', {
        details: { status: order.status },
      });
    }

    const updated = await this.prisma.order.update({
      where: { id: order.id },
      data: {
        status: 'PENDING',
        failureCode: null,
        failureMessage: null,
        completedAt: null,
        attempts: 0,
        // Drop the previous attempt's upstream identity so a late webhook cannot
        // settle the new attempt with the old status.
        upstreamOrderId: null,
        pollAttempts: 0,
      },
    });
    await this.queue.add('order.execute', { orderId: updated.id });
    await this.audit.record({
      orgId,
      actorUserId: auth.kind === 'session' ? auth.userId : undefined,
      actorApiKeyId: auth.kind === 'api_key' ? auth.apiKeyId : undefined,
      action: 'order.retried',
      targetType: 'order',
      targetId: updated.id,
    });
    return updated;
  }

  private assertReplayMatches(
    existing: Order,
    gameCode: string,
    productExternalId: string,
    playerId: string,
    quantity: number,
    server: string | undefined,
  ): Order {
    // Every delivery field must match: replaying a request with a corrected zone
    // must fail loudly instead of silently returning the order sent to the old zone.
    if (
      existing.gameCode !== gameCode ||
      existing.productExternalId !== productExternalId ||
      existing.playerId !== playerId ||
      existing.quantity !== quantity ||
      this.serverOf(existing) !== (server?.trim() || undefined)
    ) {
      throw new AppError(
        ERROR_CODES.IDEMPOTENCY_CONFLICT,
        'This idempotency key was already used for a different request',
      );
    }
    return existing;
  }

  /** Server/zone stored in the order metadata (required by some games). */
  private serverOf(order: Order): string | undefined {
    const metadata = order.metadata;
    if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
    const value = (metadata as Record<string, unknown>).server;
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private serialize(
    order: Order & {
      createdBy?: { id: string; name: string } | null;
      apiKey?: { id: string; prefix: string; name: string } | null;
    },
  ) {
    return {
      ...order,
      unitPrice: order.unitPrice.toString(),
      totalPrice: order.totalPrice.toString(),
    };
  }
}
