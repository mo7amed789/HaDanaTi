import React, { useEffect, useRef, useState } from 'react';
import { BrandLogo } from './Brand';
import { playSoftChime } from '../../utils/sound';

const LEAVE_MS = 820;
const DONE_MS = 1300;

/** A short, calm welcome that lifts away after a successful sign-in. */
export const SignInTransition: React.FC<{ name?: string; onDone: () => void }> = ({ name, onDone }) => {
  const [leaving, setLeaving] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    playSoftChime();
    const leaveTimer = window.setTimeout(() => setLeaving(true), LEAVE_MS);
    const endTimer = window.setTimeout(() => onDoneRef.current(), DONE_MS);
    return () => { window.clearTimeout(leaveTimer); window.clearTimeout(endTimer); };
  }, []);

  return (
    <div className={`signin-veil${leaving ? ' is-leaving' : ''}`} role="status" aria-live="polite" aria-label="تم تسجيل الدخول">
      <div className="signin-veil-inner">
        <span className="signin-veil-logo"><BrandLogo /></span>
        <p className="signin-veil-hello">{name ? `أهلًا، ${name}` : 'أهلًا بعودتك'}</p>
        <p className="signin-veil-note">نجهّز لك يوم الحضانة…</p>
        <span className="soft-loader" aria-hidden="true"><i /><i /><i /></span>
      </div>
    </div>
  );
};
