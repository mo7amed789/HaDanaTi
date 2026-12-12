import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  normalizeNotificationLimit,
} from '../worker/handlers-notifications';
import type { AuthUser } from '../worker/security';
import type { Env } from '../worker/env';
import { notificationVisibilityForUser } from '../server/modules/notifications/notificationRoutes';

test('notification list limits are bounded and predictable', () => {
  assert.equal(normalizeNotificationLimit(null), 20);
  assert.equal(normalizeNotificationLimit('0'), 20);
  assert.equal(normalizeNotificationLimit('1'), 1);
  assert.equal(normalizeNotificationLimit('999'), 50);
  assert.equal(normalizeNotificationLimit('-4'), 1);
});

type NotificationRow = {
  id: string;
  user_id: string;
  nursery_id: string | null;
  title: string;
  body: string;
  type: string;
  target_tab: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
};

function fakeEnv(rows: NotificationRow[]): Env {
  const visible = (userId: string, nurseryId: string | null, includeGlobal: number) =>
    rows.filter((row) => row.user_id === userId && (row.nursery_id === nurseryId || (row.nursery_id === null && includeGlobal === 1)));

  return {
    JWT_SECRET: 'test-secret',
    DB: {
      prepare(sql: string) {
        return {
          bind(...params: unknown[]) {
            return {
              async all() {
                const hasNursery = typeof params[1] === 'string' || params[1] === null;
                const matching = visible(String(params[0]), hasNursery ? (params[1] === null ? null : String(params[1])) : null, Number(params[hasNursery ? 2 : 1]));
                return { results: matching.slice(0, Number(params[hasNursery ? 3 : 2])) };
              },
              async first() {
                if (sql.includes('COUNT(*)')) {
                  const hasNursery = typeof params[1] === 'string' || params[1] === null;
                  const matching = visible(String(params[0]), hasNursery ? (params[1] === null ? null : String(params[1])) : null, Number(params[hasNursery ? 2 : 1]));
                  return { c: matching.filter((row) => row.read_at === null).length };
                }
                return null;
              },
              async run() {
                const isSingle = sql.includes('id = ?');
                const userIndex = isSingle ? 2 : 1;
                const hasNursery = params.length === (isSingle ? 5 : 4);
                const userId = String(params[userIndex]);
                const nurseryParam = hasNursery ? params[userIndex + 1] : null;
                const nurseryId = nurseryParam === null ? null : String(nurseryParam);
                const includeGlobal = Number(params[params.length - 1]);
                const notificationId = String(params[1]);
                let changed = 0;
                if (sql.includes('id = ?')) {
                  const row = rows.find((item) => item.id === notificationId && visible(userId, nurseryId, includeGlobal).some((v) => v.id === item.id));
                  if (row && row.read_at === null) { row.read_at = 'read'; changed = 1; }
                } else {
                  for (const row of rows) {
                    if (row.user_id === userId && row.read_at === null && visible(userId, nurseryId, includeGlobal).some((v) => v.id === row.id)) {
                      row.read_at = 'read'; changed++;
                    }
                  }
                }
                return { success: true, meta: { changes: changed } };
              },
            };
          },
        } as unknown as D1PreparedStatement;
      },
      batch: async () => [],
    } as unknown as D1Database,
  };
}

const user = (activeNurseryId: string): AuthUser => ({
  id: 'shared-user', email: 'shared@example.test', fullName: 'Shared User', phone: null,
  isPlatformOwner: false, activeNurseryId, activeRole: 'admin',
});

const rows = (): NotificationRow[] => [
  { id: 'n1', user_id: 'shared-user', nursery_id: 'nursery-a', title: 'A', body: 'A', type: 'notice', target_tab: null, entity_type: null, entity_id: null, read_at: null, created_at: '2026-01-03' },
  { id: 'n2', user_id: 'shared-user', nursery_id: 'nursery-b', title: 'B', body: 'B', type: 'notice', target_tab: null, entity_type: null, entity_id: null, read_at: null, created_at: '2026-01-02' },
  { id: 'global', user_id: 'shared-user', nursery_id: null, title: 'Global', body: 'Global', type: 'notice', target_tab: null, entity_type: null, entity_id: null, read_at: null, created_at: '2026-01-01' },
];

test('tenant isolation: active nursery controls list and unread count', async () => {
  const data = rows();
  const result = await listNotifications(fakeEnv(data), user('nursery-a'), '50');
  assert.deepEqual(result.notifications.map((item) => item.id), ['n1']);
  assert.equal(result.unreadCount, 1);

  const switched = await listNotifications(fakeEnv(data), user('nursery-b'), '50');
  assert.deepEqual(switched.notifications.map((item) => item.id), ['n2']);
  assert.equal(switched.unreadCount, 1);
});

test('tenant isolation: read operations cannot affect another nursery', async () => {
  const data = rows();
  await assert.rejects(
    () => markNotificationRead(fakeEnv(data), user('nursery-a'), 'n2'),
    (error: unknown) => error instanceof Error && error.message.includes('غير موجود'),
  );
  assert.equal(data.find((row) => row.id === 'n2')?.read_at, null);

  await markNotificationRead(fakeEnv(data), user('nursery-a'), 'n1');
  assert.equal(data.find((row) => row.id === 'n1')?.read_at, 'read');
  await markAllNotificationsRead(fakeEnv(data), user('nursery-a'));
  assert.equal(data.find((row) => row.id === 'n2')?.read_at, null);
});

test('tenant isolation: global notifications are not visible to nursery users', async () => {
  const result = await listNotifications(fakeEnv(rows()), user('nursery-a'), '50');
  assert.equal(result.notifications.some((item) => item.id === 'global'), false);
});

test('notification targeting: platform owners can see only explicitly global notifications without a tenant', async () => {
  const platformOwner: AuthUser = {
    ...user('unused'),
    isPlatformOwner: true,
    activeNurseryId: undefined,
    activeRole: undefined,
  };
  const result = await listNotifications(fakeEnv(rows()), platformOwner, '50');
  assert.deepEqual(result.notifications.map((item) => item.id), ['global']);
});

test('express notification scope follows the authenticated active membership', () => {
  const base = {
    id: 'shared-user', email: 'shared@example.test', fullName: 'Shared User',
    isPlatformOwner: false as const,
  };
  assert.deepEqual(notificationVisibilityForUser({
    ...base,
    activeMembership: { id: 'm-a', nurseryId: 'nursery-a', nurseryName: 'A', role: 'admin' },
  }), { nurseryId: 'nursery-a', includeGlobal: false });
  assert.deepEqual(notificationVisibilityForUser({
    ...base,
    activeMembership: { id: 'm-b', nurseryId: 'nursery-b', nurseryName: 'B', role: 'admin' },
  }), { nurseryId: 'nursery-b', includeGlobal: false });
  assert.deepEqual(notificationVisibilityForUser({ ...base, isPlatformOwner: true }), { nurseryId: null, includeGlobal: true });
});
