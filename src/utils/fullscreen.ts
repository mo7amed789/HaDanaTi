import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/**
 * Full-screen presentation for a scrollable container (the app's main view).
 *
 * Preference order:
 *  1. Native Fullscreen API on the container element (`requestFullscreen`,
 *     `navigationUI: 'hide'` where supported, Safari's webkit prefix as a
 *     fallback). The browser owns Esc here; `fullscreenchange` keeps React
 *     state in sync when the user leaves that way.
 *  2. CSS fallback — a fixed, inset-0, 100dvh overlay — used automatically
 *     when the API is unavailable or denied (older browser, sandboxed iframe
 *     without `allowfullscreen`, permission policy, …). Esc is handled here.
 *
 * Navigation treats the presented document as screens: next/prev scrolls by
 * one viewport height. In RTL, forward is leftward, so ArrowLeft / a swipe
 * or click on the left third advances, ArrowRight / right third goes back.
 * ArrowDown/ArrowUp, PageDown/PageUp, Space, Home and End work in both modes.
 * Keys and clicks are ignored while the focus is in a form field, a button
 * (Space must still activate it), or an open dialog.
 */

type FsElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

export interface FullscreenPresentation {
  presenting: boolean;
  /** True only while the native Fullscreen API owns the presentation. */
  native: boolean;
  /** True when the fixed inset-0 CSS fallback is presenting instead. */
  fallback: boolean;
  /** 0..1 scroll progress through the presented content. */
  progress: number;
  /** 1-based current screen (one screen = one viewport height). */
  screen: number;
  /** Total screens in the presented content (at least 1). */
  screens: number;
  enter: () => void;
  exit: () => void;
  next: () => void;
  prev: () => void;
  first: () => void;
  last: () => void;
}

