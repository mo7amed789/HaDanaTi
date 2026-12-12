import { AppException, Env, Row, all, audit, batch, isBlank, isUniqueViolation, newId, nowIso, one, run, stmt, todayUtc } from './env';
import { NurseryContext } from './security';
import { notifyParentsForChild } from './handlers-notifications';
import { optionalText, requireEnum, requireIntRange, requireIsoDate, requireText } from './validation';

type Body = Record<string, any>;

async function teacherRooms(env: Env, ctx: NurseryContext): Promise<string[]> {
  const rows = await all<Row>(env,
    'SELECT classroom_id FROM teacher_classroom_assignments WHERE teacher_user_id = ? AND nursery_id = ?',
    ctx.userId, ctx.nurseryId);
  return rows.map((r) => String(r.classroom_id));
}

export async function listReports(env: Env, ctx: NurseryContext, date: string | null, classroomId: string | null) {
  const reportDate = date && date.trim() !== '' ? date : todayUtc();
  let sql = `SELECT r.id AS id, r.child_id AS child_id, r.classroom_id AS classroom_id, r.date AS date,
                    r.mood AS mood, r.meals_summary AS meals_summary, r.nap_minutes AS nap_minutes,
                    r.activities_summary AS activities_summary, r.individual_notes AS individual_notes,
                    r.published_at AS published_at, c.first_name AS first_name, c.last_name AS last_name,
                    cl.name AS classroom_name, u.full_name AS teacher_name
               FROM daily_reports r
               JOIN children c ON c.id = r.child_id
               JOIN classrooms cl ON cl.id = r.classroom_id
               JOIN users u ON u.id = r.teacher_user_id
              WHERE r.nursery_id = ? AND r.date = ? AND r.is_archived = 0`;
  const params: unknown[] = [ctx.nurseryId, reportDate];
  if (ctx.role === 'teacher') {
    const rooms = await teacherRooms(env, ctx);
    if (!rooms.length) sql += ' AND 1 = 0';
    else { sql += ` AND r.classroom_id IN (${rooms.map(() => '?').join(',')})`; params.push(...rooms); }
  }
  if (classroomId) { sql += ' AND r.classroom_id = ?'; params.push(classroomId); }
  sql += ' ORDER BY c.first_name';
  const rows = await all<Row>(env, sql, ...params);
  return { reports: rows, date: reportDate };
}

