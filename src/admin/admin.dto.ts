import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { BillingInterval, SubscriptionStatus, UpstreamKind } from '@prisma/client';
import { paginationSchema } from '../common/dto/pagination.dto';

export const adminOrganizationListSchema = paginationSchema.extend({
  search: z.string().trim().max(120).optional(),
});
export class AdminOrganizationListDto extends createZodDto(adminOrganizationListSchema) {}

export const adminSubscriptionSchema = z.object({
  planCode: z.enum(['TRIAL', 'STARTER', 'PRO']),
  status: z.nativeEnum(SubscriptionStatus).optional(),
  interval: z.nativeEnum(BillingInterval).optional(),
  currentPeriodEnd: z.coerce.date().optional(),
  // Manual (offline) payment details: reference (txid) and amount received.
  paymentReference: z.string().trim().min(1).max(120).optional(),
  amount: z.string().trim().regex(/^\d+(\.\d{1,6})?$/, 'amount must be a positive decimal').max(40).optional(),
});
export class AdminSubscriptionDto extends createZodDto(adminSubscriptionSchema) {}

const nullableLimit = z.coerce.number().int().min(0).nullable().optional();

export const quotaOverrideSchema = z
  .object({
    dailyPlayerChecks: nullableLimit,
    dailyTopups: nullableLimit,
    maxApiKeys: nullableLimit,
    maxGames: nullableLimit,
    note: z.string().max(500).nullable().optional(),
  })
  .refine(
    (value) =>
      value.dailyPlayerChecks !== undefined ||
      value.dailyTopups !== undefined ||
      value.maxApiKeys !== undefined ||
      value.maxGames !== undefined ||
      value.note !== undefined,
    { message: 'At least one override must be provided' },
  );
export class QuotaOverrideDto extends createZodDto(quotaOverrideSchema) {}

export const adminAuditLogSchema = paginationSchema.extend({
  orgId: z.string().cuid().optional(),
  action: z.string().trim().max(80).optional(),
  actorUserId: z.string().cuid().optional(),
});
export class AdminAuditLogDto extends createZodDto(adminAuditLogSchema) {}

const positiveDecimal = z
  .string()
  .trim()
  .max(40)
  .regex(/^\d+(\.\d{1,6})?$/, 'must be a positive decimal')
  .refine((value) => Number(value) > 0, 'must be greater than zero');

export const adminWalletDepositSchema = z.object({
  /** Operator transaction id (txid, MVola/Orange reference): unique. */
  reference: z.string().trim().min(1).max(120),
  amount: positiveDecimal,
  currency: z.string().trim().min(3).max(8).transform((value) => value.toUpperCase()),
  /** Units of `currency` per 1 USD (e.g. Ar/USD); use 1 when the money is already USD. */
  rate: positiveDecimal,
  note: z.string().trim().max(500).optional(),
});
export class AdminWalletDepositDto extends createZodDto(adminWalletDepositSchema) {}

export const adminWalletAdjustmentSchema = z.object({
  /** Signed: a positive value credits, a negative value debits. */
  amount: z.string().trim().max(40).regex(/^-?\d+(\.\d{1,6})?$/, 'amount must be a signed decimal'),
  note: z.string().trim().min(3).max(500),
});
export class AdminWalletAdjustmentDto extends createZodDto(adminWalletAdjustmentSchema) {}

export const updateProviderSchema = z
  .object({
    enabled: z.boolean().optional(),
    priority: z.coerce.number().int().min(1).max(1000).optional(),
    name: z.string().trim().min(2).max(80).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field must be provided' });
export class UpdateProviderDto extends createZodDto(updateProviderSchema) {}

export const createProviderSchema = z.object({
  code: z.string().trim().min(2).max(40).transform((value) => value.toUpperCase()),
  name: z.string().trim().min(2).max(80),
  kind: z.nativeEnum(UpstreamKind),
  enabled: z.boolean().optional(),
  priority: z.coerce.number().int().min(1).max(1000).optional(),
});
export class CreateProviderDto extends createZodDto(createProviderSchema) {}
