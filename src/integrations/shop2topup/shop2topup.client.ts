import { Injectable } from '@nestjs/common';
import {
  UpstreamNetworkError,
  arrayOf,
  booleanOf,
  fetchJson,
  numberOf,
  recordOf,
  stringOf,
} from '../http';
import {
  CreateTopupInput,
  NormalizedProduct,
  TopupCreationResult,
  TopupProvider,
  TopupStatus,
  TopupStatusResult,
  UpstreamError,
} from '../types';

const PROVIDER = 'SHOP2TOPUP';

/**
 * Shop2Topup reseller API adapter.
 * Contract: https://shop2topup.com/fr/reseller-api/docs
 *   GET  /catalog/categories
 *   GET  /catalog/subcategories?categoryId=
 *   GET  /catalog/subcategory/:itemId/price
 *   POST /orders/create   { order_id (UUID), sub_category_id, quantity, requirements, expected_unit_price }
 *   GET  /orders/:orderId
 * Success responses carry `success: true` plus their payload; failures carry
 * `success: false` and a stable `error.code` (the message is not part of the contract).
 */
@Injectable()
export class Shop2TopupClient implements TopupProvider {
  readonly code = PROVIDER;
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly timeoutMs = 10_000,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async listProducts(): Promise<NormalizedProduct[]> {
    const categories = arrayOf(await this.request('/catalog/categories'), 'categories') ?? [];
    const rows: Array<{ item: Record<string, unknown>; categoryName?: string }> = [];

    for (const rawCategory of categories) {
      const category = recordOf(rawCategory);
      const categoryId = numberOf(category, 'id');
      if (!category || categoryId === undefined) continue;
      const subcategories = arrayOf(
        await this.request(`/catalog/subcategories?categoryId=${categoryId}`),
        'subcategories',
      ) ?? [];
      for (const rawItem of subcategories) {
        const item = recordOf(rawItem);
        if (!item) continue;
        // Voucher products deliver a redeem code, which this platform cannot fulfill.
        if (stringOf(item, 'product_type') === 'voucher') continue;
        rows.push({ item, categoryName: stringOf(category, 'name') ?? stringOf(item, 'category_name') });
      }
    }

    const firstPriced = rows.find(({ item }) => stringOf(item, 'price') !== undefined);
    const currency = await this.currencyFor(firstPriced?.item);
    return rows.flatMap(({ item, categoryName }) => {
      const externalId = stringOf(item, 'item_id', 'id');
      const name = stringOf(item, 'name');
      const price = stringOf(item, 'price');
      const gameCode = gameCodeFromName(categoryName ?? stringOf(item, 'category_name'));
      if (!externalId || !name || !price || !gameCode) return [];
      return [
        {
          upstream: PROVIDER,
          externalId,
          gameCode,
          name: categoryName ? `${categoryName} - ${name}` : name,
          description: stringOf(item, 'description'),
          currency,
          price,
          minQuantity: 1,
          // The catalog has no per-item quantity limits; the panel caps at 100 anyway.
          maxQuantity: 100,
          available: booleanOf(item, 'in_stock') !== false,
          raw: item,
        },
      ];
    });
  }

  async createTopup(input: CreateTopupInput): Promise<TopupCreationResult> {
    const subCategoryId = Number(input.productExternalId);
    if (!Number.isInteger(subCategoryId) || subCategoryId <= 0) {
      throw new UpstreamError(PROVIDER, 'INVALID_PRODUCT', 'Shop2Topup product id is not numeric', false);
    }

    const body = await this.request('/orders/create', 'POST', {
      order_id: input.idempotencyKey,
      sub_category_id: subCategoryId,
      quantity: input.quantity,
      requirements: {
        player_id: input.playerId,
        ...(input.server ? { server: input.server } : {}),
      },
      ...(input.expectedUnitPrice ? { expected_unit_price: input.expectedUnitPrice } : {}),
    });

    const order = recordOf(body.order);
    const upstreamOrderId = stringOf(order, 'order_id');
    if (!upstreamOrderId) {
      throw new UpstreamError(PROVIDER, 'INVALID_RESPONSE', 'Shop2Topup did not return an order id', true);
    }
    return { upstreamOrderId, ...mapShop2TopupStatus(stringOf(order, 'status')) };
  }

