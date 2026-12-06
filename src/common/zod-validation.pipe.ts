import { createZodValidationPipe } from 'nestjs-zod';
import { ZodError } from 'zod';
import { AppError, ERROR_CODES } from './errors';

/**
 * Global validation pipe with the platform error contract:
 * malformed payloads become 422 VALIDATION_ERROR with per-field issues.
 */
export const AppZodValidationPipe = createZodValidationPipe({
  createValidationException: (error: unknown): Error => {
    const issues =
      error instanceof ZodError
        ? error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
        : [];
    return new AppError(ERROR_CODES.VALIDATION_ERROR, 'Request payload is invalid', {
      details: issues.length > 0 ? { issues } : undefined,
    });
  },
});
