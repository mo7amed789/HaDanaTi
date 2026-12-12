import { AppException, Env, Row, all, audit, isBlank, isUniqueViolation, newId, nowIso, one, run, todayUtc } from './env';
import { NurseryContext } from './security';
import { validateAttendanceCheckout } from './rules';
import { notifyParentsForChild } from './handlers-notifications';
import { getNurserySettings } from './handlers-nursery';
import { isWorkingDay } from './working-calendar';
import { optionalText, requireEnum, requireIsoDate, requireText, requireTimeHHMM } from './validation';

type Body = Record<string, any>;

async function ensureWorkingDate(env: Env, nurseryId: string, date: string) {
  const settings = await getNurserySettings(env, nurseryId);
  if (!isWorkingDay(date, { workdays: settings.workdays, holidays: settings.holidays }))
    throw AppException.bad('هذا التاريخ خارج أيام العمل المحددة للحضانة');
  return settings;
}

async function teacherRooms(env: Env, ctx: NurseryContext): Promise<string[]> {
  const rows = await all<Row>(env,
    'SELECT classroom_id FROM teacher_classroom_assignments WHERE teacher_user_id = ? AND nursery_id = ?',
    ctx.userId, ctx.nurseryId);
  return rows.map((r) => String(r.classroom_id));
}

async function getChildForAttendance(env: Env, ctx: NurseryContext, childId: string): Promise<Row> {
  const child = await one<Row>(env, 'SELECT * FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!child) throw AppException.notFound('الطفل غير موجود في هذه الحضانة');
  if (ctx.role === 'teacher') {
    const assigned = child.classroom_id
      ? await one(env, 'SELECT id FROM teacher_classroom_assignments WHERE classroom_id = ? AND teacher_user_id = ? AND nursery_id = ?',
          child.classroom_id, ctx.userId, ctx.nurseryId)
      : null;
    if (!assigned) throw AppException.forbidden('ليس لديك صلاحية لهذا الطفل');
  }
  return child;
}

export async function listAttendance(env: Env, ctx: NurseryContext, date: string | null, classroomId: string | null) {
  const recordDate = date && date.trim() !== '' ? date : todayUtc();
  let sql = `SELECT c.id AS child_id, c.first_name AS first_name, c.last_name AS last_name,
                    c.classroom_id AS classroom_id, cl.name AS classroom_name,
                    a.id AS attendance_id, a.status AS status, a.check_in_time AS check_in_time,
                    a.check_out_time AS check_out_time, a.pickup_person_name AS pickup_person_name,
                    u.full_name AS checked_out_by_user_name, a.notes AS notes
               FROM children c
               LEFT JOIN classrooms cl ON cl.id = c.classroom_id
               LEFT JOIN attendance_records a ON a.child_id = c.id AND a.date = ?
               LEFT JOIN users u ON u.id = a.checked_out_by_user_id
              WHERE c.nursery_id = ? AND c.status = 'active'`;
  const params: unknown[] = [recordDate, ctx.nurseryId];
  if (ctx.role === 'teacher') {
    const rooms = await teacherRooms(env, ctx);
    if (!rooms.length) sql += ' AND 1 = 0';
    else { sql += ` AND c.classroom_id IN (${rooms.map(() => '?').join(',')})`; params.push(...rooms); }
  }
  if (classroomId) { sql += ' AND c.classroom_id = ?'; params.push(classroomId); }
  sql += ' ORDER BY cl.name, c.first_name';
  const rows = await all<Row>(env, sql, ...params);
  const records = rows.map((r) => ({
    child_id: r.child_id,
    first_name: r.first_name,
    last_name: r.last_name,
    classroom_id: r.classroom_id ?? null,
    classroom_name: r.classroom_name ?? null,
    attendance_id: r.attendance_id ?? null,
    date: recordDate,
    status: r.status ?? 'unrecorded',
    check_in_time: r.check_in_time ?? null,
    check_out_time: r.check_out_time ?? null,
    pickup_person_name: r.pickup_person_name ?? null,
    checked_out_by_user_name: r.checked_out_by_user_name ?? null,
    notes: r.notes ?? null,
  }));
  return { date: recordDate, records };
}

export async function checkIn(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'معرّف الطفل', 1, 80);
  const recordDate = isBlank(body?.date) ? todayUtc() : requireIsoDate(body.date, 'تاريخ الحضور');
  await ensureWorkingDate(env, ctx.nurseryId, recordDate);
  const time = isBlank(body?.checkInTime) ? new Date().toISOString().slice(11, 16) : requireTimeHHMM(body.checkInTime, 'وقت الحضور');
  const notes = optionalText(body?.notes, 'ملاحظات الحضور', 500);
  const child = await getChildForAttendance(env, ctx, childId);

  const existing = await one<Row>(env, 'SELECT * FROM attendance_records WHERE child_id = ? AND date = ?', childId, recordDate);
  if (existing && existing.check_in_time) throw AppException.bad('تم تسجيل حضور هذا الطفل بالفعل لهذا اليوم');

  let attendanceId: string;
  try {
    if (existing) {
      attendanceId = String(existing.id);
      await run(env,
        'UPDATE attendance_records SET status = ?, check_in_time = ?, notes = COALESCE(?, notes) WHERE id = ?',
        'present', time, notes, attendanceId);
    } else {
      if (isBlank(child.classroom_id)) throw AppException.bad('الطفل غير مسند إلى فصل. يرجى تعيين فصل أولاً');
      attendanceId = newId('att');
      await run(env,
        `INSERT INTO attendance_records (id, nursery_id, child_id, classroom_id, date, status, check_in_time, notes, created_at)
         VALUES (?, ?, ?, ?, ?, 'present', ?, ?, ?)`,
        attendanceId, ctx.nurseryId, child.id, child.classroom_id, recordDate, time, notes, nowIso());
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw AppException.bad('تم تسجيل حضور هذا الطفل بالفعل لهذا اليوم');
    throw e;
  }
  await audit(env, ctx.userId, 'ATTENDANCE_CHECK_IN', 'attendance', attendanceId, ctx.nurseryId, { childId, date: recordDate, time });
  await notifyParentsForChild(env, ctx.nurseryId, childId, {
    type: 'attendance', title: 'تم تسجيل حضور طفلك', body: `تم تسجيل حضور الطفل اليوم في الساعة ${time}.`,
    targetTab: 'parent_timeline', entityType: 'attendance', entityId: attendanceId,
  });
  return { success: true, attendanceId, message: 'تم تسجيل الحضور بنجاح' };
}

export async function checkOut(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'معرّف الطفل', 1, 80);
  const pickupPersonName = requireText(body?.pickupPersonName, 'اسم الشخص المستلم', 2, 100);
  const recordDate = isBlank(body?.date) ? todayUtc() : requireIsoDate(body.date, 'تاريخ الانصراف');
  await ensureWorkingDate(env, ctx.nurseryId, recordDate);
  const time = isBlank(body?.checkOutTime) ? new Date().toISOString().slice(11, 16) : requireTimeHHMM(body.checkOutTime, 'وقت الانصراف');
  const notes = optionalText(body?.notes, 'ملاحظات الانصراف', 500);

  await getChildForAttendance(env, ctx, childId);
  const existing = await one<Row>(env, 'SELECT * FROM attendance_records WHERE child_id = ? AND date = ?', childId, recordDate);
  if (!existing || !existing.check_in_time) throw AppException.bad('لا يمكن تسجيل الانصراف: الطفل لم يتم تسجيل حضوره اليوم بعد');
  if (existing.check_out_time) throw AppException.bad('تم تسجيل انصراف هذا الطفل مسبقاً');
  const err = validateAttendanceCheckout(existing.check_in_time as string, time);
  if (err) throw AppException.bad(err);

  await run(env,
    'UPDATE attendance_records SET check_out_time = ?, pickup_person_name = ?, checked_out_by_user_id = ?, notes = COALESCE(?, notes) WHERE id = ?',
    time, pickupPersonName, ctx.userId, notes, existing.id);
  await audit(env, ctx.userId, 'ATTENDANCE_CHECK_OUT', 'attendance', String(existing.id), ctx.nurseryId,
    { childId, date: recordDate, checkInTime: existing.check_in_time, checkOutTime: time, pickupPersonName });
  await notifyParentsForChild(env, ctx.nurseryId, childId, {
    type: 'attendance', title: 'تم تسجيل انصراف طفلك', body: `تم استلام الطفل اليوم بواسطة ${pickupPersonName}.`,
    targetTab: 'parent_timeline', entityType: 'attendance', entityId: String(existing.id),
  });
  return { success: true, message: `تم تسجيل انصراف الطفل واستلامه بواسطة ${pickupPersonName}` };
}

