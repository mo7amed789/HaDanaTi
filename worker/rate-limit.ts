export interface RateLimitState {
  count: number;
  resetAt: number;
}

export function consumeRateLimit(
  previous: RateLimitState | undefined,
  now: number,
  limit: number,
  periodSeconds: number,
): { allowed: boolean; state: RateLimitState } {
  const periodMs = periodSeconds * 1000;
  const state = !previous || previous.resetAt <= now
    ? { count: 0, resetAt: now + periodMs }
    : { ...previous };
  const allowed = state.count < limit;
  if (allowed) state.count += 1;
  return { allowed, state };
}

export class GlobalRateLimiter implements DurableObject {
  private readonly state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
    let body: { limit?: number; periodSeconds?: number };
    try {
      body = await request.json() as { limit?: number; periodSeconds?: number };
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    const limit = Number(body.limit);
    const periodSeconds = Number(body.periodSeconds);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isInteger(periodSeconds) || periodSeconds < 1 || periodSeconds > 3600) {
      return new Response('Bad Request', { status: 400 });
    }

    const now = Date.now();
    const previous = await this.state.storage.get<RateLimitState>('state');
    const decision = consumeRateLimit(previous, now, limit, periodSeconds);
    await this.state.storage.put('state', decision.state);
    return Response.json({ success: decision.allowed });
  }
}
