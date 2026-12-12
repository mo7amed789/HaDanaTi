import { AppException, Env, Row, all, audit, batch, isBlank, newId, nowIso, one, run, stmt, todayUtc } from './env';
import { AuthUser, hashPassword } from './security';
import { findUsersByEgyptPhone } from './handlers-auth';
import {
  optionalEgyptMobile,
  optionalEgyptPhone,
  optionalSubdomain,
  optionalText,
  requireEmail,
  requireEnum,
  requireIntRange,
  requirePassword,
  requireText,
} from './validation';

type Body = Record<string, any>;
const PLATFORM_CHILD_FEE_PIASTRES = 1000;

export async function getStats(env: Env) {
  const nurseries = await one<{ c: number }>(env, 'SELECT COUNT(*) AS c FROM nurseries');
  const activeSubs = await one<{ c: number }>(env, `SELECT COUNT(*) AS c FROM nursery_subscriptions WHERE status = 'active'`);
  const revenue = await one<{ s: number }>(env, 'SELECT COALESCE(SUM(amount_piastres), 0) AS s FROM subscription_payments');
  const children = await one<{ c: number }>(env, `SELECT COUNT(*) AS c FROM children WHERE status = 'active'`);
  return {
    totalNurseries: Number(nurseries?.c ?? 0),
    activeSubscriptions: Number(activeSubs?.c ?? 0),
    totalRevenuePiastres: Number(revenue?.s ?? 0),
    totalChildrenAcrossAllNurseries: Number(children?.c ?? 0),
  };
}

export async function listNurseries(env: Env) {
  const nurseries = await all<Row>(env, 'SELECT * FROM nurseries ORDER BY created_at DESC');
  const subs = await all<Row>(env, 'SELECT * FROM nursery_subscriptions');
  const plans = await all<Row>(env, 'SELECT * FROM saas_plans');
  const counts = await all<Row>(env,
    `SELECT nursery_id, COUNT(*) AS c FROM children WHERE status = 'active' GROUP BY nursery_id`);
  const countMap = new Map(counts.map((r) => [String(r.nursery_id), Number(r.c)]));
  const admins = await all<Row>(env,
    `SELECT m.nursery_id AS nursery_id, u.full_name AS full_name, u.email AS email
       FROM nursery_memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'admin'`);
  const adminMap = new Map(admins.map((a) => [String(a.nursery_id), a]));
  const subMap = new Map(subs.map((s) => [String(s.nursery_id), s]));
  const planMap = new Map(plans.map((p) => [String(p.id), p]));

  return {
    nurseries: nurseries.map((n) => {
      const sub = subMap.get(String(n.id));
      const plan = sub ? planMap.get(String(sub.plan_id)) : undefined;
      const admin = adminMap.get(String(n.id));
      return {
        id: n.id,
        name: n.name,
        subdomain: n.subdomain ?? null,
        phone: n.phone ?? null,
        address: n.address ?? null,
        city: n.city ?? null,
        nursery_status: n.status,
        created_at: n.created_at,
        subscription_status: sub?.status ?? null,
        start_date: sub?.start_date ?? null,
        current_period_end: sub?.current_period_end ?? null,
        plan_id: plan?.id ?? null,
        plan_name: plan?.name ?? null,
        max_children: plan?.max_children ?? null,
        monthly_price_piastres: plan?.monthly_price_piastres ?? null,
        active_children_count: countMap.get(String(n.id)) ?? 0,
        platform_monthly_fee_piastres: (countMap.get(String(n.id)) ?? 0) * PLATFORM_CHILD_FEE_PIASTRES,
        admin_name: admin?.full_name ?? null,
        admin_email: admin?.email ?? null,
      };
    }),
  };
}

