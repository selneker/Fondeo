import { CachePort } from './cache.port';

interface Entry {
  value: string;
  expiresAt: number;
}

/** Process-local cache. Development/test only: not shared between instances. */
export class MemoryCache implements CachePort {
  private readonly store = new Map<string, Entry>();

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    // Synchronous read+write: no await between them, so concurrent increments cannot
    // observe the same old value (which would make login throttling ineffective).
    const now = Date.now();
    const existing = this.store.get(key);
    if (existing && existing.expiresAt > now) {
      const next = Number(existing.value) + 1;
      this.store.set(key, { value: String(next), expiresAt: existing.expiresAt });
      return next;
    }
    this.store.set(key, { value: '1', expiresAt: now + ttlSeconds * 1000 });
    return 1;
  }

  /** Test helper: wipes the whole store. */
  clear(): void {
    this.store.clear();
  }
}
