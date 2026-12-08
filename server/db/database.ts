// Cloudflare D1 adapter.
//
// The app was written against node:sqlite, whose statements are synchronous.
// D1 is asynchronous, so every call site now awaits these methods; the shape
// (prepare().all/get/run) is kept identical to keep the diff small.

export interface D1ResultLike {
  results?: any[];
  meta?: any;
}

export interface D1PreparedLike {
  bind(...values: any[]): D1PreparedLike;
  all(): Promise<D1ResultLike>;
  first(): Promise<any>;
  run(): Promise<any>;
}

export interface D1Like {
  prepare(sql: string): D1PreparedLike;
  exec(sql: string): Promise<any>;
}

let binding: D1Like | null = null;

export function setD1(d1: D1Like): void {
  binding = d1;
}

function d1(): D1Like {
  if (!binding) throw new Error('D1 binding is not set for this request');
  return binding;
}

/** D1 rejects undefined bindings; SQLite treats them as NULL. */
function normalise(args: any[]): any[] {
  if (args.length === 1 && Array.isArray(args[0])) return normalise(args[0]);
  return args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
}

export const db = {
  prepare(sql: string) {
    return {
      all: async (...args: any[]): Promise<any[]> => {
        const result = await d1().prepare(sql).bind(...normalise(args)).all();
        return result.results ?? [];
      },
      get: async (...args: any[]): Promise<any> => {
        return await d1().prepare(sql).bind(...normalise(args)).first();
      },
      run: async (...args: any[]): Promise<any> => {
        return await d1().prepare(sql).bind(...normalise(args)).run();
      },
    };
  },
  exec: async (sql: string): Promise<any> => {
    return await d1().exec(sql);
  },
};

/** Kept so existing imports keep compiling; the schema lives in worker/schema.sql. */
export async function initDatabase(): Promise<void> {
  // no-op on Workers
}
