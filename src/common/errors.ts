export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  SUBSCRIPTION_REQUIRED: 'SUBSCRIPTION_REQUIRED',
  FEATURE_NOT_AVAILABLE: 'FEATURE_NOT_AVAILABLE',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  API_KEY_INVALID: 'API_KEY_INVALID',
  API_KEY_REVOKED: 'API_KEY_REVOKED',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  BILLING_ERROR: 'BILLING_ERROR',
  ORDER_NOT_RETRYABLE: 'ORDER_NOT_RETRYABLE',
  PLAYER_NOT_FOUND: 'PLAYER_NOT_FOUND',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

const TITLES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: 'Validation error',
  UNAUTHENTICATED: 'Authentication required',
  FORBIDDEN: 'Forbidden',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  RATE_LIMITED: 'Too many requests',
  QUOTA_EXCEEDED: 'Quota exceeded',
  SUBSCRIPTION_REQUIRED: 'Active subscription required',
  FEATURE_NOT_AVAILABLE: 'Feature not available on this plan',
  EMAIL_NOT_VERIFIED: 'Email address not verified',
  INVALID_TOKEN: 'Invalid or expired token',
  API_KEY_INVALID: 'Invalid API key',
  API_KEY_REVOKED: 'API key revoked',
  IDEMPOTENCY_CONFLICT: 'Idempotency conflict',
  UPSTREAM_ERROR: 'Upstream provider error',
  BILLING_ERROR: 'Billing provider error',
  ORDER_NOT_RETRYABLE: 'Order is not retryable',
  PLAYER_NOT_FOUND: 'Player not found',
  INSUFFICIENT_FUNDS: 'Insufficient wallet balance',
  INTERNAL_ERROR: 'Internal server error',
};

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  QUOTA_EXCEEDED: 429,
  SUBSCRIPTION_REQUIRED: 402,
  FEATURE_NOT_AVAILABLE: 403,
  EMAIL_NOT_VERIFIED: 403,
  INVALID_TOKEN: 400,
  API_KEY_INVALID: 401,
  API_KEY_REVOKED: 401,
  IDEMPOTENCY_CONFLICT: 409,
  UPSTREAM_ERROR: 502,
  BILLING_ERROR: 502,
  ORDER_NOT_RETRYABLE: 409,
  PLAYER_NOT_FOUND: 422,
  INSUFFICIENT_FUNDS: 409,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly retryAfterSeconds?: number;

  constructor(
    code: ErrorCode,
    message?: string,
    options: { details?: unknown; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(message ?? TITLES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS[code];
    this.details = options.details;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  static notFound(resource: string, id?: string): AppError {
    return new AppError(ERROR_CODES.NOT_FOUND, `${resource} not found`, {
      details: id === undefined ? undefined : { id },
    });
  }

  static forbidden(message = 'You are not allowed to perform this action'): AppError {
    return new AppError(ERROR_CODES.FORBIDDEN, message);
  }

  static quotaExceeded(metric: string, limit: number, used: number): AppError {
    return new AppError(ERROR_CODES.QUOTA_EXCEEDED, `Daily ${metric} quota exceeded`, {
      details: { metric, limit, used },
    });
  }
}

export function errorTitle(code: ErrorCode): string {
  return TITLES[code];
}