  async getTopupStatus(upstreamOrderId: string): Promise<TopupStatusResult> {
    const body = await this.request(`/orders/${encodeURIComponent(upstreamOrderId)}`);
    const order = recordOf(body.order);
    if (!order) {
      throw new UpstreamError(PROVIDER, 'INVALID_RESPONSE', 'Shop2Topup did not return the order', true);
    }
    return { upstreamOrderId, ...mapShop2TopupStatus(stringOf(order, 'status')) };
  }

  private async request(path: string, method: 'GET' | 'POST' = 'GET', payload?: unknown): Promise<Record<string, unknown>> {
    let response: { body: unknown };
    try {
      response = await fetchJson(PROVIDER, `${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'application/json',
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        timeoutMs: this.timeoutMs,
      });
    } catch (error) {
      throw translateError(error);
    }

    const body = recordOf(response.body);
    if (!body) {
      throw new UpstreamError(PROVIDER, 'INVALID_RESPONSE', 'Shop2Topup returned a non-JSON payload', true);
    }
    if (body.success !== true) throw errorFromBody(body);
    return body;
  }

  /**
   * The catalog list omits the currency; it is the account's settlement currency, so
   * one price probe is enough for the whole sync.
   * shortcut: assumes a single currency per account, add a per-item probe if that changes.
   */
  private async currencyFor(firstItem: Record<string, unknown> | undefined): Promise<string> {
    const itemId = stringOf(firstItem, 'item_id', 'id');
    if (!itemId) return 'USD';
    const body = await this.request(`/catalog/subcategory/${encodeURIComponent(itemId)}/price`);
    return stringOf(recordOf(body.price), 'currency') ?? 'USD';
  }
}

/** Maps the documented order statuses (pending, completed, refunded, partial). */
export function mapShop2TopupStatus(raw: string | undefined): {
  status: TopupStatus;
  failureCode?: string;
  failureMessage?: string;
} {
  switch ((raw ?? '').toLowerCase()) {
    case 'completed':
      return { status: 'success' };
    case 'refunded':
      return { status: 'failed', failureCode: 'REFUNDED', failureMessage: 'Order refunded by the upstream' };
    case 'partial':
      return {
        status: 'failed',
        failureCode: 'PARTIALLY_REFUNDED',
        failureMessage: 'Order partially delivered, the remainder was refunded',
      };
    case 'failed':
    case 'canceled':
    case 'cancelled':
      return { status: 'failed', failureCode: 'UPSTREAM_FAILED' };
    default:
      return { status: 'pending' };
  }
}

/** "Free Fire" -> FREE_FIRE, used as our internal game code for the catalog. */
export function gameCodeFromName(name: string | undefined): string | undefined {
  const code = (name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return code.length >= 2 ? code : undefined;
}

function errorFromBody(body: Record<string, unknown> | undefined): UpstreamError {
  const error = recordOf(body?.error) ?? {};
  const code = stringOf(error, 'code') ?? 'UPSTREAM_ERROR';
  const retryable = booleanOf(error, 'retryable') ?? code === 'INTERNAL_ERROR';
  return new UpstreamError(PROVIDER, code, stringOf(error, 'message') ?? `Shop2Topup error ${code}`, retryable);
}

/** Keeps the upstream `error.code` and `retryable` flag that fetchJson cannot see. */
function translateError(error: unknown): UpstreamError {
  if (error instanceof UpstreamNetworkError) {
    const body = recordOf(error.body);
    if (body && body.success === false) {
      const translated = errorFromBody(body);
      return new UpstreamError(PROVIDER, translated.code, translated.message, translated.retryable, { cause: error });
    }
  }
  return error instanceof UpstreamError
    ? error
    : new UpstreamError(PROVIDER, 'UPSTREAM_ERROR', String(error), true, { cause: error });
}
