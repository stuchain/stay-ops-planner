export type ApiErrorEnvelope = {
  error: {
    code: string;
    message: string;
    details?: unknown;
    traceId: string;
  };
};

export type AuthErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "TWO_STEP_REQUIRED"
  | "WRONG_CODE"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "ACCOUNT_DISABLED"
  | "RATE_LIMITED"
  | "IDEMPOTENCY_KEY_CONFLICT"
  | "IDEMPOTENCY_KEY_IN_PROGRESS"
  | "INVALID_STATUS_TRANSITION";

export class AuthError extends Error {
  public readonly code: AuthErrorCode;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(args: {
    code: AuthErrorCode;
    message: string;
    status: number;
    details?: unknown;
  }) {
    super(args.message);
    this.code = args.code;
    this.status = args.status;
    this.details = args.details;
  }
}

export function jsonError(
  code: string,
  message: string,
  details?: unknown,
  traceId = "",
): ApiErrorEnvelope {
  return {
    error: {
      code,
      message,
      details: details ?? undefined,
      traceId,
    },
  };
}

