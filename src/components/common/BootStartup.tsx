import React, { useEffect, useRef, useState } from 'react';

export const BootStartup: React.FC<{ onFinished: () => void }> = ({ onFinished }) => {
  const [canSkip, setCanSkip] = useState(false);
  const [muted, setMuted] = useState(false);
  const [exiting, setExiting] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const finishedRef = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setCanSkip(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      onFinished();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [exiting, onFinished]);
  function finish() {
    if (!finishedRef.current) setExiting(true);
  }
  function tryAutoSound(video: HTMLVideoElement) {
    video.muted = false;
    void video.play().catch(() => {
      // Browser autoplay policy may require a user gesture; keep the boot video usable.
      video.muted = true;
      setMuted(true);
      void video.play().catch(() => undefined);
    });
  }
  return (
  <div className={`boot-startup${exiting ? ' is-exiting' : ''}`} role="status" aria-live="polite" aria-label="جاري تحميل نظام حضانتي">
    <video ref={videoRef} className="boot-startup-video" src="/boot/startup.mp4" poster="/boot/startup-poster.png" autoPlay muted={muted} playsInline preload="auto" onCanPlay={event => tryAutoSound(event.currentTarget)} onEnded={finish} onError={finish} aria-hidden="true" />
    <div className="boot-startup-shade" />
    {canSkip && <button className="boot-startup-skip boot-startup-skip-floating" onClick={finish} disabled={exiting}>تخطي المقدمة</button>}
  </div>
  );
};
