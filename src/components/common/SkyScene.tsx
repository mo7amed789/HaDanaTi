import { useId } from 'react';
import { useDaylight } from './DaylightTheme';

/** Decorative sky artwork: time of day, not a claim about live cloud cover. */
export function SkyScene({ className = '' }: { className?: string }) {
  const { phase } = useDaylight();
  const id = useId().replace(/:/g, '');
  const night = phase === 'evening';
  const sunrise = phase === 'morning';
  return <svg className={`sky-scene ${className}`} viewBox="0 0 360 240" fill="none" aria-hidden="true" focusable="false" data-sky={night ? 'moon-clouds' : 'sun-clouds'}>
    <defs>
      <radialGradient id={`${id}-halo`}><stop stopColor={night ? '#B9C3F0' : '#FFC975'} stopOpacity={night ? '.2' : '.45'} /><stop offset="1" stopColor={night ? '#B9C3F0' : '#FFC975'} stopOpacity="0" /></radialGradient>
      <radialGradient id={`${id}-sun`} cx=".3" cy=".22" r=".85"><stop stopColor="#FFF3BC" /><stop offset=".42" stopColor={sunrise ? '#FFD17B' : '#FFDC75'} /><stop offset="1" stopColor={sunrise ? '#F39A55' : '#F6B340'} /></radialGradient>
      <linearGradient id={`${id}-moon`} x1="170" y1="35" x2="249" y2="139" gradientUnits="userSpaceOnUse"><stop stopColor="#FFF5D6" /><stop offset="1" stopColor="#D5DDF7" /></linearGradient>
      <linearGradient id={`${id}-cloud`} x1="164" y1="116" x2="164" y2="194" gradientUnits="userSpaceOnUse"><stop stopColor={night ? '#B9C9E5' : '#FFFFFF'} /><stop offset=".55" stopColor={night ? '#91A9CD' : '#FAFCFF'} /><stop offset="1" stopColor={night ? '#667FA7' : '#DDE8F1'} /></linearGradient>
      <linearGradient id={`${id}-small`} x1="87" y1="90" x2="87" y2="143" gradientUnits="userSpaceOnUse"><stop stopColor={night ? '#91A7CB' : '#FFFDF8'} /><stop offset="1" stopColor={night ? '#5C759B' : '#D9E6EF'} /></linearGradient>
      <filter id={`${id}-shadow`} x="-30%" y="-50%" width="160%" height="210%"><feDropShadow dx="0" dy="9" stdDeviation="8" floodColor={night ? '#101729' : '#71859A'} floodOpacity={night ? '.32' : '.16'} /></filter>
    </defs>
    <ellipse cx="192" cy="111" rx="133" ry="108" fill={`url(#${id}-halo)`} />
    <ellipse cx="187" cy="207" rx="111" ry="9" fill={night ? '#0D172B' : '#899EAF'} opacity=".09" />
    {night ? <>
      <path d="M222 37C199 41 188 64 196 85C203 105 224 115 245 109C236 133 208 146 184 135C159 124 148 96 158 71C169 44 195 31 222 37Z" fill={`url(#${id}-moon)`} filter={`url(#${id}-shadow)`} />
      <path d="M173 62C162 76 159 91 165 105" stroke="#FFFBEA" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round" />
      <g fill="#E1D9B7"><path d="M279 51L281 57L287 59L281 61L279 67L277 61L271 59L277 57Z" /><path d="M117 37L119 42L124 44L119 46L117 51L115 46L110 44L115 42Z" /><circle cx="258" cy="28" r="2" /><circle cx="90" cy="78" r="2.5" /><circle cx="302" cy="102" r="1.8" /></g>
    </> : <>
      <g stroke={sunrise ? '#E8AE61' : '#E7BC5E'} strokeWidth="4" strokeLinecap="round" opacity=".72"><path d="M207 22V12M207 157V168M140 90H130M274 90H285M159 42L152 35M256 139L263 146M158 139L151 146M256 42L263 35" /></g>
      <circle cx="207" cy="90" r="54" fill={`url(#${id}-sun)`} filter={`url(#${id}-shadow)`} />
      <path d="M170 73C175 58 188 48 203 47" stroke="#FFF7D8" strokeOpacity=".65" strokeWidth="4" strokeLinecap="round" />
      <circle cx="289" cy="122" r="3" fill="#E8BF75" opacity=".65" /><circle cx="110" cy="49" r="2" fill="#DDB87F" opacity=".6" />
    </>}
    <path d="M68 143C51 143 43 132 48 120C51 111 59 108 67 110C70 94 82 85 96 88C108 90 115 98 116 108C129 105 142 115 141 127C141 137 133 143 122 143Z" fill={`url(#${id}-small)`} filter={`url(#${id}-shadow)`} />
    <path d="M113 190C93 190 81 177 85 160C88 146 100 138 114 141C115 119 133 102 155 105C173 106 186 118 189 134C198 126 211 127 220 132C228 136 233 143 234 151C251 145 271 154 274 168C278 181 268 190 253 190Z" fill={`url(#${id}-cloud)`} filter={`url(#${id}-shadow)`} />
    <path d="M124 139C127 124 140 114 155 115" stroke={night ? '#E1EAF7' : '#FFFFFF'} strokeOpacity=".65" strokeWidth="3" strokeLinecap="round" />
    <path d="M101 177C117 182 137 182 153 182H252" stroke={night ? '#AFC2E0' : '#FFFFFF'} strokeOpacity=".2" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}
