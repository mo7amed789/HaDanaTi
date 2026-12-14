import React from 'react';
import { ArrowDownToLine, ArrowUpToLine, ChevronLeft, ChevronRight, Minimize2 } from 'lucide-react';

/**
 * Floating chrome for full-screen presentation: scroll progress, a screen
 * counter (one screen = one viewport height) and prev/next/first/last/exit.
 * Rendered inside the presented element so it stays visible in native
 * fullscreen as well as in the CSS fallback. Prev/next follow RTL reading
 * direction: "next" points left.
 */
export const PresentationControls: React.FC<{
  progress: number;
  screen: number;
  screens: number;
  onNext: () => void;
  onPrev: () => void;
  onFirst: () => void;
  onLast: () => void;
  onExit: () => void;
}> = ({ progress, screen, screens, onNext, onPrev, onFirst, onLast, onExit }) => (
  <>
    <div
      className="present-progress"
      role="progressbar"
      aria-label="تقدم العرض"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
    >
      <span style={{ transform: `scaleX(${progress})` }} />
    </div>
    <div className="present-controls no-print" role="region" aria-label="أدوات العرض بملء الشاشة">
      <span className="present-counter" aria-live="polite">شاشة {screen} من {screens}</span>
      <span className="present-hint">الأسهم أو النقر على الجوانب للتنقل · Esc للخروج</span>
      <div className="present-actions">
        <button type="button" className="present-button" onClick={onFirst} aria-label="أول شاشة" title="أول شاشة"><ArrowUpToLine size={17} /></button>
        <button type="button" className="present-button" onClick={onPrev} aria-label="الشاشة السابقة"><ChevronRight size={19} /></button>
        <button type="button" className="present-button" onClick={onNext} aria-label="الشاشة التالية"><ChevronLeft size={19} /></button>
        <button type="button" className="present-button" onClick={onLast} aria-label="آخر شاشة" title="آخر شاشة"><ArrowDownToLine size={17} /></button>
        <button type="button" className="present-button present-exit" onClick={onExit} aria-label="الخروج من العرض بملء الشاشة" title="خروج (Esc)"><Minimize2 size={17} /><span>خروج</span></button>
      </div>
    </div>
  </>
);
