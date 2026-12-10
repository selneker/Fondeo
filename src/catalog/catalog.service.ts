import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { ProviderRegistry } from '../integrations/provider-registry';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';

export interface ProductQuery {
  gameCode?: string;
  search?: string;
  available?: boolean;
  page?: number;
  pageSize?: number;
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async listProducts(allowedGames: Map<string, { name: string }>, query: ProductQuery) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const gameCodes = [...allowedGames.keys()];
    const where: Prisma.ProductWhereInput = {
      available: query.available ?? true,
      gameCode: query.gameCode ? query.gameCode.toUpperCase() : { in: gameCodes },
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' as const } },
              { externalId: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    if (query.gameCode && !allowedGames.has(query.gameCode.toUpperCase())) {
      return paginated([], 0, page, pageSize);
    }

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ gameCode: 'asc' }, { price: 'asc' }],
        skip,
        take,
        include: { game: { select: { name: true } } },
      }),
      this.prisma.product.count({ where }),
    ]);

    return paginated(
      products.map((product) => ({
        id: product.id,
        upstream: product.upstream,
        externalId: product.externalId,
        gameCode: product.gameCode,
        gameName: product.game.name,
        name: product.name,
        description: product.description,
        currency: product.currency,
        price: product.price.toString(),
        minQuantity: product.minQuantity,
        // Advertise the cap the order endpoint actually enforces, so the panel never
        // offers a quantity that would be rejected at checkout (ORDER_MAX_QUANTITY).
        maxQuantity: Math.min(product.maxQuantity, this.config.orderMaxQuantity),
        available: product.available,
      })),
      total,
      page,
      pageSize,
    );
  }

  /** Pulls the upstream catalog, refreshes products and auto-creates missing games. */
  async sync(): Promise<{ products: number; games: number }> {
    const upstreamProducts = await this.registry.listProducts();
    if (upstreamProducts.length === 0) {
      return { products: 0, games: 0 };
    }

    const gameCodes = [...new Set(upstreamProducts.map((product) => product.gameCode))];
    const operations: Prisma.PrismaPromise<unknown>[] = [];

    for (const code of gameCodes) {
      operations.push(
        this.prisma.game.upsert({
          where: { code },
          create: { code, name: this.prettifyGameName(code) },
          update: {},
        }),
      );
    }

    for (const product of upstreamProducts) {
      operations.push(
        this.prisma.product.upsert({
          where: { upstream_externalId: { upstream: product.upstream, externalId: product.externalId } },
          create: {
            upstream: product.upstream,
            externalId: product.externalId,
            gameCode: product.gameCode,
            name: product.name,
            description: product.description,
            currency: product.currency,
            price: new Prisma.Decimal(product.price),
            minQuantity: product.minQuantity,
            maxQuantity: product.maxQuantity,
            available: product.available,
            raw: product.raw as Prisma.InputJsonValue | undefined,
            syncedAt: new Date(),
          },
          update: {
            gameCode: product.gameCode,
            name: product.name,
            description: product.description,
            currency: product.currency,
            price: new Prisma.Decimal(product.price),
            minQuantity: product.minQuantity,
            maxQuantity: product.maxQuantity,
            available: product.available,
            raw: product.raw as Prisma.InputJsonValue | undefined,
            syncedAt: new Date(),
          },
        }),
      );
    }

    const byUpstream = new Map<string, string[]>();
    for (const product of upstreamProducts) {
      const upstream = product.upstream;
      const ids = byUpstream.get(upstream) ?? [];
      ids.push(product.externalId);
      byUpstream.set(upstream, ids);
    }
    // Deactivate the stale products of each upstream present in this sync, not only the
    // first one: with two providers, the second provider's removed items stayed available.
    for (const [upstream, externalIds] of byUpstream) {
      operations.push(
        this.prisma.product.updateMany({
          where: { upstream, externalId: { notIn: externalIds } },
          data: { available: false },
        }),
      );
    }

    // shortcut: one transaction for the whole catalog; chunk it if a provider ever
    // returns thousands of products (long transaction / statement timeout).
    await this.prisma.$transaction(operations);

    return { products: upstreamProducts.length, games: gameCodes.length };
  }

  async findProduct(gameCode: string, externalId: string) {
    const product = await this.prisma.product.findFirst({
      where: { gameCode: gameCode.toUpperCase(), externalId, available: true },
      orderBy: { syncedAt: 'desc' },
    });
    if (!product) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Product not found or unavailable', {
        details: { gameCode, externalId },
      });
    }
    return product;
  }

  private prettifyGameName(code: string): string {
    return code
      .toLowerCase()
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
}
