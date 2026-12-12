import { AppException, Env, Row, all, audit, isBlank, newId, nowIso, one, run } from './env';
import { NurseryContext } from './security';
import { notifyClassroomMembers, notifyNurseryMembers } from './handlers-notifications';
import { requireText } from './validation';

type Body = Record<string, any>;

export async function listAnnouncements(env: Env, ctx: NurseryContext) {
  let filterRooms: string[] | null = null;
  if (ctx.role === 'teacher') {
    const rows = await all<Row>(env,
      'SELECT classroom_id FROM teacher_classroom_assignments WHERE teacher_user_id = ? AND nursery_id = ?',
      ctx.userId, ctx.nurseryId);
    filterRooms = rows.map((r) => String(r.classroom_id));
  } else if (ctx.role === 'parent') {
    const rows = await all<Row>(env,
      `SELECT c.classroom_id AS classroom_id FROM children c
         JOIN parent_child_links l ON l.child_id = c.id
        WHERE l.parent_user_id = ? AND l.nursery_id = ? AND c.classroom_id IS NOT NULL`,
      ctx.userId, ctx.nurseryId);
    filterRooms = rows.map((r) => String(r.classroom_id));
  }

  let sql = 'SELECT * FROM announcements WHERE nursery_id = ?';
  const params: unknown[] = [ctx.nurseryId];
  if (filterRooms !== null) {
    if (!filterRooms.length) sql += ' AND classroom_id IS NULL';
    else { sql += ` AND (classroom_id IS NULL OR classroom_id IN (${filterRooms.map(() => '?').join(',')}))`; params.push(...filterRooms); }
  }
  sql += ' ORDER BY created_at DESC';
  const announcements = await all<Row>(env, sql, ...params);

  const readRows = await all<Row>(env, 'SELECT announcement_id FROM announcement_reads WHERE user_id = ?', ctx.userId);
  const readSet = new Set(readRows.map((r) => String(r.announcement_id)));

  const authorIds = [...new Set(announcements.map((a) => String(a.author_user_id)))];
  const authorMap = new Map<string, string>();
  if (authorIds.length) {
    const authors = await all<Row>(env, `SELECT id, full_name FROM users WHERE id IN (${authorIds.map(() => '?').join(',')})`, ...authorIds);
    for (const a of authors) authorMap.set(String(a.id), String(a.full_name));
  }
  const roomIds = [...new Set(announcements.filter((a) => a.classroom_id).map((a) => String(a.classroom_id)))];
  const roomMap = new Map<string, string>();
  if (roomIds.length) {
    const rooms = await all<Row>(env, `SELECT id, name FROM classrooms WHERE id IN (${roomIds.map(() => '?').join(',')})`, ...roomIds);
    for (const r of rooms) roomMap.set(String(r.id), String(r.name));
  }

  return {
    announcements: announcements.map((a) => ({
      id: a.id,
      title: a.title,
      content: a.content,
      classroom_id: a.classroom_id ?? null,
      created_at: a.created_at,
      classroom_name: a.classroom_id ? (roomMap.get(String(a.classroom_id)) ?? null) : null,
      author_name: authorMap.get(String(a.author_user_id)) ?? null,
      is_read: readSet.has(String(a.id)) ? 1 : 0,
    })),
  };
}

