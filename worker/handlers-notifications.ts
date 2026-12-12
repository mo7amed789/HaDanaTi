import { AppException, Env, Row, all, newId, nowIso, one, run } from './env';
import { AuthUser, NurseryContext } from './security';

export interface NotificationInput {
  userId: string;
  nurseryId?: string | null;
  type: string;
  title: string;
  body: string;
  targetTab?: string | null;
  entityType?: string | null;
  entityId?: string | null;
}

export async function createNotification(env: Env, input: NotificationInput): Promise<void> {
  await run(env,
    `INSERT INTO notifications (id, user_id, nursery_id, type, title, body, target_tab, entity_type, entity_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('notification'), input.userId, input.nurseryId ?? null, input.type,
    input.title.slice(0, 160), input.body.slice(0, 500), input.targetTab ?? null,
    input.entityType ?? null, input.entityId ?? null, nowIso());
}

export async function notifyUsers(env: Env, userIds: string[], input: Omit<NotificationInput, 'userId'>): Promise<void> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return;
  await env.DB.batch(unique.map((userId) => env.DB.prepare(
    `INSERT INTO notifications (id, user_id, nursery_id, type, title, body, target_tab, entity_type, entity_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    newId('notification'), userId, input.nurseryId ?? null, input.type,
    input.title.slice(0, 160), input.body.slice(0, 500), input.targetTab ?? null,
    input.entityType ?? null, input.entityId ?? null, nowIso(),
  )));
}

export async function notifyPlatformOwners(env: Env, input: Omit<NotificationInput, 'userId' | 'nurseryId'>): Promise<void> {
  const rows = await all<Row>(env, 'SELECT id FROM users WHERE is_platform_owner = 1');
  await notifyUsers(env, rows.map(row => String(row.id)), { ...input, nurseryId: null });
}

export async function notifyNurseryMembers(
  env: Env,
  nurseryId: string,
  roles: string[],
  input: Omit<NotificationInput, 'userId' | 'nurseryId'>,
  excludeUserId?: string,
): Promise<void> {
  const placeholders = roles.map(() => '?').join(',');
  const rows = await all<Row>(env,
    `SELECT user_id FROM nursery_memberships WHERE nursery_id = ? AND is_active = 1 AND role IN (${placeholders})`,
    nurseryId, ...roles);
  await notifyUsers(env, rows.map((row) => String(row.user_id)).filter((id) => id !== excludeUserId), { ...input, nurseryId });
}

export async function notifyParentsForChild(
  env: Env,
  nurseryId: string,
  childId: string,
  input: Omit<NotificationInput, 'userId' | 'nurseryId'>,
): Promise<void> {
  const rows = await all<Row>(env,
    'SELECT parent_user_id AS user_id FROM parent_child_links WHERE nursery_id = ? AND child_id = ?',
    nurseryId, childId);
  await notifyUsers(env, rows.map((row) => String(row.user_id)), { ...input, nurseryId });
}

export async function notifyClassroomMembers(
  env: Env,
  nurseryId: string,
  classroomId: string,
  input: Omit<NotificationInput, 'userId' | 'nurseryId'>,
  excludeUserId?: string,
): Promise<void> {
  const rows = await all<Row>(env, `
    SELECT user_id FROM nursery_memberships
     WHERE nursery_id = ? AND is_active = 1 AND role = 'admin'
    UNION
    SELECT teacher_user_id AS user_id FROM teacher_classroom_assignments
     WHERE nursery_id = ? AND classroom_id = ?
    UNION
    SELECT parent_user_id AS user_id FROM parent_child_links
     WHERE nursery_id = ? AND child_id IN (SELECT id FROM children WHERE nursery_id = ? AND classroom_id = ?)
  `, nurseryId, nurseryId, classroomId, nurseryId, nurseryId, classroomId);
  await notifyUsers(env, rows.map((row) => String(row.user_id)).filter((id) => id !== excludeUserId), { ...input, nurseryId });
}

