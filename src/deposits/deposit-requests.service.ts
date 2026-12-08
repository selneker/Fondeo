import { Injectable } from '@nestjs/common';
import { DepositRequest, DepositRequestStatus, MobileOperator, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { WalletService, floorAmount } from '../wallet/wallet.service';
import { AppError, ERROR_CODES } from '../common/errors';
import { paginated, paginationArgs } from '../common/pagination';
import type { PaginationQuery } from '../common/pagination';

const MOBILE_WINDOW_MS = 60 * 60_000;
const USDT_WINDOW_MS = 24 * 60 * 60_000;
/** Mobile money is declared and credited in Ariary; the SMS amount is compared to it. */
const MOBILE_CURRENCY = 'MGA';
/** A USDT request uses the base amount plus a unique 1..999 micro-USD suffix. */
const USDT_SUFFIX_RANGE = 999;

export interface CreateDepositRequestInput {
  method: 'MOBILE_MONEY' | 'USDT_BEP20';
  operator?: MobileOperator;
  payerNumber?: string;
  payerName?: string;
  amount?: string;
  note?: string;
}

export interface ApproveDepositInput {
  reference: string;
  amount: string;
  currency: string;
  rate: string;
  note?: string;
}

export interface DepositRequestListQuery extends PaginationQuery {
  status?: DepositRequestStatus;
  orgId?: string;
}

@Injectable()
export class DepositRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
  ) {}

  /** Opens a deposit request: 60 min for mobile money, 24 h for USDT. */
  async request(orgId: string, actorUserId: string | undefined, input: CreateDepositRequestInput) {
    const request =
      input.method === 'MOBILE_MONEY'
        ? await this.createMobileRequest(orgId, actorUserId, input)
        : await this.createUsdtRequest(orgId, actorUserId, input);

    await this.audit.record({
      orgId,
      actorUserId,
      action: 'wallet.deposit_requested',
      targetType: 'deposit_request',
      targetId: request.id,
      metadata: { method: request.method, status: request.status },
    });
    return this.serialize(request);
  }

  private async createMobileRequest(
    orgId: string,
    actorUserId: string | undefined,
    input: CreateDepositRequestInput,
  ): Promise<DepositRequest> {
    const operator = input.operator!;
    const number = input.payerNumber!.trim();
    const expectedAmount = new Prisma.Decimal(input.amount!);
    const expiresAt = new Date(Date.now() + MOBILE_WINDOW_MS);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const claim = await tx.payerNumber.findUnique({ where: { operator_number: { operator, number } } });
        if (claim && claim.orgId !== orgId) {
          // The number belongs to another organization: never take it silently.
          return tx.depositRequest.create({
            data: {
              orgId,
              createdById: actorUserId,
              method: 'MOBILE_MONEY',
              status: 'REVIEW',
              operator,
              payerNumber: number,
              payerName: input.payerName,
              expectedAmount,
              currency: MOBILE_CURRENCY,
              reviewReason: 'PAYER_NUMBER_CONFLICT',
              expiresAt,
              note: input.note,
            },
          });
        }
        if (!claim) {
          await tx.payerNumber.create({ data: { orgId, operator, number, name: input.payerName } });
        }
        return tx.depositRequest.create({
          data: {
            orgId,
            createdById: actorUserId,
            method: 'MOBILE_MONEY',
            status: 'PENDING',
            operator,
            payerNumber: number,
            payerName: input.payerName,
            expectedAmount,
            currency: MOBILE_CURRENCY,
            expiresAt,
            note: input.note,
          },
        });
      });
    } catch (error) {
      // Two organizations can race for the same number: the loser gets a REVIEW entry.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const claim = await this.prisma.payerNumber.findUnique({ where: { operator_number: { operator, number } } });
        if (claim && claim.orgId !== orgId) {
          return this.prisma.depositRequest.create({
            data: {
              orgId,
              createdById: actorUserId,
              method: 'MOBILE_MONEY',
              status: 'REVIEW',
              operator,
              payerNumber: number,
              payerName: input.payerName,
              expectedAmount,
              currency: MOBILE_CURRENCY,
              reviewReason: 'PAYER_NUMBER_CONFLICT',
              expiresAt,
              note: input.note,
            },
          });
        }
      }
      throw error;
    }
  }

  private async createUsdtRequest(
    orgId: string,
    actorUserId: string | undefined,
    input: CreateDepositRequestInput,
  ): Promise<DepositRequest> {
    const base = new Prisma.Decimal(input.amount!);
    if (base.lte(0)) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Deposit amount must be positive');
    }
    const expectedAmount = await this.uniqueUsdtAmount(base);
    return this.prisma.depositRequest.create({
      data: {
        orgId,
        createdById: actorUserId,
        method: 'USDT_BEP20',
        status: 'PENDING',
        expectedAmount,
        currency: 'USD',
        expiresAt: new Date(Date.now() + USDT_WINDOW_MS),
        note: input.note,
      },
    });
  }

  /** Adds a unique micro-USD suffix so one USDT transfer identifies one request. */
  private async uniqueUsdtAmount(base: Prisma.Decimal): Promise<Prisma.Decimal> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const suffix = Math.floor(Math.random() * USDT_SUFFIX_RANGE) + 1;
      const amount = floorAmount(base.add(new Prisma.Decimal(suffix).div(1_000_000)));
      const clash = await this.prisma.depositRequest.findFirst({
        where: {
          method: 'USDT_BEP20',
          status: { in: ['PENDING', 'REVIEW'] },
          expectedAmount: amount,
        },
        select: { id: true },
      });
      if (!clash) return amount;
    }
    throw new AppError(ERROR_CODES.CONFLICT, 'Could not allocate a unique deposit amount, retry');
  }

  async list(orgId: string, query: DepositRequestListQuery = {}) {
    await this.expireStale(orgId);
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.DepositRequestWhereInput = {
      orgId,
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.depositRequest.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.depositRequest.count({ where }),
    ]);
    return paginated(rows.map((row) => this.serialize(row)), total, page, pageSize);
  }

  async get(orgId: string, id: string) {
    await this.expireStale(orgId);
    const request = await this.prisma.depositRequest.findFirst({ where: { id, orgId } });
    if (!request) throw AppError.notFound('Deposit request', id);
    return this.serialize(request);
  }

  async listAll(query: DepositRequestListQuery = {}) {
    await this.expireStale();
    const { skip, take, page, pageSize } = paginationArgs(query);
    const where: Prisma.DepositRequestWhereInput = {
      ...(query.orgId ? { orgId: query.orgId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.depositRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { organization: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.depositRequest.count({ where }),
    ]);
    return paginated(rows.map((row) => this.serialize(row)), total, page, pageSize);
  }

  /** Phase 1: an administrator records the deposit and credits it, atomically. */
  async approve(id: string, actorUserId: string, input: ApproveDepositInput) {
    await this.expireStale();
    const request = await this.prisma.depositRequest.findUnique({ where: { id } });
    if (!request) throw AppError.notFound('Deposit request', id);
    if (request.status !== 'PENDING' && request.status !== 'REVIEW') {
      throw new AppError(ERROR_CODES.CONFLICT, 'This deposit request was already decided', {
        details: { status: request.status },
      });
    }
    // A mobile-money request can only be credited to the organization that owns the number.
    if (request.method === 'MOBILE_MONEY') {
      const claim = await this.prisma.payerNumber.findUnique({
        where: { operator_number: { operator: request.operator!, number: request.payerNumber! } },
      });
      if (!claim || claim.orgId !== request.orgId) {
        throw new AppError(ERROR_CODES.CONFLICT, 'The payer number is not claimed by this organization', {
          details: { operator: request.operator, payerNumber: request.payerNumber },
        });
      }
    }

    // A payer may overpay to cover withdrawal fees, never underpay the declared amount.
    if (request.method === 'MOBILE_MONEY' && request.expectedAmount) {
      if (input.currency !== request.currency) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          `This mobile-money deposit must be recorded in ${request.currency}`,
        );
      }
      const received = new Prisma.Decimal(input.amount);
      if (received.lt(request.expectedAmount)) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          `Received ${received.toFixed(0)} ${request.currency} is below the declared ${request.expectedAmount.toFixed(0)} ${request.currency}`,
          { details: { declared: request.expectedAmount.toFixed(0), received: received.toFixed(0) } },
        );
      }
    }

    try {
      const deposit = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.depositRequest.updateMany({
          where: { id, status: request.status },
          data: {
            status: 'CREDITED',
            decidedById: actorUserId,
            decidedAt: new Date(),
            depositReference: input.reference,
            note: input.note ?? request.note,
          },
        });
        if (claimed.count !== 1) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This deposit request was already decided');
        }
        return this.wallet.deposit(
          request.orgId,
          {
            reference: input.reference,
            amount: input.amount,
            currency: input.currency,
            rate: input.rate,
            note: input.note,
          },
          actorUserId,
          tx,
        );
      });
      await this.audit.record({
        orgId: request.orgId,
        actorUserId,
        action: 'wallet.deposit_approved',
        targetType: 'deposit_request',
        targetId: id,
        metadata: { reference: input.reference, amount: input.amount, currency: input.currency, rate: input.rate },
      });
      return { request: this.serialize(await this.prisma.depositRequest.findUniqueOrThrow({ where: { id } })), deposit };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(ERROR_CODES.CONFLICT, `Deposit reference "${input.reference}" was already recorded`);
      }
      throw error;
    }
  }

  async reject(id: string, actorUserId: string, note: string) {
    await this.expireStale();
    const request = await this.prisma.depositRequest.findUnique({ where: { id } });
    if (!request) throw AppError.notFound('Deposit request', id);
    const claimed = await this.prisma.depositRequest.updateMany({
      where: { id, status: { in: ['PENDING', 'REVIEW'] } },
      data: { status: 'REJECTED', decidedById: actorUserId, decidedAt: new Date(), note },
    });
    if (claimed.count !== 1) {
      throw new AppError(ERROR_CODES.CONFLICT, 'This deposit request was already decided');
    }
    await this.audit.record({
      orgId: request.orgId,
      actorUserId,
      action: 'wallet.deposit_rejected',
      targetType: 'deposit_request',
      targetId: id,
      metadata: { note },
    });
    return this.serialize(await this.prisma.depositRequest.findUniqueOrThrow({ where: { id } }));
  }

  async listPayerNumbers(query: PaginationQuery = {}) {
    const { skip, take, page, pageSize } = paginationArgs(query);
    const [rows, total] = await Promise.all([
      this.prisma.payerNumber.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { organization: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.payerNumber.count(),
    ]);
    return paginated(rows, total, page, pageSize);
  }

  async releasePayerNumber(id: string, actorUserId: string) {
    const claim = await this.prisma.payerNumber.findUnique({ where: { id } });
    if (!claim) throw AppError.notFound('Payer number', id);
    await this.prisma.payerNumber.delete({ where: { id } });
    await this.audit.record({
      orgId: claim.orgId,
      actorUserId,
      action: 'admin.payer_number_released',
      targetType: 'payer_number',
      targetId: id,
      metadata: { operator: claim.operator, number: claim.number },
    });
    return { released: true as const };
  }

  /** Lazy expiration: no scheduler needed for the beta. */
  private async expireStale(orgId?: string): Promise<void> {
    await this.prisma.depositRequest.updateMany({
      where: {
        status: { in: ['PENDING', 'REVIEW'] },
        expiresAt: { lte: new Date() },
        ...(orgId ? { orgId } : {}),
      },
      data: { status: 'EXPIRED' },
    });
  }

  private serialize<T extends DepositRequest>(request: T) {
    return {
      ...request,
      expectedAmount: request.expectedAmount ? request.expectedAmount.toFixed(6) : null,
    };
  }
}