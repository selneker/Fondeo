import { Global, Inject, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { BullMqQueue } from './bullmq-queue';
import { MemoryQueue } from './memory-queue';
import { QueuePort } from './queue.port';

@Global()
@Module({
  providers: [
    {
      provide: 'QUEUE_PROVIDER',
      useFactory: (config: AppConfig): QueuePort =>
        config.queueDriver === 'bullmq' && config.redisUrl
          ? new BullMqQueue(config.redisUrl)
          : new MemoryQueue(),
      inject: [APP_CONFIG],
    },
  ],
  exports: ['QUEUE_PROVIDER'],
})
export class QueueModule {}

export const InjectQueue = () => Inject('QUEUE_PROVIDER');
