import { AppException, Env, Row, all, audit, isBlank, newId, nowIso, one, run } from './env';
import { NurseryContext } from './security';
import { requireIntRange, requireText } from './validation';

type Body = Record<string, any>;

export async function listClassrooms(env: Env, ctx: NurseryContext) {
  let sql = 'SELECT id, name, capacity, min_age_months, max_age_months, is_active, created_at FROM classrooms WHERE nursery_id = ? AND is_active = 1';
  const params: unknown[] = [ctx.nurseryId];
  if (ctx.role === 'teacher') {
    sql += ` AND id IN (SELECT classroom_id FROM teacher_classroom_assignments WHERE teacher_user_id = ? AND nursery_id = ?)`;
    params.push(ctx.userId, ctx.nurseryId);
  }
  sql += ' ORDER BY name';
  const rooms = await all<Row>(env, sql, ...params);
  const counts = await all<Row>(
    env,
    `SELECT classroom_id, COUNT(*) AS c FROM children
      WHERE nursery_id = ? AND status = 'active' AND classroom_id IS NOT NULL GROUP BY classroom_id`,
    ctx.nurseryId,
  );
  const countMap = new Map(counts.map((r) => [String(r.classroom_id), Number(r.c)]));
  const assigns = await all<Row>(
    env,
    `SELECT a.classroom_id AS classroom_id, u.full_name AS full_name
       FROM teacher_classroom_assignments a JOIN users u ON u.id = a.teacher_user_id
      WHERE a.nursery_id = ?`,
    ctx.nurseryId,
  );
  const byRoom = new Map<string, string[]>();
  for (const a of assigns) {
    const k = String(a.classroom_id);
    byRoom.set(k, [...(byRoom.get(k) ?? []), String(a.full_name)]);
  }
  return {
    classrooms: rooms.map((r) => ({
      id: r.id,
      name: r.name,
      capacity: r.capacity,
      min_age_months: r.min_age_months ?? null,
      max_age_months: r.max_age_months ?? null,
      is_active: Number(r.is_active ?? 1),
      created_at: r.created_at,
      enrolled_children_count: countMap.get(String(r.id)) ?? 0,
      assigned_teachers: (byRoom.get(String(r.id)) ?? []).join('، '),
    })),
  };
}

export async function createClassroom(env: Env, ctx: NurseryContext, body: Body, idempotencyKey?: string | null) {
  if (idempotencyKey) {
    const existing = await one<Row>(env, 'SELECT id FROM classrooms WHERE nursery_id = ? AND idempotency_key = ?', ctx.nurseryId, idempotencyKey);
    if (existing) return { success: true, classroomId: existing.id, message: 'تم إنشاء الفصل بالفعل' };
  }
  const name = requireText(body?.name, 'اسم الفصل', 2, 80);
  const capacity = requireIntRange(body?.capacity, 'السعة الاستيعابية', 1, 200);
  const minAge = isBlank(body?.minAgeMonths) ? 12 : requireIntRange(body.minAgeMonths, 'الحد الأدنى للعمر (بالأشهر)', 0, 120);
  const maxAge = isBlank(body?.maxAgeMonths) ? 48 : requireIntRange(body.maxAgeMonths, 'الحد الأقصى للعمر (بالأشهر)', 1, 144);
  if (maxAge <= minAge) throw AppException.bad('الحد الأقصى للعمر يجب أن يكون أكبر من الحد الأدنى');
  const id = newId('room');
  await run(env,
    'INSERT INTO classrooms (id, nursery_id, name, capacity, min_age_months, max_age_months, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, ctx.nurseryId, name, capacity, minAge, maxAge, idempotencyKey ?? null, nowIso(),
  );
  await audit(env, ctx.userId, 'CREATE_CLASSROOM', 'classroom', id, ctx.nurseryId, { name, capacity });
  return { success: true, classroomId: id, message: 'تم إنشاء الفصل بنجاح' };
}

