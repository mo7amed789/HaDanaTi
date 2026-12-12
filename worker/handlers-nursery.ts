import { AppException, Env, Row, all, isBlank, nowIso, one, run, todayUtc } from './env';
import { NurseryContext } from './security';
import { optionalEgyptPhone, optionalText, requireText } from './validation';

type Body = Record<string, any>;

export async function getDashboard(env: Env, nurseryId: string) {
  const today = todayUtc();
  const active = await one<{ c: number }>(env, `SELECT COUNT(*) AS c FROM children WHERE nursery_id = ? AND status = 'active'`, nurseryId);
  const att = await one<Row>(env,
    `SELECT SUM(CASE WHEN check_out_time IS NULL THEN 1 ELSE 0 END) AS present,
            SUM(CASE WHEN check_out_time IS NOT NULL THEN 1 ELSE 0 END) AS out,
            COUNT(*) AS total
       FROM attendance_records WHERE nursery_id = ? AND date = ?`, nurseryId, today);
  const invoiced = await one<{ s: number }>(env,
    `SELECT COALESCE(SUM(amount_piastres), 0) AS s FROM child_fee_invoices WHERE nursery_id = ? AND status != 'cancelled'`, nurseryId);
  const paid = await one<{ s: number }>(env,
    `SELECT COALESCE(SUM(CASE WHEN is_reversal = 1 THEN -amount_piastres ELSE amount_piastres END), 0) AS s
       FROM child_fee_payments WHERE nursery_id = ?`, nurseryId);
  const outstanding = Math.max(0, Number(invoiced?.s ?? 0) - Number(paid?.s ?? 0));
  const rooms = await one<{ c: number }>(env, 'SELECT COUNT(*) AS c FROM classrooms WHERE nursery_id = ?', nurseryId);
  const reports = await one<{ c: number }>(env, 'SELECT COUNT(*) AS c FROM daily_reports WHERE nursery_id = ? AND date = ?', nurseryId, today);
  const sub = await one<Row>(env,
    `SELECT s.status AS status, p.name AS plan_name, p.max_children AS max_children
       FROM nursery_subscriptions s JOIN saas_plans p ON p.id = s.plan_id WHERE s.nursery_id = ?`, nurseryId);
  const announcements = await all<Row>(env,
    `SELECT a.id AS id, a.title AS title, a.content AS content, a.created_at AS created_at, u.full_name AS author_name
       FROM announcements a JOIN users u ON u.id = a.author_user_id
      WHERE a.nursery_id = ? ORDER BY a.created_at DESC LIMIT 3`, nurseryId);

  return {
    activeChildrenCount: Number(active?.c ?? 0),
    attendanceToday: {
      totalLogged: Number(att?.total ?? 0),
      currentlyPresent: Number(att?.present ?? 0),
      checkedOut: Number(att?.out ?? 0),
    },
    outstandingBalancePiastres: outstanding,
    classroomsCount: Number(rooms?.c ?? 0),
    reportsCountToday: Number(reports?.c ?? 0),
    subscription: sub
      ? { status: sub.status, plan_name: sub.plan_name, max_children: sub.max_children }
      : null,
    recentAnnouncements: announcements,
  };
}

export async function getDetails(env: Env, ctx: NurseryContext) {
  const nursery = await one<Row>(env,
    'SELECT id, name, subdomain, phone, address, city, status, created_at FROM nurseries WHERE id = ?', ctx.nurseryId);
  if (!nursery) throw AppException.notFound('الحضانة غير موجودة');
  let staff: Row[] = [];
  if (ctx.role === 'admin') {
    staff = await all<Row>(env,
      `SELECT m.id AS membership_id, m.role AS role, m.is_active AS is_active, u.id AS user_id,
              u.full_name AS full_name, u.email AS email, u.phone AS phone
         FROM nursery_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.nursery_id = ? AND m.role IN ('admin', 'teacher')
        ORDER BY m.role, u.full_name`, ctx.nurseryId);
  }
  const settings = await getNurserySettings(env, ctx.nurseryId);
  return { nursery, staff, settings };
}

