const AR_DATE = 'ar-EG-u-nu-latn';

/** Format an ISO date or timestamp for Arabic UI text, with Latin digits for clarity. */
export function formatArabicDate(value?: string | null, options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }): string {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(AR_DATE, options).format(date);
}

/** Short Arabic date, for lists and tables. */
export function formatShortDate(value?: string | null): string {
  return formatArabicDate(value, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Staff accounts can be created without an email. The server then stores an internal address. */
export function displayStaffEmail(email?: string | null): string {
  if (!email) return '';
  return /@hadanaty\.local$/i.test(email) ? '' : email;
}

/** Time of day for a stored timestamp or a Cairo date-time. */
export function formatArabicTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(AR_DATE, { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(date);
}
