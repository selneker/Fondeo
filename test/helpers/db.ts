import type { PrismaClient } from '@prisma/client';

/**
 * E2E tests write to a real PostgreSQL database and TRUNCATE it between tests.
 * They only ever use TEST_DATABASE_URL: using DATABASE_URL here could wipe a dev database.
 */
export function testDatabaseUrl(): string {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) {
    throw new Error(
      'TEST_DATABASE_URL is not set. E2E tests need a disposable PostgreSQL database, e.g. ' +
        'TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/fondeo_test',
    );
  }
  const url = new URL(raw);
  const database = url.pathname.replace(/^\//, '');
  const localHost = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (!localHost || !database.endsWith('_test')) {
    throw new Error(
      `Refusing to run e2e tests against ${url.hostname}${url.pathname}: ` +
        'the database must be on localhost and its name must end with "_test".',
    );
  }
  return raw;
}

/** Empties every table of the disposable test database. */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (rows.length === 0) return;
  const tables = rows.map((row) => `"${row.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} CASCADE`);
}
