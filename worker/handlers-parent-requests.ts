import { AppException, Env, Row, all, audit, isBlank, newId, nowIso, one, run } from './env';
import { NurseryContext } from './security';
import { notifyNurseryMembers, notifyUsers } from './handlers-notifications';
import { optionalText, requireEgyptPhone, requireEnum, requireIsoDate, requireText } from './validation';

type Body = Record<string, any>;

export async function listAbsenceNotices(env: Env, ctx: NurseryContext) {
  let sql = `SELECT n.id AS id, n.child_id AS child_id, n.start_date AS start_date, n.end_date AS end_date,
                    n.reason AS reason, n.status AS status, n.created_at AS created_at,
                    c.first_name AS first_name, c.last_name AS last_name, cl.name AS classroom_name,
                    u.full_name AS parent_name, u.phone AS parent_phone
               FROM absence_notices n
               JOIN children c ON c.id = n.child_id
               LEFT JOIN classrooms cl ON cl.id = c.classroom_id
               JOIN users u ON u.id = n.parent_user_id
              WHERE n.nursery_id = ?`;
  const params: unknown[] = [ctx.nurseryId];
  if (ctx.role === 'parent') {
    sql += ' AND n.parent_user_id = ?';
    params.push(ctx.userId);
  } else if (ctx.role === 'teacher') {
    sql += ` AND EXISTS (SELECT 1 FROM teacher_classroom_assignments a
                          WHERE a.teacher_user_id = ? AND a.nursery_id = ? AND a.classroom_id = c.classroom_id)`;
    params.push(ctx.userId, ctx.nurseryId);
  }
  sql += ' ORDER BY n.created_at DESC';
  const rows = await all<Row>(env, sql, ...params);
  return { notices: rows };
}

export async function submitAbsenceNotice(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'الطفل', 1, 80);
  const startDate = requireIsoDate(body?.startDate, 'تاريخ البداية');
  const endDate = requireIsoDate(body?.endDate, 'تاريخ النهاية');
  if (endDate < startDate) throw AppException.bad('تاريخ النهاية يجب أن يكون مساوياً أو بعد تاريخ البداية');
  const reason = requireText(body?.reason, 'سبب الغياب', 3, 1000);
  const linked = await one(env, 'SELECT id FROM parent_child_links WHERE child_id = ? AND parent_user_id = ? AND nursery_id = ?',
    childId, ctx.userId, ctx.nurseryId);
  if (!linked) throw AppException.forbidden('الطفل غير مرتبط بحسابك');
  const id = newId('abs');
  await run(env,
    `INSERT INTO absence_notices (id, nursery_id, child_id, parent_user_id, start_date, end_date, reason, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`,
    id, ctx.nurseryId, childId, ctx.userId, startDate, endDate, reason, nowIso());
  await audit(env, ctx.userId, 'SUBMIT_ABSENCE_NOTICE', 'absence_notice', id, ctx.nurseryId, { childId, startDate, endDate });
  await notifyNurseryMembers(env, ctx.nurseryId, ['admin', 'teacher'], { type: 'absence_notice', title: 'إشعار غياب جديد', body: 'أرسل ولي الأمر إشعار غياب جديدًا يحتاج إلى المتابعة.', targetTab: 'admin_announcements', entityType: 'absence_notice', entityId: id }, ctx.userId);
  return { success: true, noticeId: id, message: 'تم إرسال إشعار الغياب بنجاح لإدارة الحضانة' };
}

export async function acknowledgeAbsence(env: Env, ctx: NurseryContext, noticeId: string) {
  const notice = await one<Row>(env, 'SELECT parent_user_id FROM absence_notices WHERE id = ? AND nursery_id = ?', noticeId, ctx.nurseryId);
  if (!notice) throw AppException.notFound('إشعار الغياب غير موجود');
  await run(env, `UPDATE absence_notices SET status = 'acknowledged' WHERE id = ? AND nursery_id = ?`, noticeId, ctx.nurseryId);
  await notifyUsers(env, [String(notice.parent_user_id)], { nurseryId: ctx.nurseryId, type: 'absence_notice', title: 'تم تأكيد إشعار الغياب', body: 'تم تأكيد استلام إشعار الغياب من الحضانة.', targetTab: 'parent_requests', entityType: 'absence_notice', entityId: noticeId });
  return { success: true, message: 'تم تأكيد استلام إشعار الغياب' };
}

