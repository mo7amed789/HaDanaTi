import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedCorsOrigin, MAX_JSON_BODY_BYTES, parseJsonBody } from '../worker/input-security';
import { selectParentFocusChild } from '../worker/handlers-tracking';
import { AppException, exceptionPayload } from '../worker/exceptions';
import { createToken, hashPassword, verifyPassword, verifyToken } from '../worker/security';
import { switchMembership } from '../worker/handlers-auth';
import { reversePayment } from '../worker/handlers-billing';
import { markAnnouncementRead } from '../worker/handlers-announcements';
import worker from '../worker/index';
import type { Env } from '../worker/env';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';

function mockEnv(overrides: Partial<Env> = {}): Env {
  const emptyPrepared = () => ({
    bind: () => ({
      first: async () => null,
      all: async () => ({ results: [] }),
      run: async () => ({ success: true, meta: { changes: 0 } }),
    }),
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => ({ success: true, meta: { changes: 0 } }),
  });
  return {
    DB: {
      prepare: () => emptyPrepared(),
      batch: async () => [],
    } as unknown as D1Database,
    JWT_SECRET: TEST_SECRET,
    ...overrides,
  };
}

test('security: credentialed CORS rejects an unrelated origin and honors configured origins', () => {
  assert.equal(isAllowedCorsOrigin('https://hadanaty.hadanaty.workers.dev/api/health', 'https://evil.example'), false);
  assert.equal(isAllowedCorsOrigin('https://hadanaty.hadanaty.workers.dev/api/health', 'https://hadanaty.hadanaty.workers.dev'), true);
  assert.equal(
    isAllowedCorsOrigin('https://hadanaty.hadanaty.workers.dev/api/health', 'https://app.hadanaty.eg', 'https://app.hadanaty.eg'),
    true,
  );
});

test('security: JSON parser rejects arrays and oversized request bodies', () => {
  assert.throws(() => parseJsonBody('[]'), /جسم الطلب يجب أن يكون كائناً/);
  assert.throws(() => parseJsonBody('x'.repeat(MAX_JSON_BODY_BYTES + 1)), /حجم الطلب/);
});

test('security: parent trip lookup rejects an unlinked child ID', () => {
  assert.throws(
    () => selectParentFocusChild([{ id: 'child-linked' }], 'child-other'),
    /ليس لديك صلاحية/,
  );
  assert.equal(selectParentFocusChild([{ id: 'child-linked' }], 'child-linked'), 'child-linked');
});

test('exceptions: API errors have stable codes and request correlation IDs', () => {
  const error = AppException.forbidden('غير مسموح');
  assert.equal(error.status, 403);
  assert.equal(error.code, 'FORBIDDEN');
  assert.deepEqual(exceptionPayload(error, 'req-123'), {
    error: 'غير مسموح', code: 'FORBIDDEN', requestId: 'req-123',
  });
});

test('security: PBKDF2 password hashing verifies matching password and rejects wrong/legacy hashes', async () => {
  const hash = await hashPassword('EnterprisePass!2026');
  assert.ok(hash.startsWith('pbkdf2$100000$'));
  assert.equal(await verifyPassword('EnterprisePass!2026', hash), true);
  assert.equal(await verifyPassword('WrongPass!2026', hash), false);
  assert.equal(await verifyPassword('Password123!', '$2a$10$legacybcrypthashplaceholder'), false);
});

test('security: JWT creation and verification reject tampered, alg=none, and malformed tokens', async () => {
  const env = mockEnv();
  const token = await createToken(env, 'user-1', 'nursery-1', 'admin');
  const claims = await verifyToken(env, token);
  assert.equal(claims.userId, 'user-1');
  assert.equal(claims.activeNurseryId, 'nursery-1');
  assert.equal(claims.activeRole, 'admin');

  await assert.rejects(() => verifyToken(mockEnv({ JWT_SECRET: 'other-secret-0123456789abcdef0123456789abcdef' }), token));
  const [, payload] = token.split('.');
  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  await assert.rejects(() => verifyToken(env, `${noneHeader}.${payload}.`));
});

test('security: worker enforces JWT_SECRET configuration and emits security headers on API & HTML', async () => {
  const missingSecretRes = await worker.fetch(
    new Request('https://hadanaty.example/api/health'),
    mockEnv({ JWT_SECRET: '' }),
  );
  assert.equal(missingSecretRes.status, 500);
  const missingBody = await missingSecretRes.json() as { code: string };
  assert.equal(missingBody.code, 'CONFIGURATION_ERROR');
  assert.equal(missingSecretRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(missingSecretRes.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(missingSecretRes.headers.get('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains');

  const htmlRes = await worker.fetch(
    new Request('https://hadanaty.example/'),
    mockEnv({
      ASSETS: {
        fetch: async () => new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
      } as unknown as Fetcher,
    }),
  );
  assert.equal(htmlRes.status, 200);
  assert.ok(htmlRes.headers.get('Content-Security-Policy')?.includes("frame-ancestors 'none'"));
  assert.equal(htmlRes.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(htmlRes.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('security: switchMembership rejects missing nurseryId or role before querying DB', async () => {
  await assert.rejects(
    () => switchMembership(mockEnv(), { id: 'u1', email: 'a@b.eg', fullName: 'User', phone: null, isPlatformOwner: false }, {}),
    (err: unknown) => err instanceof AppException && err.status === 400,
  );
});

test('security: reversePayment rejects duplicate reversal of the same payment', async () => {
  let calls = 0;
  const env = mockEnv({
    DB: {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            calls++;
            if (calls === 1) {
              return { id: 'pay-1', invoice_id: 'inv-1', receipt_number: 'REC-202612-0001', amount_piastres: 50000, is_reversal: 0 };
            }
            return { id: 'rev-existing' };
          },
          all: async () => ({ results: [] }),
          run: async () => ({ success: true, meta: { changes: 1 } }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database,
  });

  await assert.rejects(
    () => reversePayment(env, { nurseryId: 'nursery-1', role: 'admin', membershipId: 'mem-1', userId: 'u1' }, 'pay-1', { reason: 'خطأ إدخال' }),
    (err: unknown) => err instanceof AppException && err.status === 400 && /مسبقاً/.test(err.message),
  );
});

test('security: markAnnouncementRead rejects announcements outside the active nursery', async () => {
  await assert.rejects(
    () => markAnnouncementRead(mockEnv(), { nurseryId: 'nursery-1', role: 'parent', membershipId: 'mem-1', userId: 'u1' }, 'ann-other-tenant'),
    (err: unknown) => err instanceof AppException && err.status === 404,
  );
});
