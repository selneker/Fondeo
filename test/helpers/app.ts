import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.module';
import { EntitlementsService } from '../../src/subscriptions/entitlements.service';
import { QueuePort } from '../../src/queue/queue.port';
import { testDatabaseUrl } from './db';

export const TEST_PEPPER = 'test-pepper-0123456789abcdef0123456789abcdef';

/** Boots the real application (real Prisma, global guards) the way src/main.ts does. */
export async function createTestApp(): Promise<INestApplication> {
  process.env.NODE_ENV = 'test';
  // A concurrency test opens several interactive transactions at once; the default
  // Prisma pool on a 2-core machine is ~5, so raise it for the disposable test DB.
  const url = new URL(testDatabaseUrl());
  if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '20');
  process.env.DATABASE_URL = url.toString();
  process.env.INTEGRATIONS_MODE = 'fake';
  process.env.CACHE_DRIVER = 'memory';
  process.env.QUEUE_DRIVER = 'memory';
  process.env.API_KEY_PEPPER = TEST_PEPPER;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    rawBody: true,
    bodyParser: false,
  });
  app.useBodyParser('json', { limit: '1mb' });
  app.use(cookieParser());
  app.setGlobalPrefix('v1');
  await app.init();
  return app;
}

export function prismaOf(app: INestApplication): PrismaService {
  return app.get(PrismaService);
}

/** Entitlements are cached for 15s in memory; a mutated subscription must not leak into the next test. */
export function clearEntitlements(app: INestApplication, orgIds: string[]): void {
  const entitlements = app.get(EntitlementsService);
  for (const orgId of orgIds) entitlements.invalidate(orgId);
}

/** Order creation is asynchronous in the in-memory queue; let it finish before truncating tables. */
export async function drainQueue(app: INestApplication): Promise<void> {
  await app.get<QueuePort>('QUEUE_PROVIDER').drain();
}
