import { AppException } from './exceptions';
export { AppException } from './exceptions';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  GLOBAL_RATE_LIMITER?: DurableObjectNamespace;
  LOGIN_RATE_LIMITER?: RateLimit;
  JWT_SECRET: string;
  CORS_ALLOWED_ORIGINS?: string;
  // Optional first-owner bootstrap values (set as Wrangler secrets).
  PLATFORM_OWNER_EMAIL?: string;
  PLATFORM_OWNER_PASSWORD?: string;
  PLATFORM_OWNER_NAME?: string;
  PLATFORM_OWNER_PHONE?: string;
}

export type Row = Record<string, unknown>;

export const nowIso = () => new Date().toISOString();
export const todayUtc = () => new Date().toISOString().slice(0, 10);
export const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().replaceAll('-', '')}`;
export const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

export async function one<T = Row>(env: Env, sql: string, ...params: unknown[]): Promise<T | null> {
  const r = await env.DB.prepare(sql).bind(...params).first();
  return (r as T | null) ?? null;
}
export async function all<T = Row>(env: Env, sql: string, ...params: unknown[]): Promise<T[]> {
  return ((await env.DB.prepare(sql).bind(...params).all()).results ?? []) as T[];
}
export async function run(env: Env, sql: string, ...params: unknown[]): Promise<D1Result> {
  return env.DB.prepare(sql).bind(...params).run();
}
export async function batch(env: Env, stmts: D1PreparedStatement[]): Promise<D1Result[]> {
  return env.DB.batch(stmts);
}
export function stmt(env: Env, sql: string, ...params: unknown[]) {
  return env.DB.prepare(sql).bind(...params);
}
export const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

/**
 * Invoice numbers are unique across the whole platform, so the monthly sequence
 * counts every nursery, not just one. The loop skips numbers that already exist
 * (for example after a cancelled or deleted invoice).
 */
export async function nextInvoiceNumber(env: Env, yearMonth: string): Promise<string> {
  const prefix = `INV-${yearMonth}-`;
  const countRow = await one<{ c: number }>(
    env, 'SELECT COUNT(*) AS c FROM child_fee_invoices WHERE invoice_number LIKE ?', `${prefix}%`,
  );
  let seq = Number(countRow?.c ?? 0) + 1;
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = `${prefix}${String(seq).padStart(4, '0')}`;
    const taken = await one(env, 'SELECT id FROM child_fee_invoices WHERE invoice_number = ?', candidate);
    if (!taken) return candidate;
    seq += 1;
  }
  return `${prefix}${Date.now().toString(36).toUpperCase()}`;
}

export async function audit(
  env: Env,
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  nurseryId: string | null,
  details?: unknown,
) {
  try {
    await run(
      env,
      'INSERT INTO audit_logs (id, nursery_id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      newId('audit'), nurseryId ?? null, userId, action, entityType, entityId,
      details === undefined ? null : JSON.stringify(details), nowIso(),
    );
  } catch {
    // Audit must never break the business request.
  }
}
