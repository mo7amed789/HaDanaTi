import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { BrandLogo } from './Brand';
import { isSoundMuted, setSoundMuted, unlockAudio } from '../../utils/sound';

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
  const gestureAtRef = useRef(0);
  const gestureConsumedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  /**
   * Full screen is the default for the film. Browsers only allow the native
   * API from a user gesture, so this is attempted on load (harmlessly caught
   * where blocked) and again on the first tap/keypress — where the fixed
   * boot surface already fills the viewport visually in the meantime.
   */
  const requestBootFullscreen = useCallback(() => {
    if (document.fullscreenElement || exitingRef.current) return;
    const container = containerRef.current;
    if (!container) return;
    try {
      void container.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    } catch {
      /* fallback: the boot surface already fills the viewport */
    }
  }, []);

  /** Unmuted playback needs a gesture. Returns false when the browser still refuses. */
  const tryUnmute = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return false;
    try {
      video.muted = false;
      video.volume = 1;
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
    // Try sound first. Some phones allow it; the rest fall back to a silent film.
    if (!isSoundMuted()) {
      video.muted = false;
      video.volume = 1;
      try {
        await video.play();
        setSound('playing');
        return;
      } catch {
        /* the browser wants a tap before it gives us sound */
      }
    }
    video.muted = true;
    try {
      await video.play();
    } catch {
      return;
    }
    setSound(isSoundMuted() ? 'muted' : 'blocked');
  }, []);

  useEffect(() => {
    void startVideo();
    requestBootFullscreen();
    const unlock = (event?: Event) => {
      unlockAudio();
      const isEscapeKey = event instanceof KeyboardEvent && event.key === 'Escape';
      // Chrome only allows sound after a user gesture (or once a site earns a
      // high Media Engagement Index, which the on-load attempt in startVideo
      // uses when available). So unmute on the very first interaction of any
      // kind — capture phase, before any handler can stop propagation.
      // touchstart only primes it: the pointerdown of the same tap follows
      // and is the gesture that counts, so it must not consume the first tap.
      if (!isEscapeKey && event?.type !== 'touchstart' && !gestureConsumedRef.current) {
        gestureConsumedRef.current = true;
        gestureAtRef.current = Date.now();
      }
      if (event?.type !== 'touchstart' && !isEscapeKey) requestBootFullscreen();
      if (exitingRef.current || isSoundMuted()) return;
      void tryUnmute();
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { capture: true });
    // Keyboard-generated clicks (Enter/Space on a focused control) may arrive
    // without a pointerdown; this capture-phase click is the fallback unlock.
    window.addEventListener('click', unlock, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock, { capture: true });
      window.removeEventListener('click', unlock, { capture: true });
    };
  }, [requestBootFullscreen, startVideo, tryUnmute]);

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
      // The first press that unlocked sound/fullscreen must not also skip.
      if (Date.now() - gestureAtRef.current < 600) return;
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
      // Leave fullscreen with the film so the app returns at normal size.
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      onFinishedRef.current();
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [exiting]);

  useEffect(() => () => {
    if (document.fullscreenElement === containerRef.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  function finish() {
    if (!finishedRef.current) setExiting(true);
  }

  /** A tap or click anywhere on the intro skips it, after the short guard. */
  function skipFromAnywhere() {
    if (!canSkip || exitingRef.current) return;
    // The tap that just unlocked sound/fullscreen (pointerdown precedes
    // click) keeps playing with sound on; the next tap skips.
    if (Date.now() - gestureAtRef.current < 600) return;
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
    <div ref={containerRef} className={`boot-startup${exiting ? ' is-exiting' : ''}`} role="status" aria-live="polite" aria-label="جاري تحميل نظام حضانتي" onClick={skipFromAnywhere}>
      {/* Direct child of the boot surface so inset:0 fills the whole screen
          by default — anchored to the stage it would only fill the stage. */}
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
      <div className="boot-startup-stage">
        <span className="boot-startup-logo"><BrandLogo /></span>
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
