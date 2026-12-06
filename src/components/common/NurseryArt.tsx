import React from 'react';
import { useDaylight } from './DaylightTheme';
import { SkyScene } from './SkyScene';
import { CartoonChildArt, NatureArt } from './NurseryIllustrations';

export function NurseryArt({ className = '' }: { className?: string }) {
  const { phase } = useDaylight();
  return <svg className={className} viewBox="0 0 440 280" fill="none" aria-hidden="true" focusable="false">
    <path d="M35 240C35 170 86 71 211 62C337 53 406 145 406 240" fill={phase === 'evening' ? '#3B4259' : phase === 'morning' ? '#F5E6C9' : '#E4EEE1'} />
    {phase === 'evening' ? <path d="M358 24A29 29 0 1 0 373 67A27 27 0 0 1 358 24Z" fill="#F4E6B7" /> : <><circle cx="345" cy="51" r="27" fill={phase === 'morning' ? '#F4BA78' : '#F5D485'} /><g stroke="#D9AE53" strokeWidth="3" strokeLinecap="round"><path d="M345 10V3M345 98V91M305 51H298M392 51H385M315 22L310 17M375 80L380 85" /></g></>}
    <path d="M65 70C46 70 45 43 62 40C66 16 101 18 106 40C124 37 131 70 110 70Z" fill="#FFFDF8" />
    <path d="M267 110C256 110 255 92 267 91C270 75 293 75 298 91C313 88 317 110 303 110Z" fill="#FFFDF8" />
    <path d="M102 241V162A74 74 0 0 1 250 162V241" stroke="#E9AA92" strokeWidth="20" />
    <path d="M125 241V162A51 51 0 0 1 227 162V241" stroke="#F4D58D" strokeWidth="15" />
    <path d="M145 241V162A31 31 0 0 1 207 162V241" stroke="#B7C9E6" strokeWidth="13" />
    <rect x="268" y="182" width="67" height="59" rx="10" fill="#B3C9E7" />
    <path d="M262 177L299 141C302 138 305 138 309 142L341 177Z" fill="#C9B7DE" />
    <rect x="290" y="204" width="22" height="37" rx="10" fill="#FFFDF8" />
    <rect x="335" y="209" width="42" height="32" rx="7" fill="#F2CB9A" />
    <circle cx="78" cy="207" r="29" fill="#A7C7AA" />
    <path d="M78 205V244M78 220L66 210" stroke="#557D5D" strokeWidth="4" strokeLinecap="round" />
    <path d="M30 243H411" stroke="#72856C" strokeWidth="3" strokeLinecap="round" />
    <circle cx="169" cy="167" r="3" fill="#514B42" /><circle cx="185" cy="167" r="3" fill="#514B42" />
    <path d="M171 179Q177 185 183 179" stroke="#514B42" strokeWidth="3" strokeLinecap="round" />
    <path d="M368 139V125M361 132H375M44 119V109M39 114H49" stroke="#9D87B5" strokeWidth="3" strokeLinecap="round" />
    <path d="M390 232Q384 212 397 202Q410 218 390 232" fill="#88AE90" />
  </svg>;
}

export function WelcomeBanner({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return <section className="welcome-banner"><div className="welcome-copy"><span className="eyebrow">معًا، نكبر كل يوم</span><h1>{title}</h1><p>{description}</p>{children}</div><div className="welcome-side"><div className="welcome-illustrations"><SkyScene className="welcome-art" /><CartoonChildArt className="cartoon-art" /><NatureArt className="nature-art" /></div></div></section>;
}
