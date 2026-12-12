import { AppException } from './env';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC = '۰۱۲۳۴۵۶۷۸۹';

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '123456789012',
  'password',
  'password123',
  'password123!',
  'qwerty12345',
  '0000000000',
  '1111111111',
]);

export function normalizeDigits(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[٠-٩۰-۹]/g, (ch) => {
    const idx1 = ARABIC_INDIC.indexOf(ch);
    if (idx1 !== -1) return String(idx1);
    const idx2 = EASTERN_ARABIC.indexOf(ch);
    return idx2 !== -1 ? String(idx2) : ch;
  });
}

export function normalizeEgyptMobile(raw: unknown): string | null {
  const digits = normalizeDigits(raw).trim().replace(/[\s\-().+]/g, '');
  if (!digits) return null;

  let local = digits;
  if (local.startsWith('0020')) local = `0${local.slice(4)}`;
  else if (local.startsWith('20') && local.length === 12) local = `0${local.slice(2)}`;
  else if (local.startsWith('1') && local.length === 10) local = `0${local}`;

  return /^01[0125]\d{8}$/.test(local) ? local : null;
}

export function normalizeEgyptPhone(raw: unknown): string | null {
  const mobile = normalizeEgyptMobile(raw);
  if (mobile) return mobile;

  const digits = normalizeDigits(raw).trim().replace(/[\s\-().+]/g, '');
  if (!digits) return null;

  let local = digits;
  if (local.startsWith('0020')) local = `0${local.slice(4)}`;
  else if (local.startsWith('20') && local.length >= 10 && local.length <= 11) local = `0${local.slice(2)}`;

  if (/^02\d{8}$/.test(local) || /^0[3-9]\d{7,8}$/.test(local)) return local;
  return null;
}

export function normalizeEmail(raw: unknown): string {
  return normalizeDigits(raw).trim().toLowerCase();
}

export function isValidEmail(raw: unknown): boolean {
  const email = normalizeEmail(raw);
  return email.length > 0 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function requireEmail(raw: unknown, label = 'البريد الإلكتروني'): string {
  const email = normalizeEmail(raw);
  if (!email) throw AppException.bad(`${label} مطلوب`);
  if (!isValidEmail(email)) throw AppException.bad(`${label} غير صالح`);
  return email;
}

export function requireEgyptMobile(raw: unknown, label = 'رقم الموبايل المصري'): string {
  const str = String(raw ?? '').trim();
  if (!str) throw AppException.bad(`${label} مطلوب`);
  const normalized = normalizeEgyptMobile(str);
  if (!normalized) {
    throw AppException.bad(`${label} يجب أن يكون رقماً مصرياً صحيحاً (11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015)`);
  }
  return normalized;
}

export function optionalEgyptMobile(raw: unknown, label = 'رقم الموبايل المصري'): string | null {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  return requireEgyptMobile(str, label);
}

export function requireEgyptPhone(raw: unknown, label = 'رقم الهاتف'): string {
  const str = String(raw ?? '').trim();
  if (!str) throw AppException.bad(`${label} مطلوب`);
  const normalized = normalizeEgyptPhone(str);
  if (!normalized) {
    throw AppException.bad(`${label} يجب أن يكون رقم موبايل مصري (010/011/012/015) أو هاتف أرضي مصري صحيح`);
  }
  return normalized;
}

export function optionalEgyptPhone(raw: unknown, label = 'رقم الهاتف'): string | null {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  return requireEgyptPhone(str, label);
}

export function parseLoginIdentifier(raw: unknown): { kind: 'phone' | 'email'; value: string } {
  const trimmed = normalizeDigits(raw).trim();
  if (!trimmed) {
    throw AppException.bad('رقم الموبايل المصري أو البريد الإلكتروني وكلمة المرور مطلوبان');
  }
  if (trimmed.includes('@')) {
    const email = normalizeEmail(trimmed);
    if (!isValidEmail(email)) throw AppException.bad('البريد الإلكتروني غير صالح');
    return { kind: 'email', value: email };
  }
  const phone = normalizeEgyptMobile(trimmed);
  if (!phone) {
    throw AppException.bad('أدخل رقم موبايل مصري صحيح (11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015) أو بريد إلكتروني صحيح');
  }
  return { kind: 'phone', value: phone };
}

export function requirePassword(raw: unknown, minLength = 10, label = 'كلمة المرور'): string {
  const password = typeof raw === 'string' ? raw : '';
  if (!password || password.trim().length === 0) throw AppException.bad(`${label} مطلوبة`);
  if (password.length < minLength) throw AppException.bad(`${label} يجب أن تكون ${minLength} أحرف على الأقل`);
  if (password.length > 128) throw AppException.bad(`${label} طويلة جداً (الحد الأقصى 128 حرفاً)`);
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    throw AppException.bad(`${label} ضعيفة جداً. اختر كلمة مرور أكثر أماناً`);
  }
  return password;
}

