import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { ApiKeyScope } from '@prisma/client';

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(60),
  scopes: z.array(z.nativeEnum(ApiKeyScope)).min(1).max(3).optional(),
  expiresAt: z.coerce.date().optional(),
});
export class CreateApiKeyDto extends createZodDto(createApiKeySchema) {}

export const apiKeyUsageQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).optional(),
});
export class ApiKeyUsageQueryDto extends createZodDto(apiKeyUsageQuerySchema) {}
