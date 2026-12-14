import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const finishedRef = useRef(false);
  const exitingRef = useRef(false);
  const fsGestureAtRef = useRef(0);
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
  const requestBootFullscreen = useCallback((fromGesture: boolean) => {
    if (document.fullscreenElement || exitingRef.current) return;
    const container = containerRef.current;
    if (!container) return;
    if (fromGesture) fsGestureAtRef.current = Date.now();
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
    requestBootFullscreen(false);
    const unlock = (event?: Event) => {
      unlockAudio();
      // First real gesture (not the synthetic touchstart that precedes a tap):
      // enter native fullscreen by default instead of only unmuting.
      if (event?.type !== 'touchstart' && !(event instanceof KeyboardEvent && event.key === 'Escape')) {
        requestBootFullscreen(true);
      }
      if (exitingRef.current || isSoundMuted()) return;
      void tryUnmute();
    };
    // Phones report a touch before a pointer; listen to both so sound starts on the first tap.
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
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
      // The press that just entered fullscreen must not also skip the film.
      if (Date.now() - fsGestureAtRef.current < 600) return;
      event.preventDefault();
      finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canSkip]);

  // Stay in sync with the browser however fullscreen was entered or left (Esc included).
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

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
    // The tap that just entered fullscreen (pointerdown precedes click)
    // keeps playing with sound on; the next tap skips.
    if (Date.now() - fsGestureAtRef.current < 600) return;
    finish();
  }

  /**
   * Explicit, gesture-driven fullscreen for the film. The boot screen itself is
   * already a fixed full-viewport surface, so when the API is denied (sandboxed
   * iframe, …) the film simply stays full-bleed in place — same visual result.
   */
  function toggleFullscreen(event: React.MouseEvent) {
    event.stopPropagation(); // the button must not count as a skip tap
    // The pointerdown of this very press already entered fullscreen via the
    // unlock handler; toggling here would instantly undo it.
    if (Date.now() - fsGestureAtRef.current < 600) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    try {
      void container.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    } catch {
      /* fallback: the boot surface already fills the viewport */
    }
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
            onClick={toggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'الخروج من ملء الشاشة' : 'عرض الفيلم بملء الشاشة'}
            title={isFullscreen ? 'تصغير (Esc)' : 'ملء الشاشة'}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span>{isFullscreen ? 'تصغير' : 'ملء الشاشة'}</span>
          </button>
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