export async function markAbsent(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'معرّف الطفل', 1, 80);
  const recordDate = isBlank(body?.date) ? todayUtc() : requireIsoDate(body.date, 'التاريخ');
  await ensureWorkingDate(env, ctx.nurseryId, recordDate);
  const child = await getChildForAttendance(env, ctx, childId);
  const status = isBlank(body?.status) ? 'absent' : requireEnum(body.status, ['absent', 'excused', 'late'] as const, 'حالة الغياب يجب أن تكون غائب أو معذور أو متأخر');
  const notes = optionalText(body?.notes, 'الملاحظات', 500);

  const existing = await one<Row>(env, 'SELECT * FROM attendance_records WHERE child_id = ? AND date = ?', childId, recordDate);
  try {
    if (existing) {
      await run(env, 'UPDATE attendance_records SET status = ?, notes = COALESCE(?, notes) WHERE id = ?',
        status, notes, existing.id);
    } else {
      if (isBlank(child.classroom_id)) throw AppException.bad('الطفل غير مسند إلى فصل. يرجى تعيين فصل أولاً');
      await run(env,
        `INSERT INTO attendance_records (id, nursery_id, child_id, classroom_id, date, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId('att'), ctx.nurseryId, child.id, child.classroom_id, recordDate, status, notes, nowIso());
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw AppException.bad('تم تسجيل حالة هذا الطفل بالفعل لهذا اليوم');
    throw e;
  }
  return { success: true, message: 'تم تحديث حالة الغياب بنجاح' };
}
