import { Queue, Worker } from 'bullmq';
import { connectionOptions } from './bullmq-queue';

/**
 * Real-Redis integration test for the BullMQ semantics the poll fix relies on.
 * Skipped unless TEST_REDIS_URL points at a running Redis/Valkey, e.g.
 *   TEST_REDIS_URL=redis://127.0.0.1:6379 npm run test:queue
 */
const redisUrl = process.env.TEST_REDIS_URL;
const describeRedis = redisUrl ? describe : describe.skip;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate: () => boolean, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await wait(50);
  }
  throw new Error('condition not met before timeout');
}

describeRedis('BullMQ job id semantics (real Redis)', () => {
  const queueName = `fondeo-test-${process.pid}-${Date.now()}`;
  let queue: Queue;
  let worker: Worker | undefined;

  beforeEach(() => {
    queue = new Queue(queueName, { connection: connectionOptions(redisUrl!) });
  });

  afterEach(async () => {
    const repeatables = await queue.getRepeatableJobs().catch(() => []);
    for (const repeatable of repeatables) {
      await queue.removeRepeatableByKey(repeatable.key).catch(() => undefined);
    }
    await worker?.close();
    worker = undefined;
    await queue.obliterate({ force: true }).catch(() => undefined);
    await queue.close();
  });

  it('drops a job whose id is still active in its own handler', async () => {
    let runs = 0;
    worker = new Worker(
      queueName,
      async (job) => {
        runs += 1;
        // Same id as the job currently running: BullMQ must drop it.
        await queue.add('order.poll', { nested: true }, { jobId: job.id!, removeOnComplete: true });
      },
      { connection: connectionOptions(redisUrl!) },
    );

    await queue.add('order.poll', {}, { jobId: 'active-id', removeOnComplete: true });
    await waitFor(() => runs >= 1);
    await wait(300); // give a wrongly-accepted duplicate time to run

    expect(runs).toBe(1);
  });

  it('accepts a new id added from the handler', async () => {
    const processed: string[] = [];
    worker = new Worker(
      queueName,
      async (job) => {
        processed.push(job.id ?? 'no-id');
        if (!(job.data as { second?: boolean }).second) {
          await queue.add('order.poll', { second: true }, { jobId: 'new-id', removeOnComplete: true });
        }
      },
      { connection: connectionOptions(redisUrl!) },
    );

    await queue.add('order.poll', {}, { jobId: 'first-id', removeOnComplete: true });
    await waitFor(() => processed.length === 2);

    expect(processed).toEqual(['first-id', 'new-id']);
  });

  it('runs a repeatable job more than once', async () => {
    let runs = 0;
    worker = new Worker(
      queueName,
      async (job) => {
        if (job.name === 'order.reconcile') runs += 1;
      },
      { connection: connectionOptions(redisUrl!) },
    );

    await queue.add('order.reconcile', {}, { repeat: { every: 200 } });
    await waitFor(() => runs >= 2);

    expect(runs).toBeGreaterThanOrEqual(2);
  });
});