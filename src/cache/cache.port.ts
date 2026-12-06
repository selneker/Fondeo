export const CACHE_PORT = Symbol('CACHE_PORT');

export interface CachePort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /**
   * Atomically increments a counter and applies a TTL on first increment.
   * Returns the new counter value. Used for rate limiting.
   */
  incr(key: string, ttlSeconds: number): Promise<number>;
}
