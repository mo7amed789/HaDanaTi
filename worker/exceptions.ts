export type ExceptionCode =
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'CONFIGURATION_ERROR'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export interface ExceptionPayload {
  error: string;
  code: ExceptionCode;
  requestId: string;
}

export class AppException extends Error {
  readonly status: number;
  readonly code: ExceptionCode;

  constructor(status: number, message: string, code: ExceptionCode = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'AppException';
    this.status = status;
    this.code = code;
  }

  static bad(message: string, code: ExceptionCode = 'VALIDATION_ERROR') {
    return new AppException(400, message, code);
  }

  static unauthorized(message = 'غير مصرح: يرجى تسجيل الدخول') {
    return new AppException(401, message, 'AUTHENTICATION_REQUIRED');
  }

  static forbidden(message: string) {
    return new AppException(403, message, 'FORBIDDEN');
  }

  static notFound(message: string) {
    return new AppException(404, message, 'NOT_FOUND');
  }

  static conflict(message: string) {
    return new AppException(409, message, 'CONFLICT');
  }

  static rateLimited(message: string) {
    return new AppException(429, message, 'RATE_LIMITED');
  }
}

export function exceptionPayload(error: unknown, requestId: string): ExceptionPayload {
  if (error instanceof AppException) {
    return { error: error.message, code: error.code, requestId };
  }
  return { error: 'حدث خطأ غير متوقع في الخادم', code: 'INTERNAL_ERROR', requestId };
}
