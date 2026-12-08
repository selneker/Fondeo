import type { PrismaClient } from '@prisma/client';
import { generateApiKey, sha256 } from '../../src/auth/token';
import { TEST_PEPPER } from './app';

const DAY = 86_400_000;
const future = () => new Date(Date.now() + 30 * DAY);
const past = () => new Date(Date.now() - DAY);

export interface TenantFixture {
  orgA: string;
  orgB: string;
  ownerA: string;
  adminA: string;
  memberA: string;
  ownerB: string;
  superAdmin: string;
  unverifiedAdminA: string;
  tokens: {
    ownerA: string;
    adminA: string;
    memberA: string;
    ownerB: string;
    unverifiedAdminA: string;
    revokedSession: string;
    expiredSession: string;
    super: string;
  };
  keys: {
    writeA: string;
    writeAId: string;
    readA: string;
    writeB: string;
    writeBId: string;
    revokedB: string;
    expiredB: string;
  };
  orderA: string;
  orderA2: string;
  orderB: string;
  checkA: string;
  checkB: string;
}

/** Two isolated organizations with everything the scenarios need. */
export async function seedTenants(prisma: PrismaClient): Promise<TenantFixture> {
  await prisma.plan.createMany({
    data: [
      {
        id: 'plan_starter',
        code: 'STARTER',
        name: 'Starter',
        currency: 'USD',
        priceMonthly: 4.99,
        dailyPlayerChecks: 100,
        dailyTopups: 50,
        maxGames: 5,
        maxApiKeys: 3,
        apiAccess: true,
        nameVerification: true,
      },
      {
        id: 'plan_pro',
        code: 'PRO',
        name: 'Pro',
        currency: 'USD',
        priceMonthly: 9.99,
        dailyPlayerChecks: 1000,
        dailyTopups: 500,
        maxGames: null,
        maxApiKeys: 10,
        apiAccess: true,
        nameVerification: true,
      },
    ],
  });

  await prisma.game.createMany({
    data: [
      { code: 'MLBB', name: 'Mobile Legends', enabled: true, trialAllowed: true },
      { code: 'FREE_FIRE', name: 'Free Fire', enabled: true, trialAllowed: true },
    ],
  });
  await prisma.product.createMany({
    data: [
      {
        upstream: 'SHOP2TOPUP',
        externalId: 'mlbb-100',
        gameCode: 'MLBB',
        name: 'MLBB 100 diamonds',
        currency: 'USD',
        price: 10,
        minQuantity: 1,
        maxQuantity: 10,
      },
      {
        upstream: 'SHOP2TOPUP',
        externalId: 'ff-100',
        gameCode: 'FREE_FIRE',
        name: 'Free Fire 100 diamonds',
        currency: 'USD',
        price: 5,
        minQuantity: 1,
        maxQuantity: 10,
      },
    ],
  });

  await prisma.user.createMany({
    data: [
      { id: 'user_owner_a', email: 'owner-a@example.test', name: 'Owner A', emailVerifiedAt: new Date() },
      { id: 'user_admin_a', email: 'admin-a@example.test', name: 'Admin A', emailVerifiedAt: new Date() },
      { id: 'user_member_a', email: 'member-a@example.test', name: 'Member A', emailVerifiedAt: new Date() },
      { id: 'user_owner_b', email: 'owner-b@example.test', name: 'Owner B', emailVerifiedAt: new Date() },
      { id: 'user_unverified_a', email: 'unverified-a@example.test', name: 'Unverified A' },
      { id: 'user_super', email: 'super@example.test', name: 'Super', emailVerifiedAt: new Date(), isSuperAdmin: true },
    ],
  });

  await prisma.organization.createMany({
    data: [
      { id: 'org_a', name: 'Org A', slug: 'org-a', ownerId: 'user_owner_a' },
      { id: 'org_b', name: 'Org B', slug: 'org-b', ownerId: 'user_owner_b' },
    ],
  });

  await prisma.membership.createMany({
    data: [
      { orgId: 'org_a', userId: 'user_owner_a', role: 'OWNER' },
      { orgId: 'org_a', userId: 'user_admin_a', role: 'ADMIN' },
      { orgId: 'org_a', userId: 'user_member_a', role: 'MEMBER' },
      { orgId: 'org_a', userId: 'user_unverified_a', role: 'ADMIN' },
      { orgId: 'org_b', userId: 'user_owner_b', role: 'OWNER' },
    ],
  });

  await prisma.subscription.createMany({
    data: [
      {
        id: 'sub_a',
        orgId: 'org_a',
        planId: 'plan_starter',
        status: 'ACTIVE',
        provider: 'MANUAL',
        currentPeriodStart: past(),
        currentPeriodEnd: future(),
      },
      {
        id: 'sub_b',
        orgId: 'org_b',
        planId: 'plan_pro',
        status: 'ACTIVE',
        provider: 'MANUAL',
        currentPeriodStart: past(),
        currentPeriodEnd: future(),
      },
    ],
  });

  // Selecting a subset is what makes an unselected game refused (an empty selection means "all").
  await prisma.organizationGame.createMany({
    data: [
      { orgId: 'org_a', gameCode: 'MLBB' },
      { orgId: 'org_b', gameCode: 'MLBB' },
      { orgId: 'org_b', gameCode: 'FREE_FIRE' },
    ],
  });

  const tokens = {
    ownerA: 'session-owner-a',
    adminA: 'session-admin-a',
    memberA: 'session-member-a',
    ownerB: 'session-owner-b',
    unverifiedAdminA: 'session-unverified-a',
    revokedSession: 'session-revoked-a',
    expiredSession: 'session-expired-a',
    super: 'session-super',
  };

  await prisma.session.createMany({
    data: [
      { userId: 'user_owner_a', tokenHash: sha256(tokens.ownerA), expiresAt: future() },
      { userId: 'user_admin_a', tokenHash: sha256(tokens.adminA), expiresAt: future() },
      { userId: 'user_member_a', tokenHash: sha256(tokens.memberA), expiresAt: future() },
      { userId: 'user_owner_b', tokenHash: sha256(tokens.ownerB), expiresAt: future() },
      { userId: 'user_unverified_a', tokenHash: sha256(tokens.unverifiedAdminA), expiresAt: future() },
      { userId: 'user_owner_a', tokenHash: sha256(tokens.revokedSession), expiresAt: future(), revokedAt: past() },
      { userId: 'user_owner_a', tokenHash: sha256(tokens.expiredSession), expiresAt: past() },
      { userId: 'user_super', tokenHash: sha256('session-super'), expiresAt: future() },
    ],
  });

  const makeKey = async (orgId: string, createdById: string, scopes: Array<'READ' | 'WRITE'>, options: { revokedAt?: Date; expiresAt?: Date } = {}) => {
    const generated = generateApiKey(TEST_PEPPER);
    const row = await prisma.apiKey.create({
      data: {
        orgId,
        createdById,
        name: `key-${generated.prefix}`,
        prefix: generated.prefix,
        keyHash: generated.hash,
        scopes,
        ...options,
      },
    });
    return { id: row.id, token: generated.key };
  };

  const writeA = await makeKey('org_a', 'user_owner_a', ['WRITE']);
  const readA = await makeKey('org_a', 'user_owner_a', ['READ']);
  const writeB = await makeKey('org_b', 'user_owner_b', ['WRITE']);
  const revokedB = await makeKey('org_b', 'user_owner_b', ['WRITE'], { revokedAt: past() });
  const expiredB = await makeKey('org_b', 'user_owner_b', ['WRITE'], { expiresAt: past() });

  await prisma.order.createMany({
    data: [
      {
        id: 'order_a_1',
        orgId: 'org_a',
        idempotencyKey: 'seed-a-1',
        upstream: 'SHOP2TOPUP',
        gameCode: 'MLBB',
        productExternalId: 'mlbb-100',
        playerId: 'playerA1',
        quantity: 1,
        costPrice: 10,
        salePrice: 10,
        unitPrice: 10,
        totalPrice: 10,
        currency: 'USD',
      },
      {
        id: 'order_a_2',
        orgId: 'org_a',
        idempotencyKey: 'seed-a-2',
        upstream: 'SHOP2TOPUP',
        gameCode: 'MLBB',
        productExternalId: 'mlbb-100',
        playerId: 'playerA2',
        quantity: 1,
        costPrice: 10,
        salePrice: 10,
        unitPrice: 10,
        totalPrice: 10,
        currency: 'USD',
      },
      {
        id: 'order_b_1',
        orgId: 'org_b',
        idempotencyKey: 'seed-b-1',
        upstream: 'SHOP2TOPUP',
        gameCode: 'MLBB',
        productExternalId: 'mlbb-100',
        playerId: 'playerB1',
        quantity: 1,
        costPrice: 10,
        salePrice: 10,
        unitPrice: 10,
        totalPrice: 10,
        currency: 'USD',
      },
    ],
  });

  await prisma.playerCheck.createMany({
    data: [
      { id: 'check_a_1', orgId: 'org_a', userId: 'user_owner_a', gameCode: 'MLBB', playerId: 'playerA1', nickname: 'NickA', provider: 'FAKE' },
      { id: 'check_b_1', orgId: 'org_b', userId: 'user_owner_b', gameCode: 'MLBB', playerId: 'playerB1', nickname: 'NickB', provider: 'FAKE' },
    ],
  });

  return {
    orgA: 'org_a',
    orgB: 'org_b',
    ownerA: 'user_owner_a',
    adminA: 'user_admin_a',
    memberA: 'user_member_a',
    ownerB: 'user_owner_b',
    superAdmin: 'user_super',
    unverifiedAdminA: 'user_unverified_a',
    tokens,
    keys: {
      writeA: writeA.token,
      writeAId: writeA.id,
      readA: readA.token,
      writeB: writeB.token,
      writeBId: writeB.id,
      revokedB: revokedB.token,
      expiredB: expiredB.token,
    },
    orderA: 'order_a_1',
    orderA2: 'order_a_2',
    orderB: 'order_b_1',
    checkA: 'check_a_1',
    checkB: 'check_b_1',
  };
}

/**
 * Funds an organization's wallet with a matching DEPOSIT entry, so order creation
 * (which debits at creation) has a balance to draw from. Ledger and balance stay consistent.
 */
export async function fundWallet(
  prisma: PrismaClient,
  orgId: string,
  amount: string | number = '1000',
): Promise<void> {
  const wallet = await prisma.wallet.create({ data: { orgId, currency: 'USD', balance: amount } });
  await prisma.walletEntry.create({
    data: {
      orgId,
      walletId: wallet.id,
      type: 'DEPOSIT',
      amount,
      balanceAfter: amount,
      currency: 'USD',
      refType: 'seed',
      refId: `seed-${orgId}`,
    },
  });
}
