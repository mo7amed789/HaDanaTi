import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { applyDaylightTheme, daylightCopy, getDaylightPhase, getCairoSunTimes } from '../../utils/daylight';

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
