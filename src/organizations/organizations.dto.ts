import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { MembershipRole } from '@prisma/client';

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    timezone: z.string().trim().min(3).max(64).optional(),
  })
  .refine((value) => value.name !== undefined || value.timezone !== undefined, {
    message: 'At least one field must be provided',
  });
export class UpdateOrganizationDto extends createZodDto(updateOrganizationSchema) {}

export const setGamesSchema = z.object({
  gameCodes: z.array(z.string().trim().min(2).max(40)).max(50),
});
export class SetGamesDto extends createZodDto(setGamesSchema) {}

export const updateMemberRoleSchema = z.object({
  role: z.nativeEnum(MembershipRole),
});
export class UpdateMemberRoleDto extends createZodDto(updateMemberRoleSchema) {}
