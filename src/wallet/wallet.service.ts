import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MobileOperator, Prisma, Wallet, WalletDeposit, WalletEntry, WalletEntryType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AppError, ERROR_CODES } from '../common/errors';
import { PaginationQuery, paginated, paginationArgs } from '../common/pagination';
import { InjectConfig } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';

/** The wallet and the catalog share one currency; a product priced in another is refused. */
export const WALLET_CURRENCY = 'USD';

export type Money = string | number | Prisma.Decimal;

/** Floors a money value to 6 decimals: never rounds up, so a credit can never invent funds. */
export function floorAmount(value: Money): Prisma.Decimal {
  return new Prisma.Decimal(value).mul(1_000_000).floor().div(1_000_000);
}

/** Converts an offline amount (Ar, EUR…) to USD at the recorded rate, floored to 6 decimals. */
export function convertToUsd(amount: Money, rate: Money): Prisma.Decimal {
  const divisor = new Prisma.Decimal(rate);
  if (divisor.lte(0)) throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Exchange rate must be positive');
  return floorAmount(new Prisma.Decimal(amount).div(divisor));
}

export interface WalletMovement {
  type: WalletEntryType;
  amount: Money;
  /** Idempotency key of the movement: "order"/<id>, "deposit"/<reference>, "refund"/<orderId>… */
  refType: string;
  refId: string;
  actorUserId?: string;
  note?: string;
  currency?: string;
  /** Run inside the caller's transaction so a debit + quota + order stay atomic. */
  client?: Prisma.TransactionClient;
}

export interface WalletMovementResult {
  entry: WalletEntry;
  replayed: boolean;
}

export interface WalletSummary {
  organizationId: string;
  currency: string;
  balance: string;
}

export interface DepositInstructions {
  usdt: { network: 'BEP20'; address: string | null };
  mobileMoney: Array<{ operator: MobileOperator; number: string }>;
}

export interface WalletDepositInput {
  /** Operator transaction id (txid, MVola/Orange reference): unique, the deposit cannot be recorded twice. */
  reference: string;
  amount: Money;
  /** Currency the money was received in (USDT, MGA…). */
  currency: string;
  /** Units of `currency` per 1 USD (MGA/USD…); 1 when the money is already in USD. */
  rate: Money;
  note?: string;
}

export interface WalletAdjustmentInput {
  /** Signed: a positive value credits, a negative value debits. */
  amount: Money;
  /** Mandatory reason for the manual correction. */
  note: string;
}

