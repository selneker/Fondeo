import { Logger } from '@nestjs/common';
import { EnqueueOptions, JobName, QueuePort } from './queue.port';

interface PendingJob {
  name: JobName;
  payload: Record<string, unknown>;
  delayMs: number;
}

/**
 * Development/test queue: handlers run in-process, shortly after enqueue.
 * Not durable. Use QUEUE_DRIVER=bullmq in production.
 */
export class MemoryQueue implements QueuePort {
  private readonly logger = new Logger(MemoryQueue.name);
  private readonly handlers = new Map<JobName, (payload: Record<string, unknown>) => Promise<void>>();
  private readonly pending = new Set<Promise<void>>();

  async add(name: JobName, payload: Record<string, unknown>, options: EnqueueOptions = {}): Promise<void> {
    const job: PendingJob = { name, payload, delayMs: options.delayMs ?? 0 };
    const task = new Promise<void>((resolve) => {
      setTimeout(() => {
        void this.run(job).finally(resolve);
      }, job.delayMs);
    });
    this.pending.add(task);
    void task.finally(() => this.pending.delete(task));
  }

  process(name: JobName, handler: (payload: Record<string, unknown>) => Promise<void>): void {
    this.handlers.set(name, handler);
  }

  private async run(job: PendingJob): Promise<void> {
    const handler = this.handlers.get(job.name);
    if (!handler) {
      this.logger.warn(`No handler registered for job ${job.name}`);
      return;
    }
    try {
      await handler(job.payload);
    } catch (error) {
      this.logger.error(
        `In-memory job ${job.name} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async drain(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }
}
