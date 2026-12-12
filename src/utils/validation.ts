/**
 * Unified Egyptian phone normalization and platform-wide input validation rules.
 * Shared across frontend forms, Express dev server, and tested for parity with worker/validation.ts.
 */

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

/**
 * Normalizes an Egyptian mobile number (010, 011, 012, 015 + 8 digits) to `01XXXXXXXXX`.
 * Accepts spaces, dashes, parentheses, Arabic-Indic numerals, `+20`, `0020`, or `20` prefixes.
 */
export function normalizeEgyptMobile(raw: unknown): string | null {
  const digits = normalizeDigits(raw).trim().replace(/[\s\-().+]/g, '');
  if (!digits) return null;

  let local = digits;
  if (local.startsWith('0020')) local = `0${local.slice(4)}`;
  else if (local.startsWith('20') && local.length === 12) local = `0${local.slice(2)}`;
  else if (local.startsWith('1') && local.length === 10) local = `0${local}`;

  return /^01[0125]\d{8}$/.test(local) ? local : null;
}

/**
 * Normalizes either an Egyptian mobile (`01[0125]XXXXXXXX`) or an Egyptian landline (`0[2-9]XXXXXXX(X)`).
 */
export function normalizeEgyptPhone(raw: unknown): string | null {
  const mobile = normalizeEgyptMobile(raw);
  if (mobile) return mobile;

  const digits = normalizeDigits(raw).trim().replace(/[\s\-().+]/g, '');
  if (!digits) return null;

  let local = digits;
  if (local.startsWith('0020')) local = `0${local.slice(4)}`;
  else if (local.startsWith('20') && local.length >= 10 && local.length <= 11) local = `0${local.slice(2)}`;

  // Egyptian landlines: 02 + 8 digits (Cairo/Giza) or 0X + 7-8 digits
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

export function validateEgyptMobileField(raw: unknown, label = 'رقم الموبايل المصري', required = true): { ok: true; value: string | null } | { ok: false; error: string } {
  const str = String(raw ?? '').trim();
  if (!str) {
    return required ? { ok: false, error: `${label} مطلوب` } : { ok: true, value: null };
  }
  const normalized = normalizeEgyptMobile(str);
  if (!normalized) {
    return { ok: false, error: `${label} يجب أن يكون رقماً مصرياً صحيحاً (11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015)` };
  }
  return { ok: true, value: normalized };
}

export function validateEgyptPhoneField(raw: unknown, label = 'رقم الهاتف', required = false): { ok: true; value: string | null } | { ok: false; error: string } {
  const str = String(raw ?? '').trim();
  if (!str) {
    return required ? { ok: false, error: `${label} مطلوب` } : { ok: true, value: null };
  }
  const normalized = normalizeEgyptPhone(str);
  if (!normalized) {
    return { ok: false, error: `${label} يجب أن يكون رقم موبايل مصري (010/011/012/015) أو هاتف أرضي مصري صحيح` };
  }
  return { ok: true, value: normalized };
}

export function validateLoginIdentifier(raw: unknown):
  | { ok: true; kind: 'phone'; value: string }
  | { ok: true; kind: 'email'; value: string }
  | { ok: false; error: string } {
  const trimmed = normalizeDigits(raw).trim();
  if (!trimmed) {
    return { ok: false, error: 'رقم الموبايل المصري أو البريد الإلكتروني مطلوب' };
  }
  if (trimmed.includes('@')) {
    const email = normalizeEmail(trimmed);
    if (!isValidEmail(email)) {
      return { ok: false, error: 'البريد الإلكتروني غير صالح' };
    }
    return { ok: true, kind: 'email', value: email };
  }
  const phone = normalizeEgyptMobile(trimmed);
  if (!phone) {
    return { ok: false, error: 'أدخل رقم موبايل مصري صحيح (11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015) أو بريد إلكتروني صحيح' };
  }
  return { ok: true, kind: 'phone', value: phone };
}

export function validatePasswordStrength(raw: unknown, minLength = 10, label = 'كلمة المرور'): { ok: true; value: string } | { ok: false; error: string } {
  const password = typeof raw === 'string' ? raw : '';
  if (!password || password.trim().length === 0) {
    return { ok: false, error: `${label} مطلوبة` };
  }
  if (password.length < minLength) {
    return { ok: false, error: `${label} يجب أن تكون ${minLength} أحرف على الأقل` };
  }
  if (password.length > 128) {
    return { ok: false, error: `${label} طويلة جداً (الحد الأقصى 128 حرفاً)` };
  }
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    return { ok: false, error: `${label} ضعيفة جداً. اختر كلمة مرور أكثر أماناً` };
  }
  return { ok: true, value: password };
}

