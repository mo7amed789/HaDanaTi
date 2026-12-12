import { AppException, Env, Row } from './env';

// ---------- Password hashing: PBKDF2-HMAC-SHA256 via WebCrypto ----------
// Format: pbkdf2$<iterations>$<salt b64url>$<hash b64url>. Legacy bcrypt
// hashes ($2a$...) are rejected cleanly (new deployments start empty).

const PBKDF2_ITERATIONS = 100_000;

function b64urlEncode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function b64urlDecode(s: string): Uint8Array {
  const b64 = s.replaceAll('-', '+').replaceAll('_', '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, key, 256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64urlEncode(salt)}$${b64urlEncode(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored?.startsWith('pbkdf2$')) return false;
  try {
    const [, iterStr, saltB64, hashB64] = stored.split('$');
    const iterations = parseInt(iterStr, 10);
    if (!iterations || iterations < 1) return false;
    const expected = b64urlDecode(hashB64);
    const actual = await pbkdf2(password, b64urlDecode(saltB64), iterations);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

// ---------- JWT (HS256) ----------

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function createToken(env: Env, userId: string, nurseryId?: string | null, role?: string | null): Promise<string> {
  const header = b64urlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadObj: Record<string, unknown> = {
    userId,
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
  };
  if (nurseryId) payloadObj.activeNurseryId = nurseryId;
  if (role) payloadObj.activeRole = role;
  const payload = b64urlEncode(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const input = `${header}.${payload}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.JWT_SECRET), new TextEncoder().encode(input));
  return `${input}.${b64urlEncode(new Uint8Array(sig))}`;
}

export interface TokenClaims {
  userId: string;
  activeNurseryId?: string;
  activeRole?: string;
}

export async function verifyToken(env: Env, token: string): Promise<TokenClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw AppException.unauthorized();
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(headerB64)));
  } catch {
    throw AppException.unauthorized();
  }
  if (header.alg !== 'HS256') throw AppException.unauthorized();
  const ok = await crypto.subtle.verify(
    'HMAC', await hmacKey(env.JWT_SECRET), b64urlDecode(sigB64) as BufferSource, new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!ok) throw AppException.unauthorized();
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64)));
  } catch {
    throw AppException.unauthorized();
  }
  const exp = claims.exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp) || exp * 1000 < Date.now()) {
    throw AppException.unauthorized();
  }
  const rawUserId = claims.userId ?? claims.sub;
  if (typeof rawUserId !== 'string' || rawUserId.trim() === '') throw AppException.unauthorized();
  const activeNurseryId = typeof claims.activeNurseryId === 'string' ? claims.activeNurseryId : undefined;
  const activeRole = typeof claims.activeRole === 'string' ? claims.activeRole : undefined;
  return {
    userId: rawUserId,
    activeNurseryId,
    activeRole,
  };
}

// ---------- Current user + nursery context (loaded from DB every request) ----------

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  isPlatformOwner: boolean;
  activeNurseryId?: string;
  activeRole?: string;
}

export async function loadCurrentUser(env: Env, request: Request): Promise<AuthUser> {
  const auth = request.headers.get('Authorization') ?? '';
  let token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    const cookie = request.headers.get('Cookie') ?? '';
    const m = cookie.match(/(?:^|;\s*)hadanaty_token=([^;]+)/);
    if (m) token = decodeURIComponent(m[1]);
  }
  if (!token) throw AppException.unauthorized();
  const claims = await verifyToken(env, token);
  const user = await env.DB.prepare(
    'SELECT id, email, full_name, phone, is_platform_owner FROM users WHERE id = ?',
  ).bind(claims.userId).first<Row>();
  if (!user) throw AppException.unauthorized('المستخدم غير موجود');

  let activeNurseryId: string | undefined;
  let activeRole: string | undefined;
  if (claims.activeNurseryId && claims.activeRole) {
    const membership = await env.DB.prepare(
      `SELECT nursery_id, role FROM nursery_memberships
       WHERE user_id = ? AND nursery_id = ? AND role = ? AND is_active = 1`,
    ).bind(String(user.id), claims.activeNurseryId, claims.activeRole).first<Row>();
    if (membership) {
      activeNurseryId = String(membership.nursery_id);
      activeRole = String(membership.role);
    }
  }
  if (!activeNurseryId && Number(user.is_platform_owner) !== 1) {
    const membership = await env.DB.prepare(
      `SELECT nursery_id, role FROM nursery_memberships
       WHERE user_id = ? AND is_active = 1 ORDER BY created_at LIMIT 1`,
    ).bind(String(user.id)).first<Row>();
    if (membership) {
      activeNurseryId = String(membership.nursery_id);
      activeRole = String(membership.role);
    }
  }
  return {
    id: String(user.id),
    email: String(user.email),
    fullName: String(user.full_name),
    phone: (user.phone as string | null) ?? null,
    isPlatformOwner: Number(user.is_platform_owner) === 1,
    activeNurseryId,
    activeRole,
  };
}

export interface NurseryContext {
  nurseryId: string;
  role: string;
  membershipId: string;
  userId: string;
}

export async function nurseryContext(
  env: Env,
  user: AuthUser,
  nurseryId: string | undefined | null,
  allowedRoles: string[],
): Promise<NurseryContext> {
  if (!nurseryId) throw AppException.bad('معرّف الحضانة مطلوب للتحقق من الصلاحيات');
  const m = await env.DB.prepare(
    'SELECT id, role FROM nursery_memberships WHERE user_id = ? AND nursery_id = ? AND is_active = 1',
  ).bind(user.id, nurseryId).first<Row>();
  if (!m) throw AppException.forbidden('ليس لديك صلاحية الوصول إلى بيانات هذه الحضانة');
  const role = String(m.role);
  if (!allowedRoles.includes(role)) throw AppException.forbidden('دورك الحالي لا يسمح بتنفيذ هذه العملية');
  return { nurseryId, role, membershipId: String(m.id), userId: user.id };
}

export function requirePlatformOwner(user: AuthUser): void {
  if (!user.isPlatformOwner) throw AppException.forbidden('هذا الإجراء مخصص لمدير المنصة فقط');
}