export async function listContactChangeRequests(env: Env, ctx: NurseryContext) {
  let sql = `SELECT r.id AS id, r.child_id AS child_id, r.parent_user_id AS parent_user_id,
                    r.requested_data_json AS requested_data_json, r.status AS status, r.review_notes AS review_notes,
                    r.created_at AS created_at, c.first_name AS first_name, c.last_name AS last_name,
                    u.full_name AS parent_name, rev.full_name AS reviewer_name
               FROM contact_change_requests r
               JOIN children c ON c.id = r.child_id
               JOIN users u ON u.id = r.parent_user_id
               LEFT JOIN users rev ON rev.id = r.reviewed_by_user_id
              WHERE r.nursery_id = ?`;
  const params: unknown[] = [ctx.nurseryId];
  if (ctx.role === 'parent') { sql += ' AND r.parent_user_id = ?'; params.push(ctx.userId); }
  sql += ' ORDER BY r.created_at DESC';
  const rows = await all<Row>(env, sql, ...params);
  return { requests: rows };
}

export async function submitContactChange(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'الطفل', 1, 80);
  const emergencyContactName = requireText(body?.emergencyContactName, 'اسم جهة الاتصال في الطوارئ', 2, 100);
  const emergencyContactPhone = requireEgyptPhone(body?.emergencyContactPhone, 'رقم جهة الاتصال في الطوارئ');
  const notes = optionalText(body?.notes, 'الملاحظات', 500);
  const linked = await one(env, 'SELECT id FROM parent_child_links WHERE child_id = ? AND parent_user_id = ? AND nursery_id = ?',
    childId, ctx.userId, ctx.nurseryId);
  if (!linked) throw AppException.forbidden('الطفل غير مرتبط بحسابك');
  const id = newId('ccr');
  const json = JSON.stringify({
    emergencyContactName,
    emergencyContactPhone,
    notes,
  });
  await run(env,
    `INSERT INTO contact_change_requests (id, nursery_id, child_id, parent_user_id, requested_data_json, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
    id, ctx.nurseryId, childId, ctx.userId, json, nowIso());
  await audit(env, ctx.userId, 'SUBMIT_CONTACT_CHANGE_REQUEST', 'contact_change_request', id, ctx.nurseryId, { childId });
  await notifyNurseryMembers(env, ctx.nurseryId, ['admin'], { type: 'contact_change', title: 'طلب تحديث بيانات طوارئ', body: 'يوجد طلب جديد لمراجعة بيانات الطوارئ لطفل.', targetTab: 'admin_announcements', entityType: 'contact_change_request', entityId: id }, ctx.userId);
  return { success: true, requestId: id, message: 'تم تقديم طلب تحديث بيانات الطوارئ لمراجعة إدارة الحضانة' };
}

export async function reviewContactChange(env: Env, ctx: NurseryContext, requestId: string, body: Body) {
  const action = requireEnum(body?.action, ['approve', 'reject'] as const, 'الإجراء يجب أن يكون قبول (approve) أو رفض (reject)');
  const reviewNotes = optionalText(body?.reviewNotes, 'ملاحظات المراجعة', 500);
  const change = await one<Row>(env, 'SELECT * FROM contact_change_requests WHERE id = ? AND nursery_id = ?', requestId, ctx.nurseryId);
  if (!change) throw AppException.notFound('الطلب غير موجود');
  if (change.status !== 'pending') throw AppException.bad('تمت مراجعة هذا الطلب مسبقاً');

  const status = action === 'approve' ? 'approved' : 'rejected';
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('UPDATE contact_change_requests SET status = ?, reviewed_by_user_id = ?, review_notes = ? WHERE id = ?')
      .bind(status, ctx.userId, reviewNotes, requestId),
  ];
  if (action === 'approve') {
    let data: any = {};
    try { data = JSON.parse(String(change.requested_data_json ?? '{}')); } catch { data = {}; }
    const child = await one(env, 'SELECT id FROM children WHERE id = ? AND nursery_id = ?', change.child_id, ctx.nurseryId);
    if (child) {
      stmts.push(env.DB.prepare(
        'UPDATE children SET emergency_contact_name = COALESCE(?, emergency_contact_name), emergency_contact_phone = COALESCE(?, emergency_contact_phone) WHERE id = ?',
      ).bind(data.emergencyContactName ?? null, data.emergencyContactPhone ?? null, change.child_id));
    }
  }
  await env.DB.batch(stmts);
  await audit(env, ctx.userId, `REVIEW_CONTACT_CHANGE_${action.toUpperCase()}`, 'contact_change_request', requestId, ctx.nurseryId,
    { childId: change.child_id, action, reviewNotes });
  await notifyUsers(env, [String(change.parent_user_id)], { nurseryId: ctx.nurseryId, type: 'contact_change', title: status === 'approved' ? 'تم قبول طلب بيانات الطوارئ' : 'تم رفض طلب بيانات الطوارئ', body: status === 'approved' ? 'تم تحديث بيانات الطوارئ بنجاح.' : 'تم رفض الطلب. راجع ملاحظات الإدارة.', targetTab: 'parent_requests', entityType: 'contact_change_request', entityId: requestId });
  return { success: true, message: action === 'approve' ? 'تم قبول الطلب وتحديث بيانات الطوارئ للطفل' : 'تم رفض الطلب' };
}