export function validateTextField(
  raw: unknown,
  label: string,
  opts: { required?: boolean; min?: number; max?: number } = {},
): { ok: true; value: string | null } | { ok: false; error: string } {
  const { required = false, min = 1, max = 500 } = opts;
  const text = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
  if (!text) {
    return required ? { ok: false, error: `${label} مطلوب` } : { ok: true, value: null };
  }
  if (text.length < min) {
    return { ok: false, error: `${label} يجب أن يكون ${min} أحرف على الأقل` };
  }
  if (text.length > max) {
    return { ok: false, error: `${label} يجب ألا يتجاوز ${max} حرفاً` };
  }
  return { ok: true, value: text };
}

export function validateIsoDate(
  raw: unknown,
  label: string,
  opts: { required?: boolean; notFuture?: boolean; maxDate?: string } = {},
): { ok: true; value: string | null } | { ok: false; error: string } {
  const { required = false, notFuture = false, maxDate } = opts;
  const str = normalizeDigits(raw).trim();
  if (!str) {
    return required ? { ok: false, error: `${label} مطلوب` } : { ok: true, value: null };
  }
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    return { ok: false, error: `${label} يجب أن يكون بصيغة تاريخ صحيحة (YYYY-MM-DD)` };
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return { ok: false, error: `${label} غير صالح` };
  }
  if (notFuture) {
    const today = maxDate || new Date().toISOString().slice(0, 10);
    if (str > today) {
      return { ok: false, error: `${label} لا يمكن أن يكون في المستقبل` };
    }
  }
  return { ok: true, value: str };
}

export function validateTimeHHMM(raw: unknown, label = 'الوقت'): { ok: true; value: string } | { ok: false; error: string } {
  const str = normalizeDigits(raw).trim();
  const m = str.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { ok: false, error: `${label} غير صالح (استخدم HH:MM)` };
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    return { ok: false, error: `${label} غير صالح (استخدم HH:MM)` };
  }
  return { ok: true, value: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}

export function validateIntRange(
  raw: unknown,
  label: string,
  min: number,
  max: number,
): { ok: true; value: number } | { ok: false; error: string } {
  const normalized = typeof raw === 'string' ? normalizeDigits(raw).trim() : raw;
  const num = Number(normalized);
  if (normalized === '' || normalized === null || normalized === undefined || !Number.isFinite(num) || !Number.isInteger(num)) {
    return { ok: false, error: `${label} يجب أن يكون عدداً صحيحاً` };
  }
  if (num < min || num > max) {
    return { ok: false, error: `${label} يجب أن يكون بين ${min} و ${max}` };
  }
  return { ok: true, value: num };
}

export function validateEgyptNationalId(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const str = normalizeDigits(raw).trim().replace(/\s+/g, '');
  if (!str) return { ok: true, value: null };
  if (!/^[23]\d{13}$/.test(str)) {
    return { ok: false, error: 'الرقم القومي المصري يجب أن يتكون من 14 رقماً يبدأ بـ 2 أو 3' };
  }
  return { ok: true, value: str };
}

export function validateSubdomain(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const str = String(raw ?? '').trim().toLowerCase();
  if (!str) return { ok: true, value: null };
  if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])?$/.test(str)) {
    return { ok: false, error: 'النطاق الفرعي يجب أن يحتوي على حروف إنجليزية صغيرة وأرقام وشرطة فقط (3-50 حرفاً)' };
  }
  return { ok: true, value: str };
}
