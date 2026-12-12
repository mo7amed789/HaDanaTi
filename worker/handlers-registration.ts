import { AppException, Env, Row, all, audit, batch, isBlank, isUniqueViolation, newId, nowIso, one, run, stmt, todayUtc } from './env';
import { NurseryContext, createToken, hashPassword, verifyPassword } from './security';
import { buildSessionWith, findUsersByEgyptPhone } from './handlers-auth';
import { notifyPlatformOwners } from './handlers-notifications';
import {
  optionalEgyptPhone,
  optionalText,
  requireEgyptMobile,
  requireEmail,
  requireEnum,
  requirePassword,
  requireText,
} from './validation';

type Body = Record<string, any>;

/** Public (unauthenticated) trial sign-up. Creates a nursery + active
 * trial subscription on the chosen plan + admin login, then logs in.
 * The plan field is validated server-side; the email must be free (or be
 * an existing non-owner user, which then just gains the admin membership). */
export async function registerNursery(env: Env, body: Body) {
  const name = requireText(body?.name, 'اسم الحضانة', 2, 120);
  const adminName = requireText(body?.adminName, 'اسم المدير', 2, 100);
  const email = requireEmail(body?.adminEmail, 'البريد الإلكتروني للمدير');
  const password = requirePassword(body?.adminPassword, 10, 'كلمة المرور');
  const adminPhone = requireEgyptMobile(body?.adminPhone, 'رقم موبايل المدير');
  const nurseryPhone = optionalEgyptPhone(body?.phone, 'هاتف الحضانة');
  const address = optionalText(body?.address, 'العنوان', 250);
  const city = optionalText(body?.city, 'المدينة', 80) ?? 'القاهرة';

  const planId = isBlank(body?.planId) ? 'plan-starter' : String(body.planId).trim();
  const plan = await one<Row>(env, 'SELECT id FROM saas_plans WHERE id = ? AND is_active = 1', planId);
  if (!plan) throw AppException.bad('الباقة المختارة غير متاحة');

  const existing = await one<Row>(env, 'SELECT id, password_hash, is_platform_owner FROM users WHERE lower(email) = ?', email);
  if (existing && Number(existing.is_platform_owner) === 1)
    throw AppException.bad('هذا البريد مستخدم من قبل. سجّل دخولك بدلاً من ذلك');
  if (existing && !(await verifyPassword(password, String(existing.password_hash ?? ''))))
    throw AppException.unauthorized('هذا البريد مسجل من قبل. أدخل كلمة المرور الصحيحة لهذا الحساب، أو سجّل دخولك أولاً');

  if (!existing) {
    const phoneMatches = await findUsersByEgyptPhone(env, adminPhone);
    if (phoneMatches.length > 0) {
      throw AppException.bad('رقم الموبايل مسجل بالفعل لحساب آخر. سجّل دخولك أو استخدم رقماً آخر');
    }
  }

  const now = nowIso();
  const today = todayUtc();
  const trialEnd = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const nurseryId = newId('nursery');
  const stmts: D1PreparedStatement[] = [
    stmt(env,
      `INSERT INTO nurseries (id, name, phone, address, city, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
      nurseryId, name, nurseryPhone, address, city, now),
    stmt(env,
      `INSERT INTO nursery_subscriptions (id, nursery_id, plan_id, status, start_date, current_period_end, created_at)
       VALUES (?, ?, ?, 'trial', ?, ?, ?)`,
      newId('sub'), nurseryId, planId, today, trialEnd, now),
  ];

  let adminUserId: string;
  if (existing) {
    adminUserId = String(existing.id);
  } else {
    adminUserId = newId('user');
    stmts.push(stmt(env,
      'INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      adminUserId, email, await hashPassword(password),
      adminName, adminPhone, now));
  }
  stmts.push(stmt(env,
    `INSERT INTO nursery_memberships (id, user_id, nursery_id, role, is_active, created_at) VALUES (?, ?, ?, 'admin', 1, ?)`,
    newId('mem'), adminUserId, nurseryId, now));

  try {
    await batch(env, stmts);
  } catch (e) {
    if (isUniqueViolation(e)) throw AppException.bad('هذا البريد مستخدم من قبل. سجّل دخولك بدلاً من ذلك');
    throw e;
  }
  await audit(env, adminUserId, 'REGISTER_NURSERY_TRIAL', 'nursery', nurseryId, nurseryId,
    { name, planId });
  await notifyPlatformOwners(env, { type: 'registration', title: 'حضانة جديدة قيد التجربة', body: `تم تسجيل حضانة ${name} على المنصة.`, targetTab: 'platform_nurseries', entityType: 'nursery', entityId: nurseryId });
  const user = await one<Row>(env, 'SELECT * FROM users WHERE id = ?', adminUserId);
  if (!user) throw AppException.bad('تعذر إنشاء الحساب');
  const token = await createToken(env, adminUserId, nurseryId, 'admin');
  const session = await buildSessionWith(env, user, [{
    id: '', nurseryId, nurseryName: name, role: 'admin',
  }], token);
  return { ...session, trialEndsAt: trialEnd };
}

/** Nursery admin creates a teacher / driver / extra-admin account. */
export async function createStaffMember(env: Env, ctx: NurseryContext, body: Body) {
  const role = requireEnum(body?.role, ['teacher', 'driver', 'admin'] as const, 'الدور يجب أن يكون معلمة أو سائقاً أو مديراً');
  const fullName = requireText(body?.fullName, 'الاسم الكامل', 2, 100);
  // Email is optional. The phone number is the login identity, so it stays mandatory.
  const rawEmail = typeof body?.email === 'string' ? body.email.trim() : '';
  const email = rawEmail ? requireEmail(rawEmail, 'البريد الإلكتروني') : '';
  const password = requirePassword(body?.password, 10, 'كلمة المرور');

  const existing = email
    ? await one<Row>(env, 'SELECT id, password_hash, is_platform_owner FROM users WHERE lower(email) = ?', email)
    : null;
  if (existing && Number(existing.is_platform_owner) === 1)
    throw AppException.bad('هذا البريد مخصص لمدير المنصة');
  if (existing && String(existing.password_hash ?? '') !== '' && !(await verifyPassword(password, String(existing.password_hash))))
    throw AppException.unauthorized('كلمة المرور لا تطابق هذا الحساب الموجود. أدخل كلمة المرور الحالية لهذا البريد');
  if (existing) {
    const dup = await one(env,
      'SELECT id FROM nursery_memberships WHERE user_id = ? AND nursery_id = ? AND role = ?',
      existing.id, ctx.nurseryId, role);
    if (dup) throw AppException.bad('هذا المستخدم لديه هذا الدور في الحضانة مسبقاً');
    const memberId = newId('mem');
    await env.DB.prepare(
      `INSERT INTO nursery_memberships (id, user_id, nursery_id, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`,
    ).bind(memberId, existing.id, ctx.nurseryId, role, nowIso()).run();
    await audit(env, ctx.userId, 'ADD_STAFF_MEMBER', 'nursery_membership', memberId, ctx.nurseryId, { role, email });
    return { success: true, userId: String(existing.id), message: 'تمت إضافة العضو للحضانة' };
  }

  const phone = requireEgyptMobile(body?.phone, 'رقم موبايل الموظف');
  // users.email is required and unique. Use a private address when the manager leaves it empty.
  const storedEmail = email || `staff-${phone.replace(/\D/g, '')}@hadanaty.local`;
  const phoneMatches = await findUsersByEgyptPhone(env, phone);
  if (phoneMatches.length > 0) {
    throw AppException.bad('رقم الموبايل مسجل بالفعل لحساب آخر');
  }

  const userId = newId('user');
  const memberId = newId('mem');
  try {
    await batch(env, [
      stmt(env,
        'INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
        userId, storedEmail, await hashPassword(password),
        fullName, phone, nowIso()),
      stmt(env,
        `INSERT INTO nursery_memberships (id, user_id, nursery_id, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`,
        memberId, userId, ctx.nurseryId, role, nowIso()),
    ]);
  } catch (e) {
    if (isUniqueViolation(e)) throw AppException.bad('هذا البريد مستخدم من قبل');
    throw e;
  }
  await audit(env, ctx.userId, 'ADD_STAFF_MEMBER', 'nursery_membership', memberId, ctx.nurseryId, { role, email: storedEmail, phone });
  return { success: true, userId, message: 'تم إنشاء حساب العضو بنجاح' };
}

/** Nursery admin can disable / re-enable a staff membership. */
export async function setStaffActive(env: Env, ctx: NurseryContext, membershipId: string, body: Body) {
  if (body?.isActive !== true && body?.isActive !== false)
    throw AppException.bad('حالة العضو غير صالحة');
  const m = await one<Row>(env,
    'SELECT id, user_id FROM nursery_memberships WHERE id = ? AND nursery_id = ?', membershipId, ctx.nurseryId);
  if (!m) throw AppException.notFound('العضوية غير موجودة');
  if (String(m.user_id) === ctx.userId && body.isActive === false)
    throw AppException.bad('لا يمكنك تعطيل عضويتك الخاصة');
  await env.DB.prepare('UPDATE nursery_memberships SET is_active = ? WHERE id = ?')
    .bind(body.isActive ? 1 : 0, membershipId).run();
  await audit(env, ctx.userId, body.isActive ? 'ENABLE_STAFF_MEMBER' : 'DISABLE_STAFF_MEMBER',
    'nursery_membership', membershipId, ctx.nurseryId, null);
  return { success: true, message: body.isActive ? 'تم تفعيل العضو' : 'تم تعطيل العضو' };
}

export async function removeStaffMember(env: Env, ctx: NurseryContext, membershipId: string) {
  const member = await one<Row>(env, 'SELECT id, user_id, role FROM nursery_memberships WHERE id = ? AND nursery_id = ?', membershipId, ctx.nurseryId);
  if (!member) throw AppException.notFound('العضوية غير موجودة');
  if (String(member.user_id) === ctx.userId) throw AppException.bad('لا يمكنك إزالة عضويتك الخاصة');
  await run(env, 'UPDATE nursery_memberships SET is_active = 0 WHERE id = ? AND nursery_id = ?', membershipId, ctx.nurseryId);
  await audit(env, ctx.userId, 'REMOVE_STAFF_MEMBER', 'nursery_membership', membershipId, ctx.nurseryId, { role: member.role });
  return { success: true, message: 'تمت إزالة العضو من الحضانة' };
}

export async function listStaff(env: Env, ctx: NurseryContext) {
  return {
    staff: await all<Row>(env,
      `SELECT m.id AS membership_id, m.role AS role, m.is_active AS is_active,
              u.id AS user_id, u.full_name AS full_name, u.email AS email, u.phone AS phone, m.created_at AS created_at
         FROM nursery_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.nursery_id = ? AND m.role IN ('admin', 'teacher', 'driver')
        ORDER BY m.role, u.full_name`,
      ctx.nurseryId),
  };
}
