export const QUEUE_PORT = Symbol('QUEUE_PORT');

export type JobName = 'order.execute' | 'order.poll';

export interface EnqueueOptions {
  delayMs?: number;
}

export interface QueuePort {
  add(name: JobName, payload: Record<string, unknown>, options?: EnqueueOptions): Promise<void>;
  process(name: JobName, handler: (payload: Record<string, unknown>) => Promise<void>): void;
  /** Test helper: waits for all in-memory jobs. No-op for BullMQ. */
  drain(): Promise<void>;
}