export async function getNurserySettings(env: Env, nurseryId: string) {
  const row = await one<Row>(env, 'SELECT * FROM nursery_settings WHERE nursery_id = ?', nurseryId);
  return {
    nursery_id: nurseryId,
    monthly_child_fee_piastres: Number(row?.monthly_child_fee_piastres ?? 0),
    proration_enabled: Number(row?.proration_enabled ?? 1),
    invoice_due_day: Number(row?.invoice_due_day ?? 1),
    workdays: row?.workdays_json ? JSON.parse(String(row.workdays_json)) : [0, 1, 2, 3, 4],
    holidays: row?.holidays_json ? JSON.parse(String(row.holidays_json)) : [],
    timezone: String(row?.timezone ?? 'Africa/Cairo'),
    attendance_start_time: String(row?.attendance_start_time ?? '07:00'),
    attendance_end_time: String(row?.attendance_end_time ?? '16:00'),
    allow_late_attendance: Number(row?.allow_late_attendance ?? 1),
    allow_parent_pickup: Number(row?.allow_parent_pickup ?? 1),
    notification_preferences: row?.notification_preferences_json ? JSON.parse(String(row.notification_preferences_json)) : {},
  };
}

export async function updateSettings(env: Env, ctx: NurseryContext, body: Body) {
  const nursery = await one(env, 'SELECT id FROM nurseries WHERE id = ?', ctx.nurseryId);
  if (!nursery) throw AppException.notFound('الحضانة غير موجودة');
  const sets: string[] = [];
  const params: unknown[] = [];
  if (body?.name !== undefined && body?.name !== null && !isBlank(body.name)) {
    sets.push('name = ?');
    params.push(requireText(body.name, 'اسم الحضانة', 2, 120));
  }
  if (body?.phone !== undefined) {
    const phone = optionalEgyptPhone(body.phone, 'هاتف الحضانة');
    if (phone !== null) {
      sets.push('phone = ?');
      params.push(phone);
    }
  }
  if (body?.address !== undefined && body?.address !== null && !isBlank(body.address)) {
    sets.push('address = ?');
    params.push(optionalText(body.address, 'العنوان', 250));
  }
  if (body?.city !== undefined && body?.city !== null && !isBlank(body.city)) {
    sets.push('city = ?');
    params.push(optionalText(body.city, 'المدينة', 80));
  }
  if (sets.length) await run(env, `UPDATE nurseries SET ${sets.join(', ')} WHERE id = ?`, ...params, ctx.nurseryId);
  const current = await getNurserySettings(env, ctx.nurseryId);
  const workdays: number[] = Array.isArray(body?.workdays) ? (body.workdays as unknown[]).map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6) : current.workdays as number[];
  const holidays: string[] = Array.isArray(body?.holidays) ? (body.holidays as unknown[]).filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) : current.holidays as string[];
  const fee = body?.monthlyChildFeePiastres === undefined ? current.monthly_child_fee_piastres : Number(body.monthlyChildFeePiastres);
  const dueDay = body?.invoiceDueDay === undefined ? current.invoice_due_day : Number(body.invoiceDueDay);
  if (!Number.isInteger(fee) || fee < 0 || fee > 50_000_000) throw AppException.bad('القيمة الشهرية الافتراضية غير صالحة');
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw AppException.bad('يوم استحقاق الفاتورة يجب أن يكون بين 1 و28');
  await run(env,
    `INSERT INTO nursery_settings (nursery_id, monthly_child_fee_piastres, proration_enabled, invoice_due_day, workdays_json, holidays_json, timezone, attendance_start_time, attendance_end_time, allow_late_attendance, allow_parent_pickup, notification_preferences_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(nursery_id) DO UPDATE SET monthly_child_fee_piastres = excluded.monthly_child_fee_piastres, proration_enabled = excluded.proration_enabled, invoice_due_day = excluded.invoice_due_day, workdays_json = excluded.workdays_json, holidays_json = excluded.holidays_json, timezone = excluded.timezone, attendance_start_time = excluded.attendance_start_time, attendance_end_time = excluded.attendance_end_time, allow_late_attendance = excluded.allow_late_attendance, allow_parent_pickup = excluded.allow_parent_pickup, notification_preferences_json = excluded.notification_preferences_json, updated_at = excluded.updated_at`,
    ctx.nurseryId, fee, body?.prorationEnabled === undefined ? current.proration_enabled : (body.prorationEnabled ? 1 : 0), dueDay,
    JSON.stringify(workdays.length ? Array.from(new Set(workdays)).sort((a, b) => a - b) : [0, 1, 2, 3, 4]), JSON.stringify(Array.from(new Set(holidays))), current.timezone,
    body?.attendanceStartTime ?? current.attendance_start_time, body?.attendanceEndTime ?? current.attendance_end_time,
    body?.allowLateAttendance === undefined ? current.allow_late_attendance : (body.allowLateAttendance ? 1 : 0),
    body?.allowParentPickup === undefined ? current.allow_parent_pickup : (body.allowParentPickup ? 1 : 0),
    JSON.stringify(body?.notificationPreferences ?? current.notification_preferences), nowIso(),
  );
  return { success: true, message: 'تم حفظ إعدادات الحضانة' };
}
