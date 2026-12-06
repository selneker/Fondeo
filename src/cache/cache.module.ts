import { Global, Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { CachePort } from './cache.port';
import { MemoryCache } from './memory-cache';
import { RedisCache } from './redis-cache';

@Global()
@Module({
  providers: [
    {
      provide: 'CACHE_PROVIDER',
      useFactory: (config: AppConfig): CachePort =>
        config.cacheDriver === 'redis' && config.redisUrl
          ? new RedisCache(config.redisUrl)
          : new MemoryCache(),
      inject: [APP_CONFIG],
    },
    {
      provide: 'CACHE_CLOSER',
      useFactory: (cache: CachePort): (() => Promise<void>) => async () => {
        if (cache instanceof RedisCache) await cache.close();
      },
      inject: ['CACHE_PROVIDER'],
    },
  ],
  exports: ['CACHE_PROVIDER'],
})
export class CacheModule implements OnModuleDestroy {
  constructor(@Inject('CACHE_CLOSER') private readonly close: () => Promise<void>) {}

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }
}

export const InjectCache = () => Inject('CACHE_PROVIDER');
