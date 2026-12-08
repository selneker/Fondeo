import { Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { ConnectionOptions } from 'bullmq';
import { EnqueueOptions, JobName, QueuePort } from './queue.port';

const QUEUE_NAME = 'fondeo';

export function connectionOptions(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const db = url.pathname.replace('/', '');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    db: db === '' ? 0 : Number(db),
    tls: url.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

export class BullMqQueue implements QueuePort, OnModuleDestroy {
  private readonly logger = new Logger(BullMqQueue.name);
  private readonly queue: Queue;
  private readonly handlers = new Map<JobName, (payload: Record<string, unknown>) => Promise<void>>();
  private worker?: Worker;

  constructor(redisUrl: string) {
    this.queue = new Queue(QUEUE_NAME, { connection: connectionOptions(redisUrl) });
    this.queue.on('error', (error: Error) => this.logger.warn(`BullMQ queue error: ${error.message}`));
  }

  async add(name: JobName, payload: Record<string, unknown>, options: EnqueueOptions = {}): Promise<void> {
    await this.queue.add(name, payload, {
      delay: options.delayMs ?? 0,
      ...(options.jobId ? { jobId: options.jobId } : {}),
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: 1_000,
      removeOnFail: 5_000,
    });
  }

  process(name: JobName, handler: (payload: Record<string, unknown>) => Promise<void>): void {
    this.handlers.set(name, handler);
    this.ensureWorker();
  }

  /** Repeatable job: BullMQ deduplicates it across every application instance. */
  schedule(name: JobName, everyMs: number): void {
    void this.queue
      .add(name, {}, { repeat: { every: everyMs }, removeOnComplete: true })
      .catch((error: Error) => this.logger.warn(`BullMQ could not schedule ${name}: ${error.message}`));
  }

  private ensureWorker(): void {
    if (this.worker) return;
    this.worker = new Worker(
      QUEUE_NAME,
      async (job) => {
        const handler = this.handlers.get(job.name as JobName);
        if (!handler) throw new Error(`No handler registered for job ${job.name}`);
        await handler(job.data as Record<string, unknown>);
      },
      { connection: this.queue.opts.connection, concurrency: 5 },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.error(`BullMQ job ${job?.name ?? 'unknown'} failed: ${error.message}`);
    });
  }

  async drain(): Promise<void> {
    // Jobs are executed by workers, not by the producer. Nothing to drain.
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
  }
}
