import { Injectable } from '@nestjs/common';
import { Game } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { Entitlements } from '../subscriptions/entitlements.service';
import { AppError, ERROR_CODES } from '../common/errors';

@Injectable()
export class GamesService {
  constructor(private readonly prisma: PrismaService) {}

  async allowedCodes(orgId: string, entitlements: Entitlements): Promise<Map<string, Game>> {
    const games = await this.prisma.game.findMany({
      where: {
        enabled: true,
        ...(entitlements.trial ? { trialAllowed: true } : {}),
      },
    });
    const selection = await this.prisma.organizationGame.findMany({
      where: { orgId },
      select: { gameCode: true },
    });
    const selected = new Set(selection.map((row) => row.gameCode));
    const allowed = new Map<string, Game>();
    for (const game of games) {
      if (selected.size === 0 || selected.has(game.code)) allowed.set(game.code, game);
    }
    return allowed;
  }

  async listForOrg(orgId: string, entitlements: Entitlements) {
    const [games, selection] = await Promise.all([
      this.prisma.game.findMany({ where: { enabled: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.organizationGame.findMany({ where: { orgId }, select: { gameCode: true } }),
    ]);
    const selected = new Set(selection.map((row) => row.gameCode));
    return games.map((game) => {
      const planAllows = !entitlements.trial || game.trialAllowed;
      const chosen = selected.size === 0 || selected.has(game.code);
      return {
        code: game.code,
        name: game.name,
        iconUrl: game.iconUrl,
        trialAllowed: game.trialAllowed,
        selected: chosen,
        available: planAllows && game.enabled,
      };
    });
  }

  async assertGameAllowed(orgId: string, gameCode: string, entitlements: Entitlements): Promise<void> {
    const allowed = await this.allowedCodes(orgId, entitlements);
    if (!allowed.has(gameCode)) {
      throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, `Game ${gameCode} is not available on your plan`, {
        details: { gameCode },
      });
    }
  }

  async setSelection(
    orgId: string,
    codes: string[],
    entitlements: Entitlements,
  ): Promise<Array<{ gameCode: string }>> {
    const unique = [...new Set(codes.map((code) => code.trim().toUpperCase()).filter(Boolean))];
    if (entitlements.limits.maxGames !== null && unique.length > entitlements.limits.maxGames) {
      throw new AppError(ERROR_CODES.QUOTA_EXCEEDED, `Your plan allows at most ${entitlements.limits.maxGames} games`, {
        details: { limit: entitlements.limits.maxGames, requested: unique.length, metric: 'GAMES' },
      });
    }
    const games = await this.prisma.game.findMany({ where: { code: { in: unique }, enabled: true } });
    if (games.length !== unique.length) {
      const known = new Set(games.map((game) => game.code));
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Unknown or disabled game code', {
        details: { unknown: unique.filter((code) => !known.has(code)) },
      });
    }
    if (entitlements.trial) {
      const forbidden = games.filter((game) => !game.trialAllowed).map((game) => game.code);
      if (forbidden.length > 0) {
        throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, 'These games are not included in the trial', {
          details: { games: forbidden },
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.organizationGame.deleteMany({ where: { orgId } });
      if (unique.length > 0) {
        await tx.organizationGame.createMany({
          data: unique.map((gameCode) => ({ orgId, gameCode })),
        });
      }
    });
    return unique.map((gameCode) => ({ gameCode }));
  }
}
