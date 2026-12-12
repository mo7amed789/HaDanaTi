const KEY = 'hadanaty_onboarding';
export const SETUP_EVENT = 'hadanaty:start-setup';

/** Set when a nursery is created, so the manager sees the setup flow. */
export function requestNurserySetup() {
  try {
    sessionStorage.setItem(KEY, '1');
  } catch {
    /* setup can still be reached from the settings page */
  }
}

export function isNurserySetupRequested(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function openNurserySetup() {
  requestNurserySetup();
  window.dispatchEvent(new Event(SETUP_EVENT));
}

export function completeNurserySetup() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
