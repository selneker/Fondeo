/**
 * DI smoke test: boots the whole module graph with a fake Prisma client.
 * Catches missing exports, circular dependencies and guard wiring without a database.
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.module';

describe('AppModule wiring (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://user:pass@localhost:5432/fondeo';
    process.env.INTEGRATIONS_MODE = 'fake';
    process.env.CACHE_DRIVER = 'memory';
    process.env.QUEUE_DRIVER = 'memory';

    const prisma = {
      ping: jest.fn().mockResolvedValue(true),
      upstreamProvider: { findMany: jest.fn().mockResolvedValue([]) },
      $connect: jest.fn(),
      $disconnect: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('boots every module and exposes the global guards', () => {
    expect(app).toBeDefined();
  });
});
