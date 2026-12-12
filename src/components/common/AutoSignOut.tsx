import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from './Modal';
import {
  IDLE_MS,
  WARNING_SECONDS,
  clearIdleNotice,
  readLastActivity,
  requestIdleNotice,
  touchActivity,
} from '../../utils/idleSession';

const ACTIVITY_THROTTLE_MS = 1500;
const ACTIVITY_EVENTS: (keyof WindowEventMap)[] = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart', 'wheel'];

/** Closes an idle session and warns the person one minute before it happens. */
export const AutoSignOut: React.FC = () => {
  const { user, logout } = useAuth();
  const [warning, setWarning] = useState(false);
  const [seconds, setSeconds] = useState(WARNING_SECONDS);

  const staySignedIn = useCallback(() => {
    touchActivity();
    setWarning(false);
  }, []);

  useEffect(() => {
    if (!user) return;
    // A reload must not grant a new window. Write only when there is no record.
    if (!readLastActivity()) touchActivity();
    let loggingOut = false;
    let lastTouch = Date.now();

    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouch < ACTIVITY_THROTTLE_MS) return;
      lastTouch = now;
      touchActivity(now);
      setWarning(false);
    };

    const tick = () => {
      const last = readLastActivity() ?? Date.now();
      const remaining = IDLE_MS - (Date.now() - last);
      if (remaining <= 0) {
        if (loggingOut) return;
        loggingOut = true;
        setWarning(false);
        requestIdleNotice();
        void logout();
        return;
      }
      if (remaining <= WARNING_SECONDS * 1000) {
        setWarning(true);
        setSeconds(Math.max(1, Math.ceil(remaining / 1000)));
      }
    };

    for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onActivity, { passive: true });
    tick();
    const interval = window.setInterval(tick, 1000);

    return () => {
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, onActivity);
      window.clearInterval(interval);
    };
  }, [user, logout]);

  function signOutNow() {
    clearIdleNotice();
    void logout();
  }

  if (!user || !warning) return null;

  return (
    <Modal onClose={staySignedIn} label="تنبيه تسجيل الخروج التلقائي">
      <div className="idle-card" role="alertdialog" aria-labelledby="idle-title" aria-describedby="idle-copy">
        <span className="icon-tile peach"><ShieldCheck size={24} /></span>
        <h2 id="idle-title">هل ما زلت معنا؟</h2>
        <p id="idle-copy">لحماية بيانات الحضانة، ستُغلق الجلسة تلقائيًا بعد قليل من عدم النشاط.</p>
        <div className="idle-countdown">
          <strong>{seconds}</strong>
          <span>ثانية</span>
        </div>
        <div className="idle-actions">
          <button className="primary-button" onClick={staySignedIn} autoFocus>أبقى متصلًا</button>
          <button className="secondary-button" onClick={signOutNow}>تسجيل الخروج الآن</button>
        </div>
      </div>
    </Modal>
  );
};
