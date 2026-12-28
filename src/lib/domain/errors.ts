export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'FORBIDDEN'
  | 'CSRF_ORIGIN_MISMATCH'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'STALE_FX'
  | 'STRIPE_USD_DISABLED'
  | 'STRIPE_BLOCKED_FOR_GREEN_LOT'
  | 'STRIPE_CURRENCY_LANE_MISMATCH'
  | 'INVALID_WEBHOOK_SIGNATURE'
  | 'WEBHOOK_TIMESTAMP_EXPIRED'
  | 'AMOUNT_CURRENCY_MISMATCH'
  | 'ILLEGAL_STATE_TRANSITION'
  | 'LICENSE_GATE_BLOCKED'
  | 'INVALID_EUDR_POLYGON'
  | 'UNBALANCED_JOURNAL'
  | 'DISALLOWED_OUTBOUND_HOST'
  | 'OUTBOUND_TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(code: ErrorCode, status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
