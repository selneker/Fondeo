import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const waitlistSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  whatsapp: z.string().trim().min(6).max(30).optional(),
  email: z.string().trim().toLowerCase().email().max(254),
  gamesSold: z.string().trim().max(200).optional(),
  volume: z.string().trim().max(200).optional(),
  // The cohort is server-side only: an admin sets it, a public submission cannot choose it.
  // Explicit consent is required; the timestamp is stored with the entry.
  consent: z.literal(true),
});
export class WaitlistDto extends createZodDto(waitlistSchema) {}
