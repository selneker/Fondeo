/**
 * Idempotent seed: plans, sample games/products, upstream providers and an optional super admin.
 *
 * Run with: npm run db:seed
 * Optional super admin: SEED_SUPER_ADMIN_EMAIL + SEED_SUPER_ADMIN_PASSWORD
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { hashPassword } from '../src/auth/password';

const prisma = new PrismaClient();

const plans = [
  {
    code: 'TRIAL',
    name: 'Free trial',
    description: '14 days to test the platform. Limited catalog and daily volumes.',
    priceMonthly: new Prisma.Decimal(0),
    priceYearly: new Prisma.Decimal(0),
    currency: 'USD',
    trialDays: 14,
    maxGames: 4,
    dailyPlayerChecks: 25,
    dailyTopups: 10,
    maxApiKeys: 0,
    apiAccess: false,
    nameVerification: true,
    prioritySupport: false,
    sortOrder: 0,
  },
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'For small resellers: full catalog, 100 checks and 100 top-ups per day.',
    priceMonthly: new Prisma.Decimal('4.99'),
    priceYearly: new Prisma.Decimal('49.90'),
    currency: 'USD',
    trialDays: 0,
    maxGames: null,
    dailyPlayerChecks: 100,
    dailyTopups: 100,
    maxApiKeys: 0,
    apiAccess: false,
    nameVerification: true,
    prioritySupport: false,
    sortOrder: 1,
  },
  {
    code: 'PRO',
    name: 'Pro',
    description: 'For high-volume resellers: 2000 checks and top-ups per day, API access and priority support.',
    priceMonthly: new Prisma.Decimal('9.99'),
    priceYearly: new Prisma.Decimal('99.90'),
    currency: 'USD',
    trialDays: 0,
    maxGames: null,
    dailyPlayerChecks: 2000,
    dailyTopups: 2000,
    maxApiKeys: 10,
    apiAccess: true,
    nameVerification: true,
    prioritySupport: true,
    sortOrder: 2,
  },
];

const games = [
  { code: 'FREE_FIRE', name: 'Free Fire', trialAllowed: true, sortOrder: 1 },
  { code: 'MOBILE_LEGENDS', name: 'Mobile Legends', trialAllowed: true, sortOrder: 2 },
  { code: 'PUBG_MOBILE', name: 'PUBG Mobile', trialAllowed: true, sortOrder: 3 },
  { code: 'CALL_OF_DUTY_MOBILE', name: 'Call of Duty Mobile', trialAllowed: false, sortOrder: 4 },
  { code: 'ROBLOX', name: 'Roblox', trialAllowed: false, sortOrder: 5 },
  { code: 'GENSHIN_IMPACT', name: 'Genshin Impact', trialAllowed: false, sortOrder: 6 },
];

const products = [
  { gameCode: 'FREE_FIRE', externalId: 'ff-100', name: 'Free Fire - 100 Diamonds', price: '0.85' },
  { gameCode: 'FREE_FIRE', externalId: 'ff-310', name: 'Free Fire - 310 Diamonds', price: '2.40' },
  { gameCode: 'FREE_FIRE', externalId: 'ff-520', name: 'Free Fire - 520 Diamonds', price: '3.90' },
  { gameCode: 'MOBILE_LEGENDS', externalId: 'ml-86', name: 'Mobile Legends - 86 Diamonds', price: '0.95' },
  { gameCode: 'MOBILE_LEGENDS', externalId: 'ml-172', name: 'Mobile Legends - 172 Diamonds', price: '1.85' },
  { gameCode: 'PUBG_MOBILE', externalId: 'pubg-60', name: 'PUBG Mobile - 60 UC', price: '0.90' },
  { gameCode: 'PUBG_MOBILE', externalId: 'pubg-325', name: 'PUBG Mobile - 325 UC', price: '4.50' },
];

const providers = [
  { code: 'SHOP2TOPUP', name: 'Shop2Topup', kind: 'TOPUP' as const, priority: 10, credentialEnvVar: 'SHOP2TOPUP_API_KEY' },
  { code: 'NEFERBYTE', name: 'Neferbyte', kind: 'PLAYER_LOOKUP' as const, priority: 10, credentialEnvVar: 'NEFERBYTE_API_KEY' },
];

async function main(): Promise<void> {
  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      create: plan,
      update: plan,
    });
  }

  for (const game of games) {
    await prisma.game.upsert({
      where: { code: game.code },
      create: game,
      update: game,
    });
  }

  let createdProducts = 0;
  for (const product of products) {
    const where = { upstream_externalId: { upstream: 'SHOP2TOPUP' as const, externalId: product.externalId } };
    const existing = await prisma.product.findUnique({ where });
    if (existing) continue; // Never overwrite a catalog synchronized from the provider.
    await prisma.product.create({
      data: {
        upstream: 'SHOP2TOPUP',
        externalId: product.externalId,
        gameCode: product.gameCode,
        name: product.name,
        currency: 'EUR',
        price: new Prisma.Decimal(product.price),
        minQuantity: 1,
        maxQuantity: 1,
        available: true,
      },
    });
    createdProducts += 1;
  }

  for (const provider of providers) {
    await prisma.upstreamProvider.upsert({
      where: { code: provider.code },
      create: { ...provider, enabled: true, baseUrl: null },
      update: { name: provider.name, kind: provider.kind, credentialEnvVar: provider.credentialEnvVar },
    });
  }

  const adminEmail = process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD;
  if (adminEmail) {
    if (!adminPassword || adminPassword.length < 10) {
      throw new Error('SEED_SUPER_ADMIN_PASSWORD must be at least 10 characters when SEED_SUPER_ADMIN_EMAIL is set');
    }
    await prisma.user.upsert({
      where: { email: adminEmail },
      create: {
        email: adminEmail,
        name: 'Super Admin',
        passwordHash: await hashPassword(adminPassword),
        isSuperAdmin: true,
        emailVerifiedAt: new Date(),
      },
      update: { isSuperAdmin: true, emailVerifiedAt: new Date(), passwordHash: await hashPassword(adminPassword) },
    });
    console.warn(`Super admin ensured: ${adminEmail}`);
  }

  console.warn(
    `Seed complete: ${plans.length} plans, ${games.length} games, ${createdProducts}/${products.length} new sample products, ${providers.length} providers.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
