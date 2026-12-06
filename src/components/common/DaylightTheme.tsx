import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Sunrise, Sun, Moon } from 'lucide-react';
import { applyDaylightTheme, daylightCopy, getDaylightPhase, getCairoSunTimes, DAYLIGHT_TIMEZONE } from '../../utils/daylight';

const DaylightContext = createContext(new Date());
export function DaylightTheme({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => { const date = new Date(); applyDaylightTheme(date); setNow(date); };
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); window.removeEventListener('focus', update); };
  }, []);
  return <DaylightContext.Provider value={now}>{children}</DaylightContext.Provider>;
}
export function useDaylight() { const now = useContext(DaylightContext); const phase = getDaylightPhase(now); return { phase, now, ...getCairoSunTimes(now), ...daylightCopy[phase] }; }
export function DaylightIndicator() {
  const { phase, now, sunrise, sunset } = useDaylight();
  const Icon = phase === 'morning' ? Sunrise : phase === 'afternoon' ? Sun : Moon;
  const time = (date: Date) => new Intl.DateTimeFormat('ar-EG', { timeZone: DAYLIGHT_TIMEZONE, hour: 'numeric', minute: '2-digit' }).format(date);
  const label = phase === 'morning' ? 'صباح القاهرة' : phase === 'afternoon' ? 'نهار القاهرة' : 'مساء القاهرة';
  return <span className="daylight-indicator" title={`يتبع الشمس في القاهرة · الشروق ${time(sunrise)} · الغروب ${time(sunset)}`}><Icon size={16} aria-hidden="true" /><span>{label}</span><time dateTime={now.toISOString()}>{time(now)}</time></span>;
}
