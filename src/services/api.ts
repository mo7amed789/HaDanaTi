/**
 * Client API service for Hadanaty
 */

import { ApiException, type ApiErrorCode } from './errors';

let authToken = localStorage.getItem('hadanaty_jwt') || '';
const getCache = new Map<string, { expiresAt: number; data: unknown }>();
const GET_CACHE_MS = 15_000;
const pendingButtons = new WeakMap<HTMLElement, { wasDisabled: boolean; count: number }>();

function getActionButton(): HTMLButtonElement | null {
  if (typeof document === 'undefined') return null;
  const active = document.activeElement;
  if (active instanceof HTMLButtonElement) {
    if (active.classList.contains('boot-startup-skip') || active.closest('.boot-startup')) return null;
    return active;
  }
  if (active instanceof HTMLElement) {
    const form = active.closest('form');
    return form?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null;
  }
  return null;
}

function beginButtonPending(): HTMLButtonElement | null {
  const button = getActionButton();
  if (!button || button.disabled) return null;
  const current = pendingButtons.get(button);
  pendingButtons.set(button, { wasDisabled: current?.wasDisabled ?? button.disabled, count: (current?.count ?? 0) + 1 });
  button.disabled = true;
  button.dataset.apiPending = 'true';
  button.setAttribute('aria-busy', 'true');
  return button;
}

function endButtonPending(button: HTMLButtonElement | null) {
  if (!button) return;
  const current = pendingButtons.get(button);
  if (!current || current.count <= 1) {
    pendingButtons.delete(button);
    button.disabled = current?.wasDisabled ?? false;
    delete button.dataset.apiPending;
    button.removeAttribute('aria-busy');
    return;
  }
  pendingButtons.set(button, { ...current, count: current.count - 1 });
}

function clearGetCache() {
  getCache.clear();
}

export function setApiToken(token: string) {
  authToken = token;
  clearGetCache();
  if (token) {
    localStorage.setItem('hadanaty_jwt', token);
  } else {
    localStorage.removeItem('hadanaty_jwt');
  }
}

export function getApiToken(): string {
  return authToken;
}

export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const cacheKey = `${authToken}:${endpoint}`;
  if (method === 'GET') {
    const cached = getCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.data as T;
    if (cached) getCache.delete(cacheKey);
  } else {
    clearGetCache();
  }
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');

  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const pendingButton = beginButtonPending();
  let response: Response;
  try {
    response = await fetch(endpoint, { ...options, method, headers });
  } catch {
    endButtonPending(pendingButton);
    throw new ApiException('تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مرة أخرى.');
  }

  const data = await response.json().catch(() => ({})) as {
    error?: unknown;
    code?: ApiErrorCode;
    requestId?: string;
  };

  if (!response.ok) {
    endButtonPending(pendingButton);
    throw new ApiException(
      typeof data?.error === 'string' ? data.error : `خطأ في الخادم (${response.status})`,
      { status: response.status, code: data?.code, requestId: data?.requestId || response.headers.get('X-Request-Id') || undefined },
    );
  }

  if (method === 'GET') getCache.set(cacheKey, { expiresAt: Date.now() + GET_CACHE_MS, data });
  endButtonPending(pendingButton);
  return data as T;
}
