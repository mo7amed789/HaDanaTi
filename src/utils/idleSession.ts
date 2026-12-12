/** One place for the idle-session rules and their storage. */

export const IDLE_MINUTES = 20;
export const WARNING_SECONDS = 60;
export const IDLE_MS = IDLE_MINUTES * 60 * 1000;

const ACTIVITY_KEY = 'hadanaty_last_activity';
const NOTICE_KEY = 'hadanaty_idle_notice';

/** Used when the browser blocks storage, so the timer still works for this tab. */
let memoryActivity: number | null = null;

export function readLastActivity(): number | null {
  try {
    const raw = localStorage.getItem(ACTIVITY_KEY);
    if (raw) {
      const value = Number(raw);
      if (Number.isFinite(value) && value > 0) return value;
    }
    return memoryActivity;
  } catch {
    return memoryActivity;
  }
}

export function touchActivity(at = Date.now()) {
  memoryActivity = at;
  try {
    localStorage.setItem(ACTIVITY_KEY, String(at));
  } catch {
    /* the memory value above already covers this tab */
  }
}

export function clearActivity() {
  memoryActivity = null;
  try {
    localStorage.removeItem(ACTIVITY_KEY);
  } catch {
    /* nothing to clear */
  }
}

export function requestIdleNotice() {
  try {
    sessionStorage.setItem(NOTICE_KEY, '1');
  } catch {
    /* the notice is a nicety, not a security control */
  }
}

/** Reads and clears the notice, so it shows once. */
export function takeIdleNotice(): boolean {
  try {
    const hasNotice = sessionStorage.getItem(NOTICE_KEY) === '1';
    if (hasNotice) sessionStorage.removeItem(NOTICE_KEY);
    return hasNotice;
  } catch {
    return false;
  }
}

export function clearIdleNotice() {
  try {
    sessionStorage.removeItem(NOTICE_KEY);
  } catch {
    /* nothing to clear */
  }
}
