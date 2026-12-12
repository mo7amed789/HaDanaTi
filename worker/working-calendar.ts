export type CalendarSettings = {
  workdays: number[];
  holidays: string[];
};

export const DEFAULT_WORKDAYS = [0, 1, 2, 3, 4]; // Sunday–Thursday

export function normalizeCalendarSettings(input?: Partial<CalendarSettings> | null): CalendarSettings {
  const workdays = Array.from(new Set((input?.workdays ?? DEFAULT_WORKDAYS)
    .map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))).sort((a, b) => a - b);
  return {
    workdays: workdays.length ? workdays : [...DEFAULT_WORKDAYS],
    holidays: Array.from(new Set((input?.holidays ?? []).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)))),
  };
}

export function isWorkingDay(date: string, settings?: Partial<CalendarSettings> | null): boolean {
  const normalized = normalizeCalendarSettings(settings);
  if (normalized.holidays.includes(date)) return false;
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return normalized.workdays.includes(day);
}

export function countWorkingDays(start: string, end: string, settings?: Partial<CalendarSettings> | null): number {
  const from = new Date(`${start}T00:00:00Z`);
  const to = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return 0;
  let count = 0;
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    if (isWorkingDay(cursor.toISOString().slice(0, 10), settings)) count++;
  }
  return count;
}

export function calculateProratedFee(monthlyFeePiastres: number, enrollmentDate: string, periodStart: string, periodEnd: string, settings?: Partial<CalendarSettings> | null): number {
  const total = countWorkingDays(periodStart, periodEnd, settings);
  if (!total || monthlyFeePiastres <= 0) return 0;
  const start = enrollmentDate > periodStart ? enrollmentDate : periodStart;
  const billable = countWorkingDays(start, periodEnd, settings);
  return Math.round(monthlyFeePiastres * billable / total);
}
