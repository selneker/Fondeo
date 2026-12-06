import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export class PaginationDto extends createZodDto(paginationSchema) {}