@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  /** Reads the balance without creating a wallet row. */
  async summary(orgId: string): Promise<WalletSummary> {
    const wallet = await this.prisma.wallet.findUnique({ where: { orgId } });
    return {
      organizationId: orgId,
      currency: wallet?.currency ?? WALLET_CURRENCY,
      balance: (wallet?.balance ?? new Prisma.Decimal(0)).toFixed(6),
    };
  }

  /** Deposit destinations are environment data: the panel never hard-codes an address. */
  depositInstructions(): DepositInstructions {
    const mobileMoney: DepositInstructions['mobileMoney'] = [];
    if (this.config.depositMvolaNumber) {
      mobileMoney.push({ operator: 'MVOLA', number: this.config.depositMvolaNumber });
    }
    if (this.config.depositOrangeNumber) {
      mobileMoney.push({ operator: 'ORANGE_MONEY', number: this.config.depositOrangeNumber });
    }
    return {
      usdt: { network: 'BEP20', address: this.config.depositUsdtBep20Address ?? null },
      mobileMoney,
    };
  }

  /**
   * Advisory balance pre-check so an obviously unfunded order is refused before any
   * upstream call. The authoritative guard stays the conditional debit in `move`.
   */
  async assertCanDebit(orgId: string, amount: Money): Promise<void> {
    const required = new Prisma.Decimal(amount);
    const wallet = await this.prisma.wallet.findUnique({ where: { orgId }, select: { balance: true } });
    const available = wallet?.balance ?? new Prisma.Decimal(0);
    if (available.lt(required)) {
      throw new AppError(ERROR_CODES.INSUFFICIENT_FUNDS, 'Insufficient wallet balance', {
        details: { available: available.toFixed(6), required: required.toFixed(6) },
      });
    }
  }

  async entries(orgId: string, query: PaginationQuery = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const [rows, total] = await Promise.all([
      this.prisma.walletEntry.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.walletEntry.count({ where: { orgId } }),
    ]);
    return paginated(rows.map((entry) => this.serialize(entry)), total, page, pageSize);
  }

  /** Offline deposits recorded for this organization, newest first. */
  async deposits(orgId: string, query: PaginationQuery = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const [rows, total] = await Promise.all([
      this.prisma.walletDeposit.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.walletDeposit.count({ where: { orgId } }),
    ]);
    return paginated(rows.map((deposit) => this.serializeDeposit(deposit)), total, page, pageSize);
  }

  /** Sum of every organization balance, per currency (the platform's internal liability). */
  async totals(): Promise<Array<{ currency: string; total: string }>> {
    const rows = await this.prisma.wallet.groupBy({ by: ['currency'], _sum: { balance: true } });
    return rows.map((row) => ({
      currency: row.currency,
      total: (row._sum.balance ?? new Prisma.Decimal(0)).toFixed(6),
    }));
  }

  /**
   * Records an administrator's offline top-up (USDT BEP20, MVola, Orange Money…) and
   * credits the wallet in one transaction. The reference is unique, so the same
   * payment can never be credited twice.
   */
  async deposit(
    orgId: string,
    input: WalletDepositInput,
    actorUserId?: string,
    client?: Prisma.TransactionClient,
  ) {
    const amount = new Prisma.Decimal(input.amount);
    if (amount.lte(0)) throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Deposit amount must be positive');
    const rate = new Prisma.Decimal(input.rate);
    const amountUsd = convertToUsd(amount, rate);
    if (amountUsd.lte(0)) {
      throw new AppError(
        ERROR_CODES.VALIDATION_ERROR,
        `Deposit of ${input.amount} ${input.currency} at rate ${input.rate} converts to 0 USD; increase the amount or fix the rate`,
      );
    }

    const run = async (tx: Prisma.TransactionClient) => {
      const created = await tx.walletDeposit.create({
        data: {
          orgId,
          reference: input.reference,
          originalAmount: amount,
          originalCurrency: input.currency.trim().toUpperCase(),
          rate,
          amountUsd,
          actorUserId,
          note: input.note,
        },
      });
      const credited = await this.credit(orgId, {
        type: 'DEPOSIT',
        amount: amountUsd,
        refType: 'deposit',
        refId: input.reference,
        actorUserId,
        note: input.note,
        client: tx,
      });
      return { deposit: created, entry: credited.entry };
    };

    try {
      const { deposit, entry } = client ? await run(client) : await this.prisma.$transaction(run);
      return { deposit: this.serializeDeposit(deposit), entry: this.serialize(entry) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(ERROR_CODES.CONFLICT, `Deposit reference "${input.reference}" was already recorded`);
      }
      throw error;
    }
  }

  /** Manual correction with a mandatory reason; a debit cannot make the wallet negative. */
  async adjust(orgId: string, input: WalletAdjustmentInput, actorUserId?: string) {
    const amount = floorAmount(input.amount);
    if (amount.isZero()) throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Adjustment amount cannot be zero');
    const movement: WalletMovement = {
      type: 'ADJUSTMENT',
      amount: amount.abs(),
      refType: 'adjustment',
      refId: randomUUID(),
      actorUserId,
      note: input.note,
    };
    const result = await (amount.gt(0) ? this.credit(orgId, movement) : this.debit(orgId, movement));
    return { entry: this.serialize(result.entry), replayed: result.replayed };
  }

  /** Adds funds (deposit, refund, positive adjustment). */
  credit(orgId: string, movement: WalletMovement): Promise<WalletMovementResult> {
    return this.apply(orgId, movement, 1);
  }

  /** Removes funds (order debit, negative adjustment); fails with INSUFFICIENT_FUNDS rather than going negative. */
  debit(orgId: string, movement: WalletMovement): Promise<WalletMovementResult> {
    return this.apply(orgId, movement, -1);
  }

  /**
   * One movement = one atomic (balance update + ledger entry). `(refType, refId, type)`
   * is unique, so re-applying the same reference replays the first result instead of
   * moving the balance twice.
   */
  private async apply(orgId: string, movement: WalletMovement, direction: 1 | -1): Promise<WalletMovementResult> {
    const amount = floorAmount(movement.amount);
    if (amount.lte(0)) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, `${direction > 0 ? 'Credit' : 'Debit'} amount must be positive`);
    }
    if (!movement.refType || !movement.refId) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'A wallet movement needs a reference type and id');
    }

    const run = async (db: Prisma.TransactionClient): Promise<WalletMovementResult> => {
      const key = { orgId, refType: movement.refType, refId: movement.refId, type: movement.type };
      const replay = await db.walletEntry.findUnique({ where: { orgId_refType_refId_type: key } });
      if (replay) return { entry: replay, replayed: true };

      const wallet = await this.ensure(db, orgId, movement.currency ?? WALLET_CURRENCY);
      const balanceAfter = await this.move(db, orgId, amount, direction);

      const entry = await db.walletEntry.create({
        data: {
          orgId,
          walletId: wallet.id,
          type: movement.type,
          amount: direction > 0 ? amount : amount.neg(),
          balanceAfter,
          currency: wallet.currency,
          refType: movement.refType,
          refId: movement.refId,
          actorUserId: movement.actorUserId,
          note: movement.note,
        },
      });
      return { entry, replayed: false };
    };

    // Caller owns the transaction (order flow): the unique constraint aborts it, as intended.
    if (movement.client) return run(movement.client);

    try {
      return await this.prisma.$transaction(run);
    } catch (error) {
      // Two concurrent calls with the same reference: the loser replays the winner's entry.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.prisma.walletEntry.findUnique({
          where: {
            orgId_refType_refId_type: {
              orgId,
              refType: movement.refType,
              refId: movement.refId,
              type: movement.type,
            },
          },
        });
        if (existing) return { entry: existing, replayed: true };
      }
      throw error;
    }
  }

  private async ensure(db: Prisma.TransactionClient, orgId: string, currency: string): Promise<Wallet> {
    const existing = await db.wallet.findUnique({ where: { orgId } });
    if (existing) return existing;
    try {
      return await db.wallet.create({ data: { orgId, currency } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await db.wallet.findUnique({ where: { orgId } });
        if (raced) return raced;
      }
      throw error;
    }
  }

  /** The conditional UPDATE is the source of truth: a debit that would go negative updates no row. */
  private async move(
    db: Prisma.TransactionClient,
    orgId: string,
    amount: Prisma.Decimal,
    direction: 1 | -1,
  ): Promise<Prisma.Decimal> {
    const value = amount.toFixed(6);
    if (direction > 0) {
      const rows = await db.$queryRaw<Array<{ balance: Prisma.Decimal }>>`
        UPDATE "wallets" SET "balance" = "balance" + ${value}::numeric, "updatedAt" = NOW()
        WHERE "orgId" = ${orgId}
        RETURNING "balance"
      `;
      if (rows[0]) return rows[0].balance;
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Wallet row missing after ensure');
    }

    const rows = await db.$queryRaw<Array<{ balance: Prisma.Decimal }>>`
      UPDATE "wallets" SET "balance" = "balance" - ${value}::numeric, "updatedAt" = NOW()
      WHERE "orgId" = ${orgId} AND "balance" >= ${value}::numeric
      RETURNING "balance"
    `;
    if (rows[0]) return rows[0].balance;

    const wallet = await db.wallet.findUnique({ where: { orgId }, select: { balance: true } });
    throw new AppError(ERROR_CODES.INSUFFICIENT_FUNDS, 'Insufficient wallet balance', {
      details: { available: (wallet?.balance ?? new Prisma.Decimal(0)).toFixed(6), required: value },
    });
  }

  private serialize(entry: WalletEntry) {
    return {
      ...entry,
      amount: entry.amount.toFixed(6),
      balanceAfter: entry.balanceAfter.toFixed(6),
    };
  }

  private serializeDeposit(deposit: WalletDeposit) {
    return {
      ...deposit,
      originalAmount: deposit.originalAmount.toFixed(6),
      rate: deposit.rate.toFixed(6),
      amountUsd: deposit.amountUsd.toFixed(6),
    };
  }
}
