const MUTED_KEY = 'hadanaty_sound_muted';

let sharedContext: AudioContext | null = null;

/** The person's own choice from the welcome screen. Sound stays on by default. */
export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean) {
  try {
    if (muted) localStorage.setItem(MUTED_KEY, '1');
    else localStorage.removeItem(MUTED_KEY);
  } catch {
    /* a blocked storage keeps the session default */
  }
}

/** Wake the audio engine on the first real gesture, so a later chime can play. */
export function unlockAudio() {
  const AudioCtor = window.AudioContext
    || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return;
  try {
    sharedContext ??= new AudioCtor();
    void sharedContext.resume().catch(() => undefined);
  } catch {
    /* sound is a nicety, never a requirement */
  }
}

/** A very soft three-note chime. Peak gain stays low on purpose. */
export function playSoftChime(volume = 0.045) {
  if (isSoundMuted()) return;
  const AudioCtor = window.AudioContext
    || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return;
  const level = Math.min(Math.max(volume, 0), 0.12);
  try {
    sharedContext ??= new AudioCtor();
    const ctx = sharedContext;
    void ctx.resume().then(() => {
      const start = ctx.currentTime + 0.03;
      const notes = [
        { freq: 659.25, at: 0, peak: level },
        { freq: 783.99, at: 0.13, peak: level * 0.85 },
        { freq: 1046.5, at: 0.26, peak: level * 0.6 },
      ];
      for (const { freq, at, peak } of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const t = start + at;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + 0.07);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 1.4);
      }
    }).catch(() => undefined);
  } catch {
    /* sound is a nicety, never a requirement */
  }
}