export async function upsertReport(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'معرّف الطفل', 1, 80);
  const mood = requireEnum(body?.mood, ['happy', 'calm', 'fussy', 'tired'] as const, 'الحالة المزاجية غير صالحة');
  const mealsSummary = requireText(body?.mealsSummary, 'ملخص الوجبات', 2, 500);
  const activitiesSummary = requireText(body?.activitiesSummary, 'ملخص الأنشطة', 2, 1000);
  const individualNotes = optionalText(body?.individualNotes, 'الملاحظات الفردية', 1000);
  const reportDate = isBlank(body?.date) ? todayUtc() : requireIsoDate(body.date, 'تاريخ التقرير');
  const child = await one<Row>(env, 'SELECT * FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!child) throw AppException.notFound('الطفل غير موجود في هذه الحضانة');
  if (ctx.role === 'teacher') {
    const assigned = child.classroom_id
      ? await one(env, 'SELECT id FROM teacher_classroom_assignments WHERE classroom_id = ? AND teacher_user_id = ? AND nursery_id = ?',
          child.classroom_id, ctx.userId, ctx.nurseryId)
      : null;
    if (!assigned) throw AppException.forbidden('ليس لديك صلاحية لإضافة تقرير لهذا الفصل');
  }

  const now = nowIso();
  const nap = isBlank(body?.napMinutes) ? 0 : requireIntRange(body.napMinutes, 'مدة القيلولة بالدقائق', 0, 360);
  const existing = await one<Row>(env, 'SELECT * FROM daily_reports WHERE child_id = ? AND date = ?', childId, reportDate);

  let reportId: string;
  if (existing) {
    reportId = String(existing.id);
    await run(env,
      `UPDATE daily_reports SET mood = ?, meals_summary = ?, nap_minutes = ?, activities_summary = ?,
         individual_notes = ?, teacher_user_id = ?, published_at = ? WHERE id = ?`,
      mood, mealsSummary, nap, activitiesSummary, individualNotes, ctx.userId, now, reportId);
  } else {
    if (isBlank(child.classroom_id)) throw AppException.bad('الطفل غير مسند إلى فصل. يرجى تعيين فصل أولاً');
    reportId = newId('rep');
    try {
      await run(env,
        `INSERT INTO daily_reports (id, nursery_id, child_id, classroom_id, date, mood, meals_summary, nap_minutes,
           activities_summary, individual_notes, teacher_user_id, published_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        reportId, ctx.nurseryId, child.id, child.classroom_id, reportDate, mood, mealsSummary, nap,
        activitiesSummary, individualNotes, ctx.userId, now, now);
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const winner = await one<Row>(env, 'SELECT id FROM daily_reports WHERE child_id = ? AND date = ?', childId, reportDate);
      if (!winner) throw e;
      reportId = String(winner.id);
      await run(env,
        `UPDATE daily_reports SET mood = ?, meals_summary = ?, nap_minutes = ?, activities_summary = ?,
           individual_notes = ?, teacher_user_id = ?, published_at = ? WHERE id = ?`,
        mood, mealsSummary, nap, activitiesSummary, individualNotes, ctx.userId, now, reportId);
    }
  }
  await audit(env, ctx.userId, 'PUBLISH_DAILY_REPORT', 'daily_report', reportId, ctx.nurseryId, { childId, date: reportDate });
  await notifyParentsForChild(env, ctx.nurseryId, childId, {
    type: 'daily_report', title: 'تقرير يومي جديد لطفلك', body: 'تم نشر تقرير اليوم ويمكنك الاطلاع عليه الآن.',
    targetTab: 'parent_timeline', entityType: 'daily_report', entityId: reportId,
  });
  return { success: true, message: 'تم حفظ ونشر التقرير اليومي بنجاح' };
}

export async function archiveReport(env: Env, ctx: NurseryContext, reportId: string) {
  const report = await one<Row>(env, 'SELECT id, teacher_user_id FROM daily_reports WHERE id = ? AND nursery_id = ?', reportId, ctx.nurseryId);
  if (!report) throw AppException.notFound('التقرير غير موجود');
  if (ctx.role === 'teacher' && String(report.teacher_user_id) !== ctx.userId) throw AppException.forbidden('لا يمكنك أرشفة تقرير نشره معلم آخر');
  await run(env, 'UPDATE daily_reports SET is_archived = 1 WHERE id = ? AND nursery_id = ?', reportId, ctx.nurseryId);
  await audit(env, ctx.userId, 'ARCHIVE_DAILY_REPORT', 'daily_report', reportId, ctx.nurseryId);
  return { success: true, message: 'تمت أرشفة التقرير' };
}

export async function batchSharedActivity(env: Env, ctx: NurseryContext, body: Body) {
  const childIds: string[] = Array.isArray(body?.childIds) ? [...new Set(body.childIds.map(String).filter(Boolean))] : [];
  if (isBlank(body?.classroomId) || !childIds.length)
    throw AppException.bad('الفصل وقائمة الأطفال مطلوبان');
  if (childIds.length > 200) throw AppException.bad('الحد الأقصى للدفعة الواحدة ٢٠٠ طفل');
  const classroomId = requireText(body.classroomId, 'الفصل', 1, 80);
  const sharedActivity = requireText(body?.sharedActivity, 'النشاط الجماعي', 2, 1000);

  const classroom = await one(env, 'SELECT id FROM classrooms WHERE id = ? AND nursery_id = ?', classroomId, ctx.nurseryId);
  if (!classroom) throw AppException.notFound('الفصل غير موجود في هذه الحضانة');

  if (ctx.role === 'teacher') {
    const rooms = await teacherRooms(env, ctx);
    if (!rooms.includes(classroomId)) throw AppException.forbidden('ليس لديك صلاحية لهذا الفصل');
    const ph = childIds.map(() => '?').join(',');
    const bad = await one<{ c: number }>(env,
      `SELECT COUNT(*) AS c FROM children WHERE nursery_id = ? AND id IN (${ph})
        AND (classroom_id IS NULL OR classroom_id NOT IN (${rooms.map(() => '?').join(',')}))`,
      ctx.nurseryId, ...childIds, ...rooms);
    if (Number(bad?.c ?? 0) > 0) throw AppException.forbidden('ليس لديك صلاحية لكتابة تقرير لطفل خارج فصولك');
  } else {
    const unique = [...new Set(childIds)];
    const ph = unique.map(() => '?').join(',');
    const found = await one<{ c: number }>(env,
      `SELECT COUNT(*) AS c FROM children WHERE nursery_id = ? AND id IN (${ph})`, ctx.nurseryId, ...unique);
    if (Number(found?.c ?? 0) !== unique.length) throw AppException.bad('بعض الأطفال المختارين غير موجودين في هذه الحضانة');
  }

  const reportDate = isBlank(body?.date) ? todayUtc() : requireIsoDate(body.date, 'تاريخ التقرير');
  const now = nowIso();
  const mood = isBlank(body?.defaultMood) ? 'happy' : requireEnum(body.defaultMood, ['happy', 'calm', 'fussy', 'tired'] as const, 'الحالة المزاجية غير صالحة');
  const meals = isBlank(body?.mealsSummary) ? 'تم تقديم وجبات اليوم بانتظام' : requireText(body.mealsSummary, 'ملخص الوجبات', 2, 500);
  const napRaw = isBlank(body?.napMinutes) ? 60 : requireIntRange(body.napMinutes, 'مدة القيلولة بالدقائق', 0, 360);
  const nap = napRaw === 0 ? 60 : napRaw;

  const ph = childIds.map(() => '?').join(',');
  const existingRows = await all<Row>(env,
    `SELECT * FROM daily_reports WHERE nursery_id = ? AND date = ? AND child_id IN (${ph})`,
    ctx.nurseryId, reportDate, ...childIds);
  const existingByChild = new Map(existingRows.map((r) => [String(r.child_id), r]));

  const stmts: D1PreparedStatement[] = [];
  for (const cid of childIds) {
    const ex = existingByChild.get(cid);
    if (ex) {
      stmts.push(stmt(env, 'UPDATE daily_reports SET activities_summary = ?, teacher_user_id = ?, published_at = ? WHERE id = ?',
        sharedActivity, ctx.userId, now, ex.id));
    } else {
      stmts.push(stmt(env,
        `INSERT INTO daily_reports (id, nursery_id, child_id, classroom_id, date, mood, meals_summary, nap_minutes,
           activities_summary, individual_notes, teacher_user_id, published_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        newId('rep'), ctx.nurseryId, cid, classroomId, reportDate, mood, meals, nap,
        sharedActivity, ctx.userId, now, now));
    }
  }
  try {
    await batch(env, stmts);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Race: another teacher saved some rows first. Update the winners instead of failing.
    const raced = await all<Row>(env,
      `SELECT id FROM daily_reports WHERE nursery_id = ? AND date = ? AND child_id IN (${ph})`,
      ctx.nurseryId, reportDate, ...childIds);
    if (raced.length) {
      await batch(env, raced.map((r) => stmt(env,
        'UPDATE daily_reports SET activities_summary = ?, teacher_user_id = ?, published_at = ? WHERE id = ?',
        sharedActivity, ctx.userId, now, r.id)));
    }
  }
  await audit(env, ctx.userId, 'BATCH_SHARED_ACTIVITY', 'daily_report', classroomId, ctx.nurseryId, { count: childIds.length, date: reportDate });
  return { success: true, count: childIds.length, message: `تم تسجيل النشاط الجماعي لـ ${childIds.length} طفل بنجاح` };
}

