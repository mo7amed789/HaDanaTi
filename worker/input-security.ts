import { AppException } from './env';

export const MAX_JSON_BODY_BYTES = 64 * 1024;

export function parseJsonBody(text: string): Record<string, any> {
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BODY_BYTES) {
    throw AppException.bad('حجم الطلب أكبر من الحد المسموح');
  }
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw AppException.bad('طلب غير صالح: جسم الطلب يجب أن يكون كائناً JSON');
    }
    return parsed as Record<string, any>;
  } catch (error) {
    if (error instanceof AppException) throw error;
    throw AppException.bad('طلب غير صالح: جسم الطلب ليس JSON');
  }
}

export function isAllowedCorsOrigin(requestUrl: string, origin: string | null, configuredOrigins?: string): boolean {
  if (!origin) return false;
  const configured = (configuredOrigins ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (configured.includes(origin)) return true;
  try {
    return new URL(requestUrl).origin === origin;
  } catch {
    return false;
  }
}
