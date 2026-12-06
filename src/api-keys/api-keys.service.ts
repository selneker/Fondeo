import { Inject, Injectable, Logger } from '@nestjs/common';
import { ApiKeyScope } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { AppError, ERROR_CODES } from '../common/errors';
import { AuthContext } from '../auth/auth-context';
import { generateApiKey, parseApiKey, safeEqual } from '../auth/token';
import { AuditService } from '../audit/audit.module';
import { EntitlementsService } from '../subscriptions/entitlements.service';

export interface CreateApiKeyInput {
  name: string;
  scopes?: ApiKeyScope[];
  expiresAt?: Date;
}

export interface ApiKeyPrincipal {
  auth: AuthContext;
  apiKeyId: string;
  prefix: string;
  scopes: ApiKeyScope[];
}

const ALL_SCOPES: ApiKeyScope[] = ['READ', 'WRITE', 'VERIFY_ONLY'];

@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async list(orgId: string) {
    const keys = await this.prisma.apiKey.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        rotatedFromId: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });
    return keys.map((key) => ({ ...key, status: this.statusOf(key) }));
  }

  async create(
    orgId: string,
    actorUserId: string,
    input: CreateApiKeyInput,
  ): Promise<{ apiKey: { id: string; name: string; prefix: string; scopes: ApiKeyScope[]; expiresAt: Date | null }; key: string }> {
    const entitlements = await this.entitlements.get(orgId);
    if (!entitlements.apiAccess) {
      throw new AppError(ERROR_CODES.FEATURE_NOT_AVAILABLE, 'API keys require the Pro plan');
    }

    const user = await this.prisma.user.findUnique({ where: { id: actorUserId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) {
      throw new AppError(ERROR_CODES.EMAIL_NOT_VERIFIED, 'Verify your email address before creating API keys');
    }

    const activeCount = await this.prisma.apiKey.count({
      where: {
        orgId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
    if (activeCount >= entitlements.limits.maxApiKeys) {
      throw new AppError(ERROR_CODES.QUOTA_EXCEEDED, 'API key limit reached for this plan', {
        details: { limit: entitlements.limits.maxApiKeys, used: activeCount, metric: 'API_KEYS' },
      });
    }

    const scopes = this.normalizeScopes(input.scopes);
    if (input.expiresAt && input.expiresAt <= new Date()) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'expiresAt must be in the future');
    }

    const generated = generateApiKey(this.config.apiKeyPepper);
    const apiKey = await this.prisma.apiKey.create({
      data: {
        orgId,
        createdById: actorUserId,
        name: input.name.trim(),
        prefix: generated.prefix,
        keyHash: generated.hash,
        scopes,
        expiresAt: input.expiresAt,
      },
      select: { id: true, name: true, prefix: true, scopes: true, expiresAt: true },
    });

    await this.audit.record({
      orgId,
      actorUserId,
      action: 'api_key.created',
      targetType: 'api_key',
      targetId: apiKey.id,
      metadata: { name: apiKey.name, scopes },
    });

    return { apiKey, key: generated.key };
  }

  async revoke(orgId: string, apiKeyId: string, actorUserId: string): Promise<{ revoked: true }> {
    const key = await this.prisma.apiKey.findFirst({ where: { id: apiKeyId, orgId } });
    if (!key) throw AppError.notFound('API key', apiKeyId);
    if (!key.revokedAt) {
      await this.prisma.apiKey.update({
        where: { id: key.id },
        data: { revokedAt: new Date(), revokedById: actorUserId },
      });
    }
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'api_key.revoked',
      targetType: 'api_key',
      targetId: apiKeyId,
    });
    return { revoked: true };
  }

  async rotate(
    orgId: string,
    apiKeyId: string,
    actorUserId: string,
  ): Promise<{ apiKey: { id: string; name: string; prefix: string; scopes: ApiKeyScope[]; expiresAt: Date | null }; key: string }> {
    const existing = await this.prisma.apiKey.findFirst({ where: { id: apiKeyId, orgId } });
    if (!existing) throw AppError.notFound('API key', apiKeyId);
    if (existing.revokedAt) throw new AppError(ERROR_CODES.API_KEY_REVOKED, 'This API key is already revoked');

    const generated = generateApiKey(this.config.apiKeyPepper);
    const rotated = await this.prisma.$transaction(async (tx) => {
      await tx.apiKey.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), revokedById: actorUserId },
      });
      return tx.apiKey.create({
        data: {
          orgId,
          createdById: actorUserId,
          name: existing.name,
          prefix: generated.prefix,
          keyHash: generated.hash,
          scopes: existing.scopes,
          expiresAt: existing.expiresAt,
          rotatedFromId: existing.id,
        },
        select: { id: true, name: true, prefix: true, scopes: true, expiresAt: true },
      });
    });

    await this.audit.record({
      orgId,
      actorUserId,
      action: 'api_key.rotated',
      targetType: 'api_key',
      targetId: rotated.id,
      metadata: { rotatedFromId: existing.id },
    });
    return { apiKey: rotated, key: generated.key };
  }

  /** Authenticates an API key and returns its organization context. */
  async authenticate(rawKey: string): Promise<ApiKeyPrincipal> {
    const parsed = parseApiKey(rawKey);
    if (!parsed) throw new AppError(ERROR_CODES.API_KEY_INVALID, 'Malformed API key');

    const key = await this.prisma.apiKey.findUnique({
      where: { prefix: parsed.prefix },
      include: { organization: { select: { id: true, status: true } } },
    });
    if (!key) throw new AppError(ERROR_CODES.API_KEY_INVALID, 'Invalid API key');
    if (!safeEqual(key.keyHash, parsed.hashOf(this.config.apiKeyPepper))) {
      throw new AppError(ERROR_CODES.API_KEY_INVALID, 'Invalid API key');
    }
    if (key.revokedAt) throw new AppError(ERROR_CODES.API_KEY_REVOKED, 'This API key has been revoked');
    if (key.expiresAt && key.expiresAt <= new Date()) {
      throw new AppError(ERROR_CODES.API_KEY_INVALID, 'This API key has expired');
    }
    if (key.organization.status !== 'ACTIVE') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Organization is suspended');
    }

    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
      this.prisma.apiKey
        .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
        .catch((error: unknown) =>
          this.logger.warn(`Could not update API key lastUsedAt: ${error instanceof Error ? error.message : String(error)}`),
        );
    }

    return {
      apiKeyId: key.id,
      prefix: key.prefix,
      scopes: key.scopes,
      auth: {
        kind: 'api_key',
        orgId: key.orgId,
        apiKeyId: key.id,
        scopes: key.scopes,
      },
    };
  }

  async usage(orgId: string, apiKeyId: string, days = 30) {
    const key = await this.prisma.apiKey.findFirst({ where: { id: apiKeyId, orgId } });
    if (!key) throw AppError.notFound('API key', apiKeyId);
    const since = new Date(Date.now() - days * 86_400_000);

    const [orderRows, checkRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ day: Date; count: bigint }>>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS count
        FROM "orders"
        WHERE "orgId" = ${orgId} AND "apiKeyId" = ${apiKeyId} AND "createdAt" >= ${since}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ day: Date; count: bigint }>>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS count
        FROM "player_checks"
        WHERE "orgId" = ${orgId} AND "apiKeyId" = ${apiKeyId} AND "createdAt" >= ${since}
        GROUP BY 1 ORDER BY 1`,
    ]);

    const series = new Map<string, { day: string; orders: number; playerChecks: number }>();
    for (const row of orderRows) {
      const day = row.day.toISOString().slice(0, 10);
      series.set(day, { day, orders: Number(row.count), playerChecks: 0 });
    }
    for (const row of checkRows) {
      const day = row.day.toISOString().slice(0, 10);
      const entry = series.get(day) ?? { day, orders: 0, playerChecks: 0 };
      entry.playerChecks = Number(row.count);
      series.set(day, entry);
    }

    return {
      apiKeyId,
      lastUsedAt: key.lastUsedAt,
      days: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)),
    };
  }

  private statusOf(key: { revokedAt: Date | null; expiresAt: Date | null }): 'active' | 'revoked' | 'expired' {
    if (key.revokedAt) return 'revoked';
    if (key.expiresAt && key.expiresAt <= new Date()) return 'expired';
    return 'active';
  }

  private normalizeScopes(scopes?: ApiKeyScope[]): ApiKeyScope[] {
    if (!scopes || scopes.length === 0) return ['READ', 'WRITE'];
    const unique = [...new Set(scopes)];
    for (const scope of unique) {
      if (!ALL_SCOPES.includes(scope)) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, `Unknown scope: ${scope}`);
      }
    }
    if (unique.includes('VERIFY_ONLY') && unique.length > 1) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'VERIFY_ONLY cannot be combined with other scopes');
    }
    return unique;
  }
}
