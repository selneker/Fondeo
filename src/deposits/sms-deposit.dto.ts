import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { SmsDepositEventStatus } from '@prisma/client';
import { paginationSchema } from '../common/dto/pagination.dto';

/** Body of the SMS forwarder callback. Our own contract: the forwarder app is not chosen yet. */
export const smsDepositSchema = z.object({
  sender: z.string().trim().min(1).max(80),
  message: z.string().min(1).max(2000),
  /** SMS reception time; defaults to the server receipt time. */
  receivedAt: z.string().datetime().optional(),
  provider: z.string().trim().min(1).max(40).optional(),
});
export class SmsDepositDto extends createZodDto(smsDepositSchema) {}

export const adminSmsEventListSchema = paginationSchema.extend({
  status: z.nativeEnum(SmsDepositEventStatus).optional(),
});
export class AdminSmsEventListDto extends createZodDto(adminSmsEventListSchema) {}
