import { Router } from 'express';
import { db } from '../../db/database';
import { AuthenticatedRequest, AuthenticatedUser, requireAuth } from '../../middleware/auth';

export const notificationRouter = Router();
notificationRouter.use(requireAuth);

export interface ExpressNotificationVisibility {
  nurseryId: string | null;
  includeGlobal: boolean;
}

/**
 * Notification scope comes from the membership resolved by requireAuth.
 * Request params, query strings, and headers are intentionally ignored.
 */
export function notificationVisibilityForUser(user: AuthenticatedUser): ExpressNotificationVisibility {
  return {
    nurseryId: user.activeMembership?.nurseryId ?? null,
    includeGlobal: user.isPlatformOwner,
  };
}

function notificationVisibilityClause(scope: ExpressNotificationVisibility): { sql: string; params: Array<string | number | null> } {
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

notificationRouter.get('/', (req: AuthenticatedRequest, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const visibility = notificationVisibilityClause(notificationVisibilityForUser(req.user!));
  const rows = db.prepare(`SELECT id, type, title, body, target_tab as targetTab, entity_type as entityType, entity_id as entityId, read_at as readAt, created_at as createdAt FROM notifications WHERE user_id = ? AND ${visibility.sql} ORDER BY created_at DESC LIMIT ?`).all(req.user!.id, ...visibility.params, limit) as Array<Record<string, unknown>>;
  const unread = db.prepare(`SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND ${visibility.sql} AND read_at IS NULL`).get(req.user!.id, ...visibility.params) as { count: number };
  res.json({ notifications: rows.map(row => ({ ...row, isRead: row.readAt !== null && row.readAt !== undefined })), unreadCount: Number(unread?.count || 0) });
});

notificationRouter.post('/read-all', (req: AuthenticatedRequest, res) => {
  const visibility = notificationVisibilityClause(notificationVisibilityForUser(req.user!));
  db.prepare(`UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ? AND ${visibility.sql} AND read_at IS NULL`).run(new Date().toISOString(), req.user!.id, ...visibility.params);
  res.json({ success: true });
});

notificationRouter.patch('/:id/read', (req: AuthenticatedRequest, res) => {
  const visibility = notificationVisibilityClause(notificationVisibilityForUser(req.user!));
  const result = db.prepare(`UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ? AND ${visibility.sql}`).run(new Date().toISOString(), req.params.id, req.user!.id, ...visibility.params);
  if (!result.changes) return res.status(404).json({ error: 'الإشعار غير موجود' });
  res.json({ success: true });
});