function fullscreenElement(): Element | null {
  const doc = document as FsDocument;
  return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function exitNativeFullscreen(): void {
  const doc = document as FsDocument;
  const run = document.exitFullscreen?.bind(document) ?? doc.webkitExitFullscreen?.bind(doc);
  try {
    void run?.();
  } catch {
    /* the fullscreenchange listener reconciles state if the browser exits */
  }
}

function smoothBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

const INTERACTIVE = 'button, a, input, select, textarea, label, [contenteditable="true"], [role="button"]';

export function useFullscreenPresentation(ref: RefObject<HTMLElement | null>): FullscreenPresentation {
  const [presenting, setPresenting] = useState(false);
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [progress, setProgress] = useState(0);
  const [screen, setScreen] = useState(1);
  const [screens, setScreens] = useState(1);

  const presentingRef = useRef(false);
  presentingRef.current = presenting;
  const previousOverflow = useRef('');
  const touchStartX = useRef<number | null>(null);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const viewport = Math.max(1, el.clientHeight);
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const total = Math.max(1, Math.ceil(el.scrollHeight / viewport));
    setProgress(maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 0);
    setScreens(total);
    setScreen(Math.min(total, Math.floor(Math.max(0, el.scrollTop) / viewport) + 1));
  }, [ref]);

  const scrollByScreen = useCallback((direction: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ top: direction * el.clientHeight, behavior: smoothBehavior() });
  }, [ref]);

  const first = useCallback(() => {
    ref.current?.scrollTo({ top: 0, behavior: smoothBehavior() });
  }, [ref]);

  const last = useCallback(() => {
    const el = ref.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smoothBehavior() });
  }, [ref]);

  const endPresenting = useCallback(() => {
    presentingRef.current = false;
    setPresenting(false);
    setNative(false);
    setFallback(false);
    document.body.style.overflow = previousOverflow.current;
  }, []);

  const enter = useCallback(() => {
    const el = ref.current;
    if (!el || presentingRef.current) return;
    presentingRef.current = true;
    setPresenting(true);
    el.scrollTop = 0;

    const startFallback = () => {
      previousOverflow.current = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      setNative(false);
      setFallback(true);
      requestAnimationFrame(measure);
    };

    const fsEl = el as FsElement;
    const nativeRequest = fsEl.requestFullscreen?.bind(fsEl) as
      ((options?: { navigationUI?: string }) => Promise<void> | void) | undefined;
    const webkitRequest = fsEl.webkitRequestFullscreen?.bind(fsEl);
    const run = nativeRequest
      ? () => nativeRequest({ navigationUI: 'hide' })
      : webkitRequest
        ? () => webkitRequest()
        : null;
    if (!run) {
      startFallback();
      return;
    }
    try {
      // A denied request (sandboxed iframe, permission policy) rejects.
      Promise.resolve(run() as Promise<void> | undefined).catch(startFallback);
    } catch {
      startFallback();
    }
  }, [measure, ref]);

  const exit = useCallback(() => {
    if (fullscreenElement()) {
      exitNativeFullscreen(); // fullscreenchange clears the state
      return;
    }
    if (presentingRef.current) endPresenting();
  }, [endPresenting]);

  // Keep React state in sync with the browser, however fullscreen was left.
  useEffect(() => {
    const onChange = () => {
      if (fullscreenElement()) {
        setNative(true);
        setFallback(false);
        setPresenting(true);
        requestAnimationFrame(measure);
      } else if (presentingRef.current) {
        endPresenting();
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, [endPresenting, measure]);

  // Keyboard, click-zone and swipe navigation + scroll progress, while presenting.
  useEffect(() => {
    if (!presenting) return;
    const el = ref.current;
    if (!el) return;
    measure();

    const inFormField = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
    const dialogOpen = () => Boolean(document.querySelector('dialog[open]'));

    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogOpen() || inFormField(event.target)) return;
      const onButton = event.target instanceof HTMLElement && Boolean(event.target.closest('button'));

      if (event.key === 'Escape') {
        // Native fullscreen handles Esc itself; the fallback must do it here.
        if (!fullscreenElement()) { event.preventDefault(); exit(); }
        return;
      }
      if (event.key === ' ' && onButton) return; // Space still activates the focused button
      switch (event.key) {
        case 'ArrowDown': case 'PageDown': case 'ArrowLeft': // RTL: forward is leftward
          event.preventDefault(); scrollByScreen(1); break;
        case 'ArrowUp': case 'PageUp': case 'ArrowRight':
          event.preventDefault(); scrollByScreen(-1); break;
        case ' ':
          event.preventDefault(); scrollByScreen(1); break;
        case 'Home':
          event.preventDefault(); first(); break;
        case 'End':
          event.preventDefault(); last(); break;
        default: break;
      }
    };

    const onClick = (event: MouseEvent) => {
      if (dialogOpen()) return;
      const target = event.target as HTMLElement | null;
      if (!target || target.closest(INTERACTIVE)) return;
      const rect = el.getBoundingClientRect();
      const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
      if (ratio < 1 / 3) scrollByScreen(1);       // left third: next (RTL forward)
      else if (ratio > 2 / 3) scrollByScreen(-1); // right third: previous
    };

    const onTouchStart = (event: TouchEvent) => { touchStartX.current = event.touches[0]?.clientX ?? null; };
    const onTouchEnd = (event: TouchEvent) => {
      const startX = touchStartX.current;
      touchStartX.current = null;
      if (startX === null || dialogOpen()) return;
      const endX = event.changedTouches[0]?.clientX;
      if (endX === undefined) return;
      const delta = endX - startX;
      if (delta < -48) scrollByScreen(1);      // swipe left: next (RTL forward)
      else if (delta > 48) scrollByScreen(-1);
    };

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; measure(); });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', measure);
    el.addEventListener('click', onClick);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', measure);
      el.removeEventListener('click', onClick);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [presenting, exit, first, last, measure, ref, scrollByScreen]);

  // Never leave the page scroll-locked if the presenter unmounts mid-show.
  useEffect(() => () => {
    if (presentingRef.current && !fullscreenElement()) {
      document.body.style.overflow = previousOverflow.current;
    }
  }, []);

  return {
    presenting, native, fallback, progress, screen, screens,
    enter, exit, next: useCallback(() => scrollByScreen(1), [scrollByScreen]),
    prev: useCallback(() => scrollByScreen(-1), [scrollByScreen]), first, last,
  };
}
