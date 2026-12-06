import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { paginationSchema } from '../common/dto/pagination.dto';

export const productQuerySchema = paginationSchema.extend({
  gameCode: z.string().trim().max(40).optional(),
  search: z.string().trim().max(120).optional(),
  available: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((value) => (typeof value === 'string' ? value === 'true' : value)),
});
export class ProductQueryDto extends createZodDto(productQuerySchema) {}
