import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../prisma/prisma.module';
import { AppError } from '../common/errors';
import { QuotasService } from './quotas.service';

function makeService(rawResults: unknown[]) {
  const queryRaw = jest.fn();
  for (const result of rawResults) queryRaw.mockResolvedValueOnce(result);
  const prisma = {
    organization: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Indian/Antananarivo' }) },
    $queryRaw: queryRaw,
  } as unknown as PrismaService;
  const config = { quotaSoftLimitRatio: 0.8 } as AppConfig;
  return { service: new QuotasService(prisma, config), queryRaw };
}

describe('QuotasService', () => {
  it('consumes a unit atomically and reports remaining quota', async () => {
    const { service, queryRaw } = makeService([[{ used: 9 }]]);
    const state = await service.consume('org_1', 'TOPUP', 10);
    expect(state).toMatchObject({
      metric: 'TOPUP',
      used: 9,
      limit: 10,
      remaining: 1,
      softLimitReached: true,
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('throws QUOTA_EXCEEDED when the conditional upsert returns no row', async () => {
    const { service } = makeService([[], [{ used: 10 }]]);
    const error = await service.consume('org_1', 'PLAYER_CHECK', 10).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('rejects a fully blocked quota before touching the counter', async () => {
    const { service, queryRaw } = makeService([[{ used: 4 }]]);
    await expect(service.consume('org_1', 'TOPUP', 0)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
      details: { metric: 'TOPUP', limit: 0, used: 4 },
    });
    // Only the SELECT for reporting runs; no UPSERT.
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('allows unlimited plans (null limit) and peeks current usage', async () => {
    const { service } = makeService([[{ used: 123 }], [{ used: 123 }]]);
    const consumed = await service.consume('org_1', 'TOPUP', null);
    expect(consumed.limit).toBeNull();
    expect(consumed.remaining).toBeNull();
    expect(consumed.softLimitReached).toBe(false);

    const peeked = await service.peek('org_1', 'TOPUP', null);
    expect(peeked.used).toBe(123);
  });
});