export async function parentTimeline(env: Env, ctx: NurseryContext, childId: string) {
  if (ctx.role === 'parent') {
    const linked = await one(env, 'SELECT id FROM parent_child_links WHERE child_id = ? AND parent_user_id = ? AND nursery_id = ?',
      childId, ctx.userId, ctx.nurseryId);
    if (!linked) throw AppException.forbidden('غير مصرح: هذا الطفل غير مرتبط بحسابك');
  }
  const child = await one<Row>(env, 'SELECT * FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!child) throw AppException.notFound('الطفل غير موجود');
  const room = child.classroom_id
    ? await one<Row>(env, 'SELECT name FROM classrooms WHERE id = ?', child.classroom_id)
    : null;

  const attendance = await all<Row>(env, 'SELECT * FROM attendance_records WHERE child_id = ?', childId);
  const reports = await all<Row>(env, 'SELECT * FROM daily_reports WHERE child_id = ?', childId);
  const teacherIds = [...new Set(reports.map((r) => String(r.teacher_user_id)))];
  const teacherMap = new Map<string, string>();
  if (teacherIds.length) {
    const ph = teacherIds.map(() => '?').join(',');
    const teachers = await all<Row>(env, `SELECT id, full_name FROM users WHERE id IN (${ph})`, ...teacherIds);
    for (const t of teachers) teacherMap.set(String(t.id), String(t.full_name));
  }

  const dates = [...new Set([...attendance.map((a) => String(a.date)), ...reports.map((r) => String(r.date))])]
    .sort().reverse().slice(0, 30);
  const timeline = dates.map((date) => {
    const a = attendance.find((x) => x.date === date);
    const r = reports.find((x) => x.date === date);
    return {
      date,
      attendance_status: a?.status ?? null,
      check_in_time: a?.check_in_time ?? null,
      check_out_time: a?.check_out_time ?? null,
      pickup_person_name: a?.pickup_person_name ?? null,
      attendance_notes: a?.notes ?? null,
      mood: r?.mood ?? null,
      meals_summary: r?.meals_summary ?? null,
      nap_minutes: r?.nap_minutes ?? null,
      activities_summary: r?.activities_summary ?? null,
      individual_notes: r?.individual_notes ?? null,
      published_at: r?.published_at ?? null,
      teacher_name: r ? (teacherMap.get(String(r.teacher_user_id)) ?? null) : null,
    };
  });

  return {
    child: {
      id: child.id,
      first_name: child.first_name,
      last_name: child.last_name,
      date_of_birth: child.date_of_birth,
      classroom_name: room?.name ?? null,
    },
    timeline,
  };
}
