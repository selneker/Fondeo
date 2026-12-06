import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AppError, ERROR_CODES } from '../common/errors';
import { constantTimeEquals, hmacSha256Hex } from '../billing/webhook-signature';
import { recordOf, stringOf } from '../integrations/http';
import { mapShop2TopupStatus } from '../integrations/shop2topup/shop2topup.client';
import { OrderExecutionService } from '../orders/order-execution.service';
import { claimWebhookEvent } from './webhook-events';

const FAKE_SECRET = 'dev-shop2topup-secret';

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly execution: OrderExecutionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Handles a signed top-up status callback from the upstream. */
  async handleTopup(
    providerParam: string,
    rawBody: Buffer,
    headers: Record<string, string | undefined>,
  ) {
    const provider = providerParam.toUpperCase().replace(/-/g, '_');
    if (provider !== 'SHOP2TOPUP') {
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'Unknown top-up webhook provider');
    }

    const secret = this.config.shop2topup.webhookSecret ?? (this.config.integrationsMode === 'fake' ? FAKE_SECRET : undefined);
    if (!secret) {
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'Top-up webhook secret is not configured');
    }
    const signature = headers['x-shop2topup-signature'] ?? headers['x-signature'];
    const provided = signature?.replace(/^sha256=/i, '');
    if (!provided || !constantTimeEquals(provided, hmacSha256Hex(secret, rawBody))) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Invalid top-up webhook signature');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'Invalid webhook payload');
    }

    const envelope = recordOf(payload);
    const data = recordOf(envelope?.data);
    const event = headers['x-shop2topup-event'] ?? stringOf(envelope, 'event');
    // `webhook.test` proves the endpoint is reachable; there is no order to settle.
    if (event === 'webhook.test') return { received: true, ignored: true };

    const upstreamOrderId = stringOf(data, 'order_id', 'upstreamOrderId', 'upstream_order_id', 'orderId');
    const statusRaw = stringOf(data, 'status', 'state');
    if (!upstreamOrderId || !statusRaw) {
      return { received: true, ignored: true };
    }
    // Replaying the same order/status must be a no-op; a different status is a new event.
    const eventId = `${upstreamOrderId}:${statusRaw}`;
    const status = mapShop2TopupStatus(statusRaw);

    const claimed = await claimWebhookEvent(this.prisma, {
      provider: 'SHOP2TOPUP',
      externalId: eventId,
      eventType: event ?? 'topup.status',
      payload: payload as Prisma.InputJsonValue,
    });
    if (!claimed) return { received: true, duplicate: true };
    const webhookEventId = claimed.id;

    try {
      const order = await this.execution.settleFromWebhook({
        upstreamOrderId,
        provider: 'SHOP2TOPUP',
        status: status.status,
        failureCode: status.failureCode,
        failureMessage: status.failureMessage,
      });
      await this.prisma.webhookEvent.update({
        where: { id: webhookEventId },
        data: {
          status: order ? 'PROCESSED' : 'IGNORED',
          processedAt: new Date(),
          attempts: { increment: 1 },
        },
      });
      return { received: true, ignored: order === null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Top-up webhook ${eventId} failed: ${message}`);
      await this.prisma.webhookEvent.update({
        where: { id: webhookEventId },
        data: { status: 'FAILED', error: message.slice(0, 1000), attempts: { increment: 1 } },
      });
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'Could not process top-up webhook', { cause: error });
    }
  }
}
