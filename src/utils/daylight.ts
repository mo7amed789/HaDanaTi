import { getTimes } from 'suncalc';

export type DaylightPhase = 'morning' | 'afternoon' | 'evening';
export const DAYLIGHT_TIMEZONE = 'Africa/Cairo';
const CAIRO = { latitude: 30.0444, longitude: 31.2357 };
let cached: { key: string; sunrise: Date; sunset: Date; solarNoon: Date } | undefined;

export function cairoDate(date = new Date(), dayOffset = 0): string {
  const shifted = dayOffset === 0 ? date : new Date(date.getTime() + dayOffset * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: DAYLIGHT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(shifted);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Astronomical sun times for Cairo's civil date, independent of the device timezone. */
export function getCairoSunTimes(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DAYLIGHT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', timeZoneName: 'longOffset',
  }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  const key = `${part('year')}-${part('month')}-${part('day')}`;
  if (cached?.key === key) return cached;
  const offset = part('timeZoneName').match(/GMT([+-])(\d{2}):(\d{2})/)!;
  const minutes = (Number(offset[2]) * 60 + Number(offset[3])) * (offset[1] === '+' ? 1 : -1);
  const times = getTimes(date, CAIRO.latitude, CAIRO.longitude, 0, minutes);
  // Cairo has a sunrise and sunset every day of the year.
  if (!times.sunrise || !times.sunset) throw new Error('Unable to calculate Cairo daylight');
  cached = { key, sunrise: times.sunrise, sunset: times.sunset, solarNoon: times.solarNoon };
  return cached;
}

export function getDaylightPhase(date = new Date()): DaylightPhase {
  const { sunrise, sunset, solarNoon } = getCairoSunTimes(date);
  if (date < sunrise || date >= sunset) return 'evening';
  return date < solarNoon ? 'morning' : 'afternoon';
}

export const daylightCopy = {
  morning: { label: 'إشراقة الصباح', greeting: 'صباح مليء بالخطوات الجميلة', welcome: 'أهلًا بصباح جديد' },
  afternoon: { label: 'ضوء النهار', greeting: 'نهار مليء باللعب والتعلّم', welcome: 'أهلًا بيوم جميل' },
  evening: { label: 'هدوء المساء', greeting: 'مساء هادئ بعد يوم جميل', welcome: 'أهلًا بمساء هادئ' },
};

export function applyDaylightTheme(date = new Date()) {
  const phase = getDaylightPhase(date);
  document.documentElement.dataset.daylight = phase;
  document.documentElement.style.colorScheme = phase === 'evening' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
    phase === 'morning' ? '#fff5e8' : phase === 'afternoon' ? '#f2f8f6' : '#202737');
  return phase;
}
