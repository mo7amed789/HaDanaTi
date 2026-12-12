import { AppException, Env, Row, all, isBlank, newId, nowIso, one } from './env';
import { AuthUser, createToken, hashPassword, verifyPassword } from './security';
import { normalizeEgyptMobile, parseLoginIdentifier } from './validation';

type Body = Record<string, any>;

interface MembershipInfo { id: string; nurseryId: string; nurseryName: string; role: string }

async function getMemberships(env: Env, userId: string): Promise<MembershipInfo[]> {
  const rows = await all<Row>(
    env,
    `SELECT m.id AS id, m.nursery_id AS nursery_id, n.name AS nursery_name, m.role AS role
       FROM nursery_memberships m JOIN nurseries n ON n.id = m.nursery_id
      WHERE m.user_id = ? AND m.is_active = 1`,
    userId,
  );
  return rows.map((r) => ({
    id: String(r.id),
    nurseryId: String(r.nursery_id),
    nurseryName: String(r.nursery_name),
    role: String(r.role),
  }));
}

const toPayload = (m: MembershipInfo) => ({
  id: m.id,
  nurseryId: m.nurseryId,
  nurseryName: m.nurseryName,
  role: m.role,
});

async function buildSession(env: Env, user: Row) {
  const memberships = await getMemberships(env, String(user.id));
  const first = memberships[0];
  const token = await createToken(env, String(user.id), first?.nurseryId, first?.role);
  return buildSessionWith(env, user, memberships, token);
}

export async function buildSessionWith(env: Env, user: Row, _memberships: MembershipInfo[], token: string) {
  const memberships = _memberships;
  const first = memberships[0];
  return {
    token,
    user: {
      id: String(user.id),
      email: String(user.email),
      fullName: String(user.full_name),
      phone: (user.phone as string | null) ?? null,
      isPlatformOwner: Number(user.is_platform_owner) === 1,
      activeMembership: first ? toPayload(first) : null,
      memberships: memberships.map(toPayload),
    },
  };
}

export async function findUsersByEgyptPhone(env: Env, normalizedPhone: string): Promise<Row[]> {
  const candidates = [normalizedPhone, `2${normalizedPhone}`, `002${normalizedPhone}`];
  const rows = await all<Row>(
    env,
    `SELECT * FROM users
      WHERE phone IS NOT NULL
        AND replace(replace(replace(replace(replace(trim(phone), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') IN (?, ?, ?)`,
    candidates[0], candidates[1], candidates[2],
  );
  return rows.filter((r) => normalizeEgyptMobile(r.phone) === normalizedPhone);
}

export async function login(env: Env, body: Body) {
  const identifierRaw = body?.identifier ?? body?.phone ?? body?.email;
  const password = body?.password;
  if (isBlank(identifierRaw) || !password || String(password) === '')
    throw AppException.bad('رقم الموبايل المصري (أو البريد الإلكتروني) وكلمة المرور مطلوبان');

  const parsed = parseLoginIdentifier(identifierRaw);
  let matchedUser: Row | null = null;

  if (parsed.kind === 'email') {
    const user = await one<Row>(env, 'SELECT * FROM users WHERE lower(email) = ?', parsed.value);
    if (user && user.password_hash && await verifyPassword(String(password), String(user.password_hash))) {
      matchedUser = user;
    }
  } else {
    const candidates = await findUsersByEgyptPhone(env, parsed.value);
    for (const candidate of candidates) {
      if (candidate.password_hash && await verifyPassword(String(password), String(candidate.password_hash))) {
        matchedUser = candidate;
        break;
      }
    }
  }

  if (!matchedUser) {
    throw AppException.unauthorized('رقم الموبايل أو البريد الإلكتروني أو كلمة المرور غير صحيحة');
  }
  return buildSession(env, matchedUser);
}

export async function switchMembership(env: Env, user: AuthUser, body: Body) {
  const nurseryId = body?.nurseryId;
  const role = body?.role;
  if (isBlank(nurseryId) || isBlank(role))
    throw AppException.bad('معرّف الحضانة والدور مطلوبان');
  const m = await one<Row>(
    env,
    `SELECT m.id AS id, m.nursery_id AS nursery_id, n.name AS nursery_name, m.role AS role
       FROM nursery_memberships m JOIN nurseries n ON n.id = m.nursery_id
      WHERE m.user_id = ? AND m.nursery_id = ? AND m.role = ? AND m.is_active = 1`,
    user.id, String(nurseryId), String(role),
  );
  if (!m) throw AppException.forbidden('لا تمتلك صلاحية لهذا الدور في هذه الحضانة');
  const info: MembershipInfo = {
    id: String(m.id),
    nurseryId: String(m.nursery_id),
    nurseryName: String(m.nursery_name),
    role: String(m.role),
  };
  const token = await createToken(env, user.id, info.nurseryId, info.role);
  return { token, activeMembership: toPayload(info) };
}

export async function me(env: Env, user: AuthUser) {
  const memberships = await getMemberships(env, user.id);
  const active = memberships.find((m) => m.nurseryId === user.activeNurseryId && m.role === user.activeRole);
  const fresh = await one<Row>(env, 'SELECT id, email, full_name, phone, is_platform_owner FROM users WHERE id = ?', user.id);
  if (!fresh) throw AppException.unauthorized('المستخدم غير موجود');
  return {
    user: {
      id: String(fresh.id),
      email: String(fresh.email),
      fullName: String(fresh.full_name),
      phone: (fresh.phone as string | null) ?? null,
      isPlatformOwner: Number(fresh.is_platform_owner) === 1,
      activeMembership: active ? toPayload(active) : null,
      memberships: memberships.map(toPayload),
    },
  };
}

let ownerEnsured = false;

export async function ensurePlatformOwner(env: Env): Promise<void> {
  if (ownerEnsured) return;
  ownerEnsured = true;
  const count = await one<{ c: number }>(env, 'SELECT COUNT(*) AS c FROM users');
  if (count && Number(count.c) > 0) return;
  const email = env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
  const password = env.PLATFORM_OWNER_PASSWORD?.trim();
  if (!email || !password || password.length < 12) return; // no default account, ever
  const hash = await hashPassword(password);
  const userId = newId('user');
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    ).bind(
      userId, email, hash,
      env.PLATFORM_OWNER_NAME?.trim() || 'مدير المنصة',
      env.PLATFORM_OWNER_PHONE?.trim() || null,
      nowIso(),
    ),
    env.DB.prepare(
      'INSERT INTO audit_logs (id, nursery_id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(newId('audit'), null, userId, 'CREATE_PLATFORM_OWNER', 'user', email, '{}', nowIso()),
  ]);
}
