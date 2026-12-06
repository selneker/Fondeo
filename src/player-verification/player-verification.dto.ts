import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { paginationSchema } from '../common/dto/pagination.dto';

export const playerCheckSchema = z.object({
  gameCode: z.string().trim().min(2).max(40).transform((value) => value.toUpperCase()),
  playerId: z.string().trim().min(3).max(64),
  // Required by some games (Mobile Legends zone, etc.).
  server: z.string().trim().min(1).max(32).optional(),
});
export class PlayerCheckDto extends createZodDto(playerCheckSchema) {}

export const playerCheckHistorySchema = paginationSchema.extend({
  gameCode: z.string().trim().max(40).optional(),
  playerId: z.string().trim().max(64).optional(),
});
export class PlayerCheckHistoryDto extends createZodDto(playerCheckHistorySchema) {}
