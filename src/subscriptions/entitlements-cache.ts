import { Global, Injectable, Module } from '@nestjs/common';

interface Entry {
  value: unknown;
  expiresAt: number;
}

/**
 * Short-lived, per-organization cache for computed entitlements.
 * The entitlements guard runs on almost every write request, so without this cache
 * each call costs two queries (subscription + quota override).
 * Writes that can change access must call invalidate(orgId).
 */
@Injectable()
export class EntitlementsCache {
  private readonly store = new Map<string, Entry>();
  private readonly ttlMs = 15_000;
  // Stale entries are dropped lazily; this bound keeps memory flat if many orgs are seen.
  private readonly maxEntries = 5_000;

  get<T>(orgId: string): T | undefined {
    const entry = this.store.get(orgId);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(orgId);
      return undefined;
    }
    return entry.value as T;
  }

  set(orgId: string, value: unknown): void {
    if (this.store.size >= this.maxEntries) this.prune();
    this.store.set(orgId, { value, expiresAt: Date.now() + this.ttlMs });
  }

  invalidate(orgId: string): void {
    this.store.delete(orgId);
  }

  private prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (entry.expiresAt <= now) this.store.delete(key);
    }
    if (this.store.size >= this.maxEntries) this.store.clear();
  }
}

@Global()
@Module({
  providers: [EntitlementsCache],
  exports: [EntitlementsCache],
})
export class EntitlementsCacheModule {}
