// Minimal Express-compatible layer for Cloudflare Workers.
// Supports exactly what this app uses: Router(), get/post/put/patch/delete,
// path params, JSON bodies, cookies, middleware chains and res.status/json.

export type NextFunction = (err?: unknown) => void;
export type Request = any;
export type Response = any;

export type Handler = (req: any, res: any, next: any) => any;

interface Route {
  method: string;
  regex: RegExp;
  keys: string[];
  handlers: Handler[];
}

function compile(path: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const pattern = path
    .replace(/\/+$/, '')
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp('^' + pattern + '/?$'), keys };
}

export class RouterImpl {
  private routes: Route[] = [];
  private middleware: Handler[] = [];

  /** Router-level middleware, applied to every route (Express's router.use). */
  use(...handlers: Handler[]) {
    this.middleware.push(...handlers);
    return this;
  }

  private add(method: string, path: string, handlers: Handler[]) {
    const { regex, keys } = compile(path);
    this.routes.push({ method, regex, keys, handlers });
    return this;
  }

  get(path: string, ...handlers: Handler[]) { return this.add('GET', path, handlers); }
  post(path: string, ...handlers: Handler[]) { return this.add('POST', path, handlers); }
  put(path: string, ...handlers: Handler[]) { return this.add('PUT', path, handlers); }
  patch(path: string, ...handlers: Handler[]) { return this.add('PATCH', path, handlers); }
  delete(path: string, ...handlers: Handler[]) { return this.add('DELETE', path, handlers); }

  match(method: string, path: string) {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = route.regex.exec(path);
      if (!m) continue;
      const params: Record<string, string> = {};
      route.keys.forEach((key, i) => {
        params[key] = decodeURIComponent(m[i + 1] ?? '');
      });
      return { params, handlers: [...this.middleware, ...route.handlers] };
    }
    return null;
  }
}

export class ResponseShim {
  statusCode = 200;
  private headers = new Headers();
  private payload: string | null = null;
  private finished = false;

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  setHeader(name: string, value: string) {
    this.headers.set(name, value);
  }

  json(body: unknown) {
    this.headers.set('content-type', 'application/json; charset=utf-8');
    this.payload = JSON.stringify(body);
    this.finished = true;
    return this;
  }

  send(body: unknown) {
    if (typeof body === 'string') {
      this.headers.set('content-type', this.headers.get('content-type') || 'text/html; charset=utf-8');
      this.payload = body;
    } else {
      this.json(body);
      return this;
    }
    this.finished = true;
    return this;
  }

  cookie(name: string, value: string, opts: Record<string, any> = {}) {
    let cookie = `${name}=${encodeURIComponent(value)}; Path=${opts.path || '/'}`;
    if (opts.maxAge !== undefined) cookie += `; Max-Age=${Math.floor(opts.maxAge / 1000)}`;
    if (opts.httpOnly !== false) cookie += '; HttpOnly';
    cookie += `; SameSite=${opts.sameSite || 'Lax'}`;
    if (opts.secure) cookie += '; Secure';
    const prev = this.headers.get('set-cookie');
    this.headers.append('set-cookie', prev ? `${prev}, ${cookie}` : cookie);
    return this;
  }

  clearCookie(name: string) {
    return this.cookie(name, '', { maxAge: 0 });
  }

  get done() {
    return this.finished;
  }

  toResponse(): Response {
    const body = this.payload === null ? null : this.payload;
    return new Response(body, { status: this.statusCode, headers: this.headers });
  }
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export interface IncomingRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  body: any;
  headers: Record<string, string>;
  cookies: Record<string, string>;
}

export async function readRequest(request: any): Promise<IncomingRequest> {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    query[k] = v;
  });
  const headers: Record<string, string> = {};
  request.headers.forEach((v: string, k: string) => {
    headers[k.toLowerCase()] = v;
  });
  let body: any = {};
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const text = await request.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = {};
      }
    }
  }
  return {
    method: request.method,
    path: url.pathname,
    query,
    body,
    headers,
    cookies: parseCookies(request.headers.get('cookie')),
  };
}

/** Runs an Express-style handler chain against a plain request object. */
export async function runChain(handlers: Handler[], req: any, res: ResponseShim): Promise<void> {
  for (const handler of handlers) {
    let nextCalled = false;
    let release: () => void = () => {};
    const nextSignal = new Promise<void>((resolve) => {
      release = () => {
        nextCalled = true;
        resolve();
      };
    });
    let result: any;
    try {
      result = handler(req, res, release as NextFunction);
    } catch (err) {
      if (!res.done) res.status(500).json({ error: 'internal error' });
      console.error('[handler]', err);
      return;
    }
    const isMiddleware = handler.length >= 3;
    if (!isMiddleware) {
      await result;
      return;
    }
    await Promise.race([Promise.resolve(result), nextSignal]);
    if (!nextCalled) return;
  }
}

/** Express-style factory: the app calls Router(), not new Router(). */
export function Router(_options?: unknown): RouterImpl {
  return new RouterImpl();
}

export type Router = RouterImpl;