export async function createNursery(env: Env, currentUser: AuthUser, body: Body) {
  const name = requireText(body?.name, 'اسم الحضانة', 2, 120);
  const planId = requireText(body?.planId, 'الباقة', 1, 80);
  const adminName = requireText(body?.adminName, 'اسم المدير', 2, 100);
  const email = requireEmail(body?.adminEmail, 'البريد الإلكتروني للمدير');
  const subdomain = optionalSubdomain(body?.subdomain);
  const phone = optionalEgyptPhone(body?.phone, 'هاتف الحضانة');
  const address = optionalText(body?.address, 'العنوان', 250);
  const city = optionalText(body?.city, 'المدينة', 80) ?? 'القاهرة';
  const adminPhone = optionalEgyptMobile(body?.adminPhone, 'رقم موبايل المدير');

  const plan = await one(env, 'SELECT id FROM saas_plans WHERE id = ?', planId);
  if (!plan) throw AppException.bad('الباقة المختارة غير موجودة');

  if (subdomain) {
    const dup = await one(env, 'SELECT id FROM nurseries WHERE subdomain = ?', subdomain);
    if (dup) throw AppException.bad('اسم النطاق الفرعي مستخدم بالفعل');
  }

  const adminPassword = isBlank(body?.adminPassword) ? null : requirePassword(body.adminPassword, 8, 'كلمة مرور المدير');

  const existingUser = await one<Row>(env, 'SELECT * FROM users WHERE lower(email) = ?', email);
  if (existingUser && Number(existingUser.is_platform_owner) === 1)
    throw AppException.bad('لا يمكن استخدام هذا البريد لمدير حضانة');
  if (!existingUser && adminPhone) {
    const phoneMatches = await findUsersByEgyptPhone(env, adminPhone);
    if (phoneMatches.length > 0) throw AppException.bad('رقم موبايل المدير مسجل بالفعل لحساب آخر');
  }

  const now = nowIso();
  const today = todayUtc();
  const nextMonth = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const nurseryId = newId('nursery');
  const stmts: D1PreparedStatement[] = [
    stmt(env,
      `INSERT INTO nurseries (id, name, subdomain, phone, address, city, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
      nurseryId, name, subdomain, phone, address, city, now),
    stmt(env,
      `INSERT INTO nursery_subscriptions (id, nursery_id, plan_id, status, start_date, current_period_end, created_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?)`,
      newId('sub'), nurseryId, planId, today, nextMonth, now),
  ];

  let adminUserId: string;
  if (!existingUser) {
    adminUserId = newId('user');
    stmts.push(stmt(env,
      'INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      adminUserId, email, adminPassword ? await hashPassword(adminPassword) : '',
      adminName, adminPhone, now));
  } else {
    adminUserId = String(existingUser.id);
  }
  stmts.push(stmt(env,
    `INSERT INTO nursery_memberships (id, user_id, nursery_id, role, is_active, created_at) VALUES (?, ?, ?, 'admin', 1, ?)`,
    newId('mem'), adminUserId, nurseryId, now));

  await batch(env, stmts);
  await audit(env, currentUser.id, 'CREATE_NURSERY', 'nursery', nurseryId, nurseryId, { name, planId, adminEmail: email });
  return { success: true, nurseryId, message: 'تم إنشاء الحضانة وتعيين المدير بنجاح' };
}

export async function updateNursery(env: Env, currentUser: AuthUser, nurseryId: string, body: Body) {
  const nursery = await one<Row>(env, 'SELECT * FROM nurseries WHERE id = ?', nurseryId);
  if (!nursery) throw AppException.notFound('الحضانة غير موجودة');

  if (body?.subscriptionStatus !== undefined && body.subscriptionStatus !== null) {
    requireEnum(body.subscriptionStatus, ['active', 'past_due', 'suspended', 'trial'] as const, 'حالة الاشتراك غير صالحة');
  }
  if (body?.planId !== undefined && body.planId !== null) {
    const plan = await one(env, 'SELECT id FROM saas_plans WHERE id = ?', body.planId);
    if (!plan) throw AppException.bad('الباقة المختارة غير موجودة');
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  if (body?.name !== undefined && body.name !== null) { sets.push('name = ?'); params.push(requireText(body.name, 'اسم الحضانة', 2, 120)); }
  if (body?.phone !== undefined) { sets.push('phone = ?'); params.push(optionalEgyptPhone(body.phone, 'هاتف الحضانة')); }
  if (body?.address !== undefined) { sets.push('address = ?'); params.push(optionalText(body.address, 'العنوان', 250)); }
  if (body?.city !== undefined) { sets.push('city = ?'); params.push(optionalText(body.city, 'المدينة', 80)); }
  const stmts: D1PreparedStatement[] = [];
  if (sets.length) stmts.push(stmt(env, `UPDATE nurseries SET ${sets.join(', ')} WHERE id = ?`, ...params, nurseryId));
  if (body?.subscriptionStatus !== undefined && body.subscriptionStatus !== null
    || body?.planId !== undefined && body.planId !== null) {
    const subSets: string[] = [];
    const subParams: unknown[] = [];
    if (body.subscriptionStatus !== undefined && body.subscriptionStatus !== null) { subSets.push('status = ?'); subParams.push(body.subscriptionStatus); }
    if (body.planId !== undefined && body.planId !== null) { subSets.push('plan_id = ?'); subParams.push(body.planId); }
    if (subSets.length) stmts.push(stmt(env, `UPDATE nursery_subscriptions SET ${subSets.join(', ')} WHERE nursery_id = ?`, ...subParams, nurseryId));
  }
  if (stmts.length) await batch(env, stmts);
  await audit(env, currentUser.id, 'UPDATE_NURSERY', 'nursery', nurseryId, nurseryId, body);
  return { success: true, message: 'تم تحديث بيانات الحضانة' };
}

export async function listPlans(env: Env) {
  const plans = await all<Row>(env,
    `SELECT id, name, max_children, monthly_price_piastres, is_active FROM saas_plans ORDER BY monthly_price_piastres`);
  return { plans };
}

export async function recordSubscriptionPayment(env: Env, currentUser: AuthUser, body: Body) {
  const nurseryId = requireText(body?.nurseryId, 'معرّف الحضانة', 1, 80);
  const amount = requireIntRange(body?.amountPiastres, 'المبلغ بالقرش', 100, 100_000_000);
  const referenceNo = requireText(body?.referenceNo, 'رقم الإيصال/المرجع', 2, 100);
  const paymentMethod = isBlank(body?.paymentMethod)
    ? 'manual_cash'
    : requireEnum(body.paymentMethod, ['manual_cash', 'cash', 'instapay', 'vodafone_cash', 'bank_transfer'] as const, 'طريقة الدفع غير صالحة');
  const notes = optionalText(body?.notes, 'الملاحظات', 500);
  const nursery = await one(env, 'SELECT id FROM nurseries WHERE id = ?', nurseryId);
  if (!nursery) throw AppException.bad('الحضانة غير موجودة');

  const paymentId = newId('subpay');
  const periodEnd = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  await batch(env, [
    stmt(env,
      `INSERT INTO subscription_payments (id, nursery_id, amount_piastres, payment_date, payment_method, reference_no, notes, created_by_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      paymentId, nurseryId, amount, todayUtc(), paymentMethod, referenceNo, notes, currentUser.id, nowIso()),
    stmt(env,
      `UPDATE nursery_subscriptions SET status = 'active', current_period_end = ? WHERE nursery_id = ?`,
      periodEnd, nurseryId),
  ]);
  await audit(env, currentUser.id, 'RECORD_SUBSCRIPTION_PAYMENT', 'subscription_payment', paymentId, nurseryId,
    { amountPiastres: amount, referenceNo });
  return { success: true, paymentId, message: 'تم تسجيل دفعة الاشتراك وتمديد الصلاحية بنجاح' };
}

export async function listAuditLogs(env: Env) {
  const logs = await all<Row>(env,
    `SELECT l.id AS id, l.action AS action, l.entity_type AS entity_type, l.entity_id AS entity_id,
            l.details_json AS details_json, l.created_at AS created_at,
            u.full_name AS user_name, u.email AS user_email, n.name AS nursery_name
       FROM audit_logs l
       JOIN users u ON u.id = l.user_id
       LEFT JOIN nurseries n ON n.id = l.nursery_id
      ORDER BY l.created_at DESC LIMIT 100`);
  return { logs };
}
