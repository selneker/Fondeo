export const QUEUE_PORT = Symbol('QUEUE_PORT');

export type JobName = 'order.execute' | 'order.poll' | 'order.reconcile' | 'sms.retention' | 'waitlist.prospection';

export interface EnqueueOptions {
  delayMs?: number;
  /** Deterministic id: BullMQ drops a job with an id that is already queued. */
  jobId?: string;
}

export interface QueuePort {
  add(name: JobName, payload: Record<string, unknown>, options?: EnqueueOptions): Promise<void>;
  process(name: JobName, handler: (payload: Record<string, unknown>) => Promise<void>): void;
  /** Runs `name` on its own every `everyMs` (repeatable job in BullMQ, timer in memory). */
  schedule(name: JobName, everyMs: number): void;
  /** Test helper: waits for all in-memory jobs. No-op for BullMQ. */
  drain(): Promise<void>;
}
