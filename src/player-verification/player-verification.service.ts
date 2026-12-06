import { Inject, Injectable, Logger } from '@nestjs/common';
import { PlayerCheckStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { ProviderRegistry } from '../integrations/provider-registry';
import { UpstreamError } from '../integrations/types';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { GamesService } from '../catalog/games.service';
import { QuotasService, QuotaState } from '../quotas/quotas.service';
import { CachePort } from '../cache/cache.port';
import { InjectCache } from '../cache/cache.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';
import { AuthContext } from '../auth/auth-context';

export interface PlayerCheckInput {
  gameCode: string;
  playerId: string;
  /** Zone/server id for games that require one (Mobile Legends). */
  server?: string;
}

export interface PlayerCheckResult {
  gameCode: string;
  playerId: string;
  found: boolean;
  nickname: string | null;
  provider: string;
  cached: boolean;
  quota?: QuotaState;
}

interface CachedLookup {
  nickname: string;
  provider: string;
}

@Injectable()
export class PlayerVerificationService {
  private readonly logger = new Logger(PlayerVerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
    private readonly entitlements: EntitlementsService,
    private readonly games: GamesService,
    private readonly quotas: QuotasService,
    @InjectCache() private readonly cache: CachePort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async check(orgId: string, auth: AuthContext, input: PlayerCheckInput): Promise<PlayerCheckResult> {
    return this.resolve(orgId, auth, input, { consumeQuota: true, requireFound: false });
  }

  /**
   * Resolves a nickname with cache-first lookup.
   * `consumeQuota=false` is used for implicit validation during order creation
   * so a top-up does not burn two player-check units.
   */
  async resolve(
    orgId: string,
    auth: AuthContext,
    input: PlayerCheckInput,
    options: { consumeQuota: boolean; requireFound: boolean },
  ): Promise<PlayerCheckResult> {
    const gameCode = input.gameCode.trim().toUpperCase();
    const playerId = input.playerId.trim();
    const server = input.server?.trim() || undefined;
    const entitlements = await this.entitlements.get(orgId);
    if (!entitlements.nameVerification) {
      throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, 'Name verification is not enabled on this plan');
    }
    await this.games.assertGameAllowed(orgId, gameCode, entitlements);

    const cacheKey = `pc:v1:${gameCode}:${server ?? '-'}:${playerId}`;
    const cachedRaw = await this.cache.get(cacheKey);
    if (cachedRaw) {
      const cached = this.parseCached(cachedRaw);
      if (cached) {
        await this.record(orgId, auth, gameCode, playerId, cached.nickname, 'SUCCESS', cached.provider, true);
        return {
          gameCode,
          playerId,
          found: true,
          nickname: cached.nickname,
          provider: cached.provider,
          cached: true,
        };
      }
    }

    let quota: QuotaState | undefined;
    if (options.consumeQuota) {
      quota = await this.quotas.consume(orgId, 'PLAYER_CHECK', entitlements.limits.dailyPlayerChecks);
    }

    const candidates = this.registry.lookupCandidates();
    if (candidates.length === 0) {
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'No player-lookup provider is enabled');
    }

    let lastError: unknown;
    let responded = false;
    for (const provider of candidates) {
      try {
        const result = await provider.lookupPlayer({ gameCode, playerId, server });
        responded = true;
        if (result.found) {
          const nickname = result.nickname ?? 'Unknown';
          await this.cache.set(
            cacheKey,
            JSON.stringify({ nickname, provider: result.provider } satisfies CachedLookup),
            this.config.playerCheckCacheTtlSeconds,
          );
          await this.record(orgId, auth, gameCode, playerId, nickname, 'SUCCESS', result.provider, false);
          return {
            gameCode,
            playerId,
            found: true,
            nickname,
            provider: result.provider,
            cached: false,
            ...(quota === undefined ? {} : { quota }),
          };
        }
      } catch (error) {
        lastError = error;
        this.logger.warn(
          `Player lookup failed on ${provider.code}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (!responded && lastError instanceof UpstreamError && lastError.code === 'MISSING_SERVER') {
      await this.record(orgId, auth, gameCode, playerId, null, 'ERROR', 'MULTIPLE', false, 'MISSING_SERVER');
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'A server/zone is required to verify this player ID', {
        details: { gameCode },
      });
    }

    if (!responded && lastError !== undefined) {
      await this.record(orgId, auth, gameCode, playerId, null, 'ERROR', 'MULTIPLE', false, 'UPSTREAM_ERROR');
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'Player verification is temporarily unavailable', {
        cause: lastError,
      });
    }

    await this.record(orgId, auth, gameCode, playerId, null, 'NOT_FOUND', candidates[0]!.code, false);
    if (options.requireFound) {
      throw new AppError(ERROR_CODES.PLAYER_NOT_FOUND, 'This player ID does not exist for the selected game', {
        details: { gameCode, playerId },
      });
    }
    return {
      gameCode,
      playerId,
      found: false,
      nickname: null,
      provider: candidates[0]!.code,
      cached: false,
      ...(quota === undefined ? {} : { quota }),
    };
  }

  async history(orgId: string, query: { page?: number; pageSize?: number; gameCode?: string; playerId?: string }) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where = {
      orgId,
      ...(query.gameCode ? { gameCode: query.gameCode.toUpperCase() } : {}),
      ...(query.playerId ? { playerId: query.playerId } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.playerCheck.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          gameCode: true,
          playerId: true,
          nickname: true,
          status: true,
          provider: true,
          cached: true,
          errorCode: true,
          createdAt: true,
          apiKey: { select: { id: true, prefix: true, name: true } },
          user: { select: { id: true, name: true } },
        },
      }),
      this.prisma.playerCheck.count({ where }),
    ]);
    return paginated(rows, total, page, pageSize);
  }

  private async record(
    orgId: string,
    auth: AuthContext,
    gameCode: string,
    playerId: string,
    nickname: string | null,
    status: PlayerCheckStatus,
    provider: string,
    cached: boolean,
    errorCode?: string,
  ): Promise<void> {
    try {
      await this.prisma.playerCheck.create({
        data: {
          orgId,
          userId: auth.kind === 'session' ? auth.userId : undefined,
          apiKeyId: auth.kind === 'api_key' ? auth.apiKeyId : undefined,
          gameCode,
          playerId,
          nickname: nickname ?? undefined,
          status,
          provider,
          cached,
          errorCode,
        },
      });
    } catch (error) {
      this.logger.warn(`Could not persist player check: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private parseCached(raw: string): CachedLookup | null {
    try {
      const value = JSON.parse(raw) as CachedLookup;
      return typeof value.nickname === 'string' && typeof value.provider === 'string' ? value : null;
    } catch {
      return null;
    }
  }
}
