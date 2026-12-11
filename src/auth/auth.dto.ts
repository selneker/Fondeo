import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
  name: z.string().trim().min(2).max(80),
  organizationName: z.string().trim().min(2).max(80),
  // Beta is invite-only: required when REGISTRATION_MODE=invite.
  invitationCode: z.string().trim().min(8).max(200).optional(),
});
export class RegisterDto extends createZodDto(registerSchema) {}

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
});
export class LoginDto extends createZodDto(loginSchema) {}

export const verifyEmailSchema = z.object({ token: z.string().min(10).max(512) });
export class VerifyEmailDto extends createZodDto(verifyEmailSchema) {}

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});
export class ForgotPasswordDto extends createZodDto(forgotPasswordSchema) {}

export const resetPasswordSchema = z.object({
  token: z.string().min(10).max(512),
  password: z.string().min(10).max(128),
});
export class ResetPasswordDto extends createZodDto(resetPasswordSchema) {}

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    // Only http(s): `z.string().url()` alone accepts javascript:, data: and vbscript:,
    // which turns any future render into an XSS sink (an <a href>, not just an <img>).
    avatarUrl: z
      .string()
      .url()
      .max(500)
      .refine((value) => /^https?:\/\//i.test(value), {
        message: 'Avatar URL must start with http:// or https://',
      })
      .nullable()
      .optional(),
  })
  .refine((value) => value.name !== undefined || value.avatarUrl !== undefined, {
    message: 'At least one field must be provided',
  });
export class UpdateProfileDto extends createZodDto(updateProfileSchema) {}

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(10).max(128),
});
export class ChangePasswordDto extends createZodDto(changePasswordSchema) {}
