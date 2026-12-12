export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'CONFIGURATION_ERROR'
  | 'CONFLICT'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR';

export class ApiException extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly requestId?: string;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; code?: ApiErrorCode; requestId?: string } = {}) {
    super(message);
    this.name = 'ApiException';
    this.status = options.status ?? 0;
    this.code = options.code ?? (this.status === 0 ? 'NETWORK_ERROR' : 'INTERNAL_ERROR');
    this.requestId = options.requestId;
    this.retryable = this.code === 'NETWORK_ERROR' || this.code === 'RATE_LIMITED' || this.status >= 500;
  }
}

export function toUserMessage(error: unknown, fallback = 'حدث خطأ غير متوقع. حاول مرة أخرى.') {
  if (error instanceof ApiException) return error.message.trim() || fallback;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}
