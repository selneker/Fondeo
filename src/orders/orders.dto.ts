import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { OrderStatus } from '@prisma/client';
import { paginationSchema } from '../common/dto/pagination.dto';

export const createOrderSchema = z.object({
  gameCode: z.string().trim().min(2).max(40).transform((value) => value.toUpperCase()),
  productExternalId: z.string().trim().min(1).max(120),
  playerId: z.string().trim().min(3).max(64),
  // Zone/server id for games that require one (Mobile Legends).
  server: z.string().trim().min(1).max(32).optional(),
  quantity: z.coerce.number().int().min(1).max(100).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  metadata: z.record(z.unknown()).optional(),
});
export class CreateOrderDto extends createZodDto(createOrderSchema) {}

export const orderListSchema = paginationSchema.extend({
  status: z.nativeEnum(OrderStatus).optional(),
  gameCode: z.string().trim().max(40).optional(),
  playerId: z.string().trim().max(64).optional(),
  search: z.string().trim().max(120).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export class OrderListDto extends createZodDto(orderListSchema) {}

export const dashboardQuerySchema = z.object({
  range: z.enum(['today', '7d', '30d']).optional(),
  gameCode: z.string().trim().max(40).optional(),
});
export class DashboardQueryDto extends createZodDto(dashboardQuerySchema) {}