export async function notifyParentsForTrip(
  env: Env,
  nurseryId: string,
  tripId: string,
  input: Omit<NotificationInput, 'userId' | 'nurseryId'>,
): Promise<void> {
  const rows = await all<Row>(env, `
    SELECT DISTINCT l.parent_user_id AS user_id
      FROM parent_child_links l
      JOIN trip_children tc ON tc.child_id = l.child_id AND tc.nursery_id = l.nursery_id
     WHERE l.nursery_id = ? AND tc.trip_id = ?
  `, nurseryId, tripId);
  await notifyUsers(env, rows.map((row) => String(row.user_id)), { ...input, nurseryId });
}

export function normalizeNotificationLimit(limitRaw: string | null): number {
  return Math.min(50, Math.max(1, Number(limitRaw) || 20));
}

export interface NotificationVisibility {
  nurseryId: string | null;
  includeGlobal: boolean;
}

/**
 * The active nursery is resolved from the authenticated membership, never
 * from a notification request or a frontend-provided nursery id.
 * Null-scoped notifications are platform notifications and are only visible
 * to platform owners.
 */
export function notificationVisibility(user: AuthUser): NotificationVisibility {
  return {
    nurseryId: user.activeNurseryId ?? null,
    includeGlobal: user.isPlatformOwner,
  };
}

function notificationVisibilityClause(scope: NotificationVisibility): { sql: string; params: unknown[] } {
  if (scope.nurseryId) {
    return {
      sql: '(nursery_id = ? OR (nursery_id IS NULL AND ? = 1))',
      params: [scope.nurseryId, scope.includeGlobal ? 1 : 0],
    };
  }
  return {
    sql: '(nursery_id IS NULL AND ? = 1)',
    params: [scope.includeGlobal ? 1 : 0],
  };
}

export async function listNotifications(env: Env, user: AuthUser, limitRaw: string | null) {
  const limit = normalizeNotificationLimit(limitRaw);
  const scope = notificationVisibility(user);
  const visibility = notificationVisibilityClause(scope);
  const rows = await all<Row>(env,
    `SELECT id, type, title, body, target_tab, entity_type, entity_id, read_at, created_at
       FROM notifications WHERE user_id = ? AND ${visibility.sql} ORDER BY created_at DESC LIMIT ?`,
    user.id, ...visibility.params, limit);
  const unread = await one<{ c: number }>(env,
    `SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND ${visibility.sql} AND read_at IS NULL`,
    user.id, ...visibility.params);
  return {
    notifications: rows.map((row) => ({
      id: String(row.id), type: String(row.type), title: String(row.title), body: String(row.body),
      targetTab: row.target_tab ?? null, entityType: row.entity_type ?? null, entityId: row.entity_id ?? null,
      isRead: row.read_at !== null && row.read_at !== undefined, createdAt: String(row.created_at),
    })),
    unreadCount: Number(unread?.c ?? 0),
  };
}

export async function markNotificationRead(env: Env, user: AuthUser, notificationId: string) {
  const visibility = notificationVisibilityClause(notificationVisibility(user));
  const result = await env.DB.prepare(
    `UPDATE notifications SET read_at = COALESCE(read_at, ?)
       WHERE id = ? AND user_id = ? AND ${visibility.sql}`,
  ).bind(nowIso(), notificationId, user.id, ...visibility.params).run();
  if (!result.meta.changes) throw AppException.notFound('الإشعار غير موجود');
  return { success: true };
}

export async function markAllNotificationsRead(env: Env, user: AuthUser) {
  const visibility = notificationVisibilityClause(notificationVisibility(user));
  await run(env,
    `UPDATE notifications SET read_at = COALESCE(read_at, ?)
       WHERE user_id = ? AND ${visibility.sql} AND read_at IS NULL`,
    nowIso(), user.id, ...visibility.params);
  return { success: true };
}

export function notificationContext(user: AuthUser, nurseryId: string): NurseryContext {
  if (!user.activeNurseryId || user.activeNurseryId !== nurseryId) {
    throw AppException.forbidden('الإشعارات غير متاحة خارج الحضانة النشطة');
  }
  return { nurseryId, role: user.activeRole ?? '', membershipId: '', userId: user.id };
}
