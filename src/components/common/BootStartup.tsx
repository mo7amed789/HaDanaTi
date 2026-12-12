import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { BrandLogo } from './Brand';
import { isSoundMuted, setSoundMuted } from '../../utils/sound';

type SoundState = 'blocked' | 'playing' | 'muted';

const SKIP_DELAY_MS = 700;
const VIDEO_GUARD_MS = 14000;
const EXIT_MS = 900;

/** On-brand welcome screen: the academy film, a quiet soundtrack and a soft closing transition. */
export const BootStartup: React.FC<{ onFinished: () => void }> = ({ onFinished }) => {
  const [canSkip, setCanSkip] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [sound, setSound] = useState<SoundState>(() => (isSoundMuted() ? 'muted' : 'blocked'));
  const finishedRef = useRef(false);
  const exitingRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  /** Unmuted playback needs a gesture. Returns false when the browser still refuses. */
  const tryUnmute = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return false;
    try {
      video.muted = false;
      await video.play();
      setSound('playing');
      return true;
    } catch {
      video.muted = true;
      setSound('blocked');
      return false;
    }
  }, []);

  const startVideo = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    try {
      await video.play();
    } catch {
      return;
    }
    if (isSoundMuted()) {
      setSound('muted');
      return;
    }
    if (!(await tryUnmute()) && video.paused) void video.play().catch(() => undefined);
  }, [tryUnmute]);

  useEffect(() => {
    void startVideo();
    const unlock = () => {
      if (exitingRef.current || isSoundMuted()) return;
      void tryUnmute();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [startVideo, tryUnmute]);

  useEffect(() => {
    const skipTimer = window.setTimeout(() => setCanSkip(true), SKIP_DELAY_MS);
    // The film ends on its own. This guard covers a blocked or broken video.
    const guard = window.setTimeout(() => setExiting(true), VIDEO_GUARD_MS);
    return () => { window.clearTimeout(skipTimer); window.clearTimeout(guard); };
  }, []);

  // Keep a keyboard path now that the intro has no skip button.
  useEffect(() => {
    if (!canSkip) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      if (event.target instanceof HTMLElement && event.target.closest('button')) return;
      event.preventDefault();
      finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canSkip]);

  useEffect(() => {
    if (!exiting) return;
    exitingRef.current = true;
    videoRef.current?.pause();
    const timer = window.setTimeout(() => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      onFinishedRef.current();
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [exiting]);

  function finish() {
    if (!finishedRef.current) setExiting(true);
  }

  /** A tap or click anywhere on the intro skips it, after the short guard. */
  function skipFromAnywhere() {
    if (!canSkip || exitingRef.current) return;
    finish();
  }

  function toggleSound() {
    if (sound === 'playing') {
      const video = videoRef.current;
      if (video) video.muted = true;
      setSoundMuted(true);
      setSound('muted');
      return;
    }
    setSoundMuted(false);
    void tryUnmute();
  }

  const soundOn = sound === 'playing';
  const soundLabel = soundOn ? 'كتم الصوت' : 'تشغيل الصوت';

  return (
    <div className={`boot-startup${exiting ? ' is-exiting' : ''}`} role="status" aria-live="polite" aria-label="جاري تحميل نظام حضانتي" onClick={skipFromAnywhere}>
      <div className="boot-startup-stage">
        <span className="boot-startup-logo"><BrandLogo /></span>
        <div className="boot-startup-video-card">
          <video
            ref={videoRef}
            src="/boot/startup.mp4"
            poster="/boot/startup-poster.png"
            autoPlay
            muted
            playsInline
            preload="auto"
            onEnded={finish}
            onError={finish}
            aria-hidden="true"
          />
        </div>
        <p className="boot-startup-tagline">نكبر معًا، باهتمام</p>
        <span className="soft-loader boot-soft-loader" aria-hidden="true"><i /><i /><i /></span>
      </div>
      {canSkip && (
        <div className="boot-startup-tools">
          <button
            className="boot-startup-sound"
            type="button"
            onClick={(event) => { event.stopPropagation(); toggleSound(); }}
            aria-pressed={soundOn}
            aria-label={soundLabel}
            title={sound === 'blocked' ? 'المتصفح منع الصوت التلقائي. اضغط لتشغيله.' : soundLabel}
          >
            {soundOn ? <VolumeX size={16} /> : <Volume2 size={16} />}
            <span>{soundLabel}</span>
          </button>
          <span className="boot-startup-hint">اضغط في أي مكان للتخطي</span>
        </div>
      )}
    </div>
  );
};