export function requireText(raw: unknown, label: string, min = 1, max = 500): string {
  const text = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
  if (!text) throw AppException.bad(`${label} مطلوب`);
  if (text.length < min) throw AppException.bad(`${label} يجب أن يكون ${min} أحرف على الأقل`);
  if (text.length > max) throw AppException.bad(`${label} يجب ألا يتجاوز ${max} حرفاً`);
  return text;
}

export function optionalText(raw: unknown, label: string, max = 500): string | null {
  const text = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
  if (!text) return null;
  if (text.length > max) throw AppException.bad(`${label} يجب ألا يتجاوز ${max} حرفاً`);
  return text;
}

export function requireIsoDate(raw: unknown, label: string, opts: { notFuture?: boolean; maxDate?: string } = {}): string {
  const str = normalizeDigits(raw).trim();
  if (!str) throw AppException.bad(`${label} مطلوب`);
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw AppException.bad(`${label} يجب أن يكون بصيغة تاريخ صحيحة (YYYY-MM-DD)`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw AppException.bad(`${label} غير صالح`);
  }
  if (opts.notFuture) {
    const today = opts.maxDate || new Date().toISOString().slice(0, 10);
    if (str > today) throw AppException.bad(`${label} لا يمكن أن يكون في المستقبل`);
  }
  return str;
}

export function requireTimeHHMM(raw: unknown, label = 'الوقت'): string {
  const str = normalizeDigits(raw).trim();
  const m = str.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) throw AppException.bad(`${label} غير صالح (استخدم HH:MM)`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    throw AppException.bad(`${label} غير صالح (استخدم HH:MM)`);
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function requireIntRange(raw: unknown, label: string, min: number, max: number): number {
  const normalized = typeof raw === 'string' ? normalizeDigits(raw).trim() : raw;
  const num = Number(normalized);
  if (normalized === '' || normalized === null || normalized === undefined || !Number.isFinite(num) || !Number.isInteger(num)) {
    throw AppException.bad(`${label} يجب أن يكون عدداً صحيحاً`);
  }
  if (num < min || num > max) {
    throw AppException.bad(`${label} يجب أن يكون بين ${min} و ${max}`);
  }
  return num;
}

export function optionalNationalId(raw: unknown): string | null {
  const str = normalizeDigits(raw).trim().replace(/\s+/g, '');
  if (!str) return null;
  if (!/^[23]\d{13}$/.test(str)) {
    throw AppException.bad('الرقم القومي المصري يجب أن يتكون من 14 رقماً يبدأ بـ 2 أو 3');
  }
  return str;
}

export function optionalSubdomain(raw: unknown): string | null {
  const str = String(raw ?? '').trim().toLowerCase();
  if (!str) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])?$/.test(str)) {
    throw AppException.bad('النطاق الفرعي يجب أن يحتوي على حروف إنجليزية صغيرة وأرقام وشرطة فقط (3-50 حرفاً)');
  }
  return str;
}

export function requireEnum<T extends string>(raw: unknown, allowed: readonly T[], errorMessage: string): T {
  const val = String(raw ?? '').trim() as T;
  if (!allowed.includes(val)) throw AppException.bad(errorMessage);
  return val;
}