export async function updateClassroom(env: Env, ctx: NurseryContext, classroomId: string, body: Body) {
  const current = await one<Row>(env, 'SELECT id FROM classrooms WHERE id = ? AND nursery_id = ? AND is_active = 1', classroomId, ctx.nurseryId);
  if (!current) throw AppException.notFound('الفصل غير موجود');
  const sets: string[] = [];
  const params: unknown[] = [];
  if (body?.name !== undefined) { sets.push('name = ?'); params.push(requireText(body.name, 'اسم الفصل', 2, 80)); }
  if (body?.capacity !== undefined) { sets.push('capacity = ?'); params.push(requireIntRange(body.capacity, 'السعة الاستيعابية', 1, 200)); }
  if (body?.minAgeMonths !== undefined) { sets.push('min_age_months = ?'); params.push(requireIntRange(body.minAgeMonths, 'الحد الأدنى للعمر (بالأشهر)', 0, 120)); }
  if (body?.maxAgeMonths !== undefined) { sets.push('max_age_months = ?'); params.push(requireIntRange(body.maxAgeMonths, 'الحد الأقصى للعمر (بالأشهر)', 1, 144)); }
  if (sets.length) await run(env, `UPDATE classrooms SET ${sets.join(', ')} WHERE id = ? AND nursery_id = ?`, ...params, classroomId, ctx.nurseryId);
  await audit(env, ctx.userId, 'UPDATE_CLASSROOM', 'classroom', classroomId, ctx.nurseryId, body);
  return { success: true, message: 'تم تحديث الفصل بنجاح' };
}

export async function deleteClassroom(env: Env, ctx: NurseryContext, classroomId: string) {
  const room = await one<Row>(env, 'SELECT id FROM classrooms WHERE id = ? AND nursery_id = ? AND is_active = 1', classroomId, ctx.nurseryId);
  if (!room) throw AppException.notFound('الفصل غير موجود');
  const dependent = await one<{ c: number }>(env, `SELECT COUNT(*) AS c FROM children WHERE nursery_id = ? AND classroom_id = ? AND status = 'active'`, ctx.nurseryId, classroomId);
  if (Number(dependent?.c ?? 0) > 0) throw AppException.conflict('لا يمكن حذف فصل به أطفال نشطون. انقل الأطفال أولاً');
  await run(env, 'UPDATE classrooms SET is_active = 0 WHERE id = ? AND nursery_id = ?', classroomId, ctx.nurseryId);
  await audit(env, ctx.userId, 'ARCHIVE_CLASSROOM', 'classroom', classroomId, ctx.nurseryId);
  return { success: true, message: 'تم حذف الفصل' };
}

export async function assignTeacher(env: Env, ctx: NurseryContext, classroomId: string, body: Body) {
  if (isBlank(body?.teacherUserId)) throw AppException.bad('معرّف المعلم مطلوب');
  const roomExists = await one(env, 'SELECT id FROM classrooms WHERE id = ? AND nursery_id = ?', classroomId, ctx.nurseryId);
  if (!roomExists) throw AppException.bad('الفصل غير موجود في هذه الحضانة');
  const isTeacher = await one(env,
    `SELECT id FROM nursery_memberships WHERE user_id = ? AND nursery_id = ? AND role = 'teacher' AND is_active = 1`,
    body.teacherUserId, ctx.nurseryId);
  if (!isTeacher) throw AppException.bad('المستخدم ليس معلماً معتمداً في هذه الحضانة');
  const exists = await one(env,
    'SELECT id FROM teacher_classroom_assignments WHERE teacher_user_id = ? AND classroom_id = ?',
    body.teacherUserId, classroomId);
  if (exists) throw AppException.bad('المعلم مضاف بالفعل إلى هذا الفصل');
  const id = newId('assign');
  await run(env,
    'INSERT INTO teacher_classroom_assignments (id, nursery_id, teacher_user_id, classroom_id, assigned_at) VALUES (?, ?, ?, ?, ?)',
    id, ctx.nurseryId, body.teacherUserId, classroomId, nowIso(),
  );
  await audit(env, ctx.userId, 'ASSIGN_TEACHER', 'classroom_assignment', id, ctx.nurseryId, { teacherUserId: body.teacherUserId, classroomId });
  return { success: true, message: 'تم تعيين المعلم للفصل بنجاح' };
}

export async function removeTeacher(env: Env, ctx: NurseryContext, classroomId: string, teacherUserId: string) {
  await run(env,
    'DELETE FROM teacher_classroom_assignments WHERE nursery_id = ? AND classroom_id = ? AND teacher_user_id = ?',
    ctx.nurseryId, classroomId, teacherUserId,
  );
  await audit(env, ctx.userId, 'UNASSIGN_TEACHER', 'classroom_assignment', `${classroomId}-${teacherUserId}`, ctx.nurseryId, { teacherUserId, classroomId });
  return { success: true, message: 'تم إلغاء تعيين المعلم من الفصل' };
}
