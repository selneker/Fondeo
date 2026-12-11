import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { MembershipRole } from '@prisma/client';
import { isValidTimezone } from '../common/timezone';

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    // The value lands in `AT TIME ZONE`: an unknown zone is a 500 on the dashboard,
    // so only a name the runtime knows is accepted.
    timezone: z
      .string()
      .trim()
      .max(64)
      .refine(isValidTimezone, { message: 'Unknown IANA time zone' })
      .optional(),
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
