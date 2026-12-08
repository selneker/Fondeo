import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { DepositRequestStatus, MobileOperator } from '@prisma/client';
import { paginationSchema } from '../common/dto/pagination.dto';

const decimal = z
  .string()
  .trim()
  .max(40)
  .regex(/^\d+(\.\d{1,6})?$/, 'must be a positive decimal');

export const createDepositRequestSchema = z
  .object({
    method: z.enum(['MOBILE_MONEY', 'USDT_BEP20']),
    operator: z.nativeEnum(MobileOperator).optional(),
    payerNumber: z.string().trim().min(6).max(30).optional(),
    payerName: z.string().trim().min(2).max(80).optional(),
    /** Amount the payer will send: declared MGA for mobile money, base USD for USDT. */
    amount: decimal.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.method === 'MOBILE_MONEY') {
      if (!value.operator) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['operator'], message: 'operator is required for mobile money' });
      }
      if (!value.payerNumber) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['payerNumber'],
          message: 'payerNumber is required for mobile money',
        });
      }
      if (!value.amount) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amount'], message: 'amount is required for mobile money' });
      } else if (!/^\d+$/.test(value.amount)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amount'],
          message: 'mobile money amount must be a whole number of Ariary',
        });
      }
    }
    if (value.method === 'USDT_BEP20' && !value.amount) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amount'], message: 'amount is required for USDT' });
    }
  });
export class CreateDepositRequestDto extends createZodDto(createDepositRequestSchema) {}

export const adminApproveDepositSchema = z.object({
  /** Operator transaction id, unique per organization (txid, MVola/Orange reference). */
  reference: z.string().trim().min(1).max(120),
  /** Amount actually received, in `currency`. */
  amount: decimal,
  currency: z.string().trim().min(3).max(8).transform((value) => value.toUpperCase()),
  /** Units of `currency` per 1 USD; 1 when the money is already USD. */
  rate: decimal,
  note: z.string().trim().max(500).optional(),
});
export class AdminApproveDepositDto extends createZodDto(adminApproveDepositSchema) {}

export const adminRejectDepositSchema = z.object({
  note: z.string().trim().min(3).max(500),
});
export class AdminRejectDepositDto extends createZodDto(adminRejectDepositSchema) {}

export const adminDepositListSchema = paginationSchema.extend({
  status: z.nativeEnum(DepositRequestStatus).optional(),
  orgId: z.string().cuid().optional(),
});
export class AdminDepositListDto extends createZodDto(adminDepositListSchema) {}