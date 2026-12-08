import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.module';
import { PlayerLookupProvider, TopupProvider, UpstreamAccount, UpstreamError } from './types';

export interface ProviderSettings {
  code: string;
  kind: 'TOPUP' | 'PLAYER_LOOKUP';
  enabled: boolean;
  priority: number;
}

/**
 * Chooses the active upstream implementations.
 * DB rows (UpstreamProvider) control enablement/priority; env decides live vs fake.
 * Adding a second top-up upstream only requires registering another TopupProvider.
 */
@Injectable()
export class ProviderRegistry implements OnModuleInit {
  private readonly logger = new Logger(ProviderRegistry.name);
  private settings = new Map<string, ProviderSettings>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject('TOPUP_PROVIDERS') private readonly topupProviders: TopupProvider[],
    @Inject('PLAYER_LOOKUP_PROVIDERS') private readonly playerProviders: PlayerLookupProvider[],
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      const rows = await this.prisma.upstreamProvider.findMany();
      this.settings = new Map(
        rows.map((row) => [
          row.code,
          { code: row.code, kind: row.kind, enabled: row.enabled, priority: row.priority },
        ]),
      );
    } catch (error) {
      // The registry must not prevent boot when the DB is not migrated yet.
      this.logger.warn(`Could not load upstream providers: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private ordering(code: string): { enabled: boolean; priority: number } {
    const setting = this.settings.get(code);
    return { enabled: setting?.enabled ?? true, priority: setting?.priority ?? 100 };
  }

  topupCandidates(): TopupProvider[] {
    return [...this.topupProviders]
      .filter((provider) => this.ordering(provider.code).enabled)
      .sort((a, b) => this.ordering(a.code).priority - this.ordering(b.code).priority);
  }

  lookupCandidates(): PlayerLookupProvider[] {
    return [...this.playerProviders]
      .filter((provider) => this.ordering(provider.code).enabled)
      .sort((a, b) => this.ordering(a.code).priority - this.ordering(b.code).priority);
  }

  /** Tries each enabled top-up upstream; only retryable errors fall back. */
  async createTopup(
    input: Parameters<TopupProvider['createTopup']>[0],
  ): Promise<{ provider: string; result: Awaited<ReturnType<TopupProvider['createTopup']>> }> {
    const candidates = this.topupCandidates();
    if (candidates.length === 0) {
      throw new UpstreamError('NONE', 'NO_PROVIDER', 'No top-up provider enabled', false);
    }
    let lastError: unknown;
    for (const provider of candidates) {
      try {
        const result = await provider.createTopup(input);
        return { provider: provider.code, result };
      } catch (error) {
        lastError = error;
        const retryable = error instanceof UpstreamError ? error.retryable : true;
        this.logger.warn(
          `Top-up provider ${provider.code} failed (retryable=${retryable}): ${error instanceof Error ? error.message : String(error)}`,
        );
        if (!retryable) break;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new UpstreamError('NONE', 'NO_PROVIDER', 'All top-up providers failed', true);
  }

  async getStatus(providerCode: string, upstreamOrderId: string) {
    const provider =
      this.topupCandidates().find((candidate) => candidate.code === providerCode) ??
      this.topupProviders.find((candidate) => candidate.code === providerCode);
    if (!provider) {
      throw new UpstreamError(providerCode, 'NO_PROVIDER', `Top-up provider ${providerCode} is unavailable`, true);
    }
    return provider.getTopupStatus(upstreamOrderId);
  }

  async listProducts() {
    const candidates = this.topupCandidates();
    if (candidates.length === 0) {
      throw new UpstreamError('NONE', 'NO_PROVIDER', 'No top-up provider enabled', false);
    }
    return candidates[0].listProducts();
  }

  /** Read-only account snapshot from the first enabled top-up provider that exposes one. */
  async account(): Promise<UpstreamAccount | null> {
    const provider = this.topupCandidates().find((candidate) => typeof candidate.getAccount === 'function');
    return provider?.getAccount ? provider.getAccount() : null;
  }
}
