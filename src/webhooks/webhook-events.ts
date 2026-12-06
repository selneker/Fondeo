import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.module';

export interface WebhookEventInput {
  provider: string;
  externalId: string;
  eventType: string;
  payload: Prisma.InputJsonValue;
}

/** A claim left in RECEIVED for longer than this is considered crashed and replayable. */
const STALE_CLAIM_MS = 5 * 60_000;

/**
 * Claims a webhook event for processing.
 * Returns the row when the event must be processed, or null for a duplicate that is
 * already PROCESSED/IGNORED (or currently in flight). A FAILED event, or a claim left
 * in RECEIVED by a crashed worker, is re-claimed atomically so provider retries are
 * replayed instead of being swallowed.
 */
export async function claimWebhookEvent(
  prisma: PrismaService,
  input: WebhookEventInput,
): Promise<{ id: string } | null> {
  try {
    return await prisma.webhookEvent.create({ data: { ...input, status: 'RECEIVED' } });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;

    const existing = await prisma.webhookEvent.findUnique({
      where: { provider_externalId: { provider: input.provider, externalId: input.externalId } },
    });
    if (!existing || !isReplayable(existing)) return null;

    const reclaimed = await prisma.webhookEvent.updateMany({
      where: { id: existing.id, status: existing.status, receivedAt: existing.receivedAt },
      data: {
        status: 'RECEIVED',
        error: null,
        payload: input.payload,
        eventType: input.eventType,
        receivedAt: new Date(),
      },
    });
    return reclaimed.count === 0 ? null : { id: existing.id };
  }
}

function isReplayable(event: { status: string; receivedAt: Date }): boolean {
  if (event.status === 'FAILED') return true;
  return event.status === 'RECEIVED' && event.receivedAt.getTime() < Date.now() - STALE_CLAIM_MS;
}