export async function createAnnouncement(env: Env, ctx: NurseryContext, body: Body) {
  const title = requireText(body?.title, 'عنوان الإعلان', 2, 160);
  const content = requireText(body?.content, 'محتوى الإعلان', 3, 2000);
  const classroomId = isBlank(body?.classroomId) ? null : String(body.classroomId).trim();
  if (classroomId) {
    const room = await one(env, 'SELECT id FROM classrooms WHERE id = ? AND nursery_id = ?', classroomId, ctx.nurseryId);
    if (!room) throw AppException.notFound('الفصل غير موجود في هذه الحضانة');
  }
  if (ctx.role === 'teacher') {
    if (!classroomId) throw AppException.forbidden('المعلم يمكنه نشر الإعلانات داخل فصوله المسندة إليه فقط');
    const assigned = await one(env,
      'SELECT id FROM teacher_classroom_assignments WHERE classroom_id = ? AND teacher_user_id = ? AND nursery_id = ?',
      classroomId, ctx.userId, ctx.nurseryId);
    if (!assigned) throw AppException.forbidden('الفصل غير مسند إليك');
  }
  const id = newId('ann');
  await run(env,
    'INSERT INTO announcements (id, nursery_id, classroom_id, title, content, author_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, ctx.nurseryId, classroomId, title, content, ctx.userId, nowIso());
  await audit(env, ctx.userId, 'PUBLISH_ANNOUNCEMENT', 'announcement', id, ctx.nurseryId, { title, classroomId });
  const notification = {
    type: 'announcement', title, body: 'تم نشر إعلان جديد من الحضانة.',
    targetTab: 'admin_announcements', entityType: 'announcement', entityId: id,
  };
  if (!classroomId) await notifyNurseryMembers(env, ctx.nurseryId, ['admin', 'teacher', 'parent', 'driver'], notification, ctx.userId);
  else await notifyClassroomMembers(env, ctx.nurseryId, classroomId, notification, ctx.userId);
  return { success: true, announcementId: id, message: 'تم نشر الإعلان بنجاح' };
}

export async function markAnnouncementRead(env: Env, ctx: NurseryContext, announcementId: string) {
  const announcement = await one(env, 'SELECT id FROM announcements WHERE id = ? AND nursery_id = ?', announcementId, ctx.nurseryId);
  if (!announcement) throw AppException.notFound('الإعلان غير موجود في هذه الحضانة');
  const exists = await one(env, 'SELECT id FROM announcement_reads WHERE announcement_id = ? AND user_id = ?', announcementId, ctx.userId);
  if (!exists) {
    await run(env,
      'INSERT INTO announcement_reads (id, announcement_id, user_id, read_at, created_at) VALUES (?, ?, ?, ?, ?)',
      newId('read'), announcementId, ctx.userId, nowIso(), nowIso());
  }
  return { success: true };
}

async function canManageAnnouncement(env: Env, ctx: NurseryContext, announcementId: string) {
  const row = await one<Row>(env, 'SELECT id, classroom_id, author_user_id FROM announcements WHERE id = ? AND nursery_id = ?', announcementId, ctx.nurseryId);
  if (!row) throw AppException.notFound('الإعلان غير موجود في هذه الحضانة');
  if (ctx.role === 'admin') return row;
  if (String(row.author_user_id) !== ctx.userId) throw AppException.forbidden('لا يمكنك تعديل إعلان نشره مستخدم آخر');
  if (!row.classroom_id) throw AppException.forbidden('المعلم لا يمكنه إدارة إعلان عام');
  const assigned = await one(env, 'SELECT id FROM teacher_classroom_assignments WHERE classroom_id = ? AND teacher_user_id = ? AND nursery_id = ?', row.classroom_id, ctx.userId, ctx.nurseryId);
  if (!assigned) throw AppException.forbidden('الفصل غير مسند إليك');
  return row;
}

export async function updateAnnouncement(env: Env, ctx: NurseryContext, announcementId: string, body: Body) {
  await canManageAnnouncement(env, ctx, announcementId);
  const title = body?.title === undefined ? null : requireText(body.title, 'عنوان الإعلان', 2, 160);
  const content = body?.content === undefined ? null : requireText(body.content, 'محتوى الإعلان', 3, 2000);
  if (title === null && content === null) throw AppException.bad('أدخل عنواناً أو محتوى لتعديل الإعلان');
  await run(env, 'UPDATE announcements SET title = COALESCE(?, title), content = COALESCE(?, content) WHERE id = ? AND nursery_id = ?', title, content, announcementId, ctx.nurseryId);
  await audit(env, ctx.userId, 'UPDATE_ANNOUNCEMENT', 'announcement', announcementId, ctx.nurseryId, { title, contentChanged: content !== null });
  return { success: true, message: 'تم تحديث الإعلان' };
}

export async function deleteAnnouncement(env: Env, ctx: NurseryContext, announcementId: string) {
  await canManageAnnouncement(env, ctx, announcementId);
  await run(env, 'DELETE FROM announcement_reads WHERE announcement_id = ?', announcementId);
  await run(env, 'DELETE FROM announcements WHERE id = ? AND nursery_id = ?', announcementId, ctx.nurseryId);
  await audit(env, ctx.userId, 'DELETE_ANNOUNCEMENT', 'announcement', announcementId, ctx.nurseryId);
  return { success: true, message: 'تم حذف الإعلان' };
}
