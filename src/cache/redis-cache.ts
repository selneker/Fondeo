import { Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { CachePort } from './cache.port';

export class RedisCache implements CachePort {
  private readonly logger = new Logger(RedisCache.name);
  private readonly redis: Redis;

  constructor(url: string) {
    this.redis = new Redis(url, { maxRetriesPerRequest: 2, enableOfflineQueue: true });
    this.redis.on('error', (error: Error) => this.logger.warn(`Redis cache error: ${error.message}`));
  }

  async get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, value, 'EX', ttlSeconds);
  }

  async del(key: string): Promise<void> {
    await this.redis.del(key);
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    const results = await this.redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec();
    const value = results?.[0]?.[1];
    if (typeof value !== 'number') {
      throw new Error(`Redis INCR failed for key ${key}`);
    }
    return value;
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
