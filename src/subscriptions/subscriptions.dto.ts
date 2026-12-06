import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { BillingInterval } from '@prisma/client';

export const checkoutSchema = z.object({
  planCode: z.enum(['STARTER', 'PRO']),
  interval: z.nativeEnum(BillingInterval).default(BillingInterval.MONTH),
});
export class CheckoutDto extends createZodDto(checkoutSchema) {}
