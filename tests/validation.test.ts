import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeEgyptMobile,
  normalizeEgyptPhone,
  validateEgyptNationalId,
  validateIntRange,
  validateIsoDate,
  validateLoginIdentifier,
  validatePasswordStrength,
  validateSubdomain,
  validateTimeHHMM,
} from '../src/utils/validation';
import * as workerValidation from '../worker/validation';
import { hashPassword } from '../worker/security';
import { login } from '../worker/handlers-auth';
import { submitAbsenceNotice } from '../worker/handlers-parent-requests';
import { createClassroom } from '../worker/handlers-classrooms';
import { addPickup } from '../worker/handlers-children';
import { AppException, type Env } from '../worker/env';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';

test('validation: normalizes all valid Egyptian mobile formats including +20, 0020, spaces, and Arabic digits', () => {
  assert.equal(normalizeEgyptMobile('01012345678'), '01012345678');
  assert.equal(normalizeEgyptMobile('01198765432'), '01198765432');
  assert.equal(normalizeEgyptMobile('01234567890'), '01234567890');
  assert.equal(normalizeEgyptMobile('01511223344'), '01511223344');
  assert.equal(normalizeEgyptMobile('+20 101-234-5678'), '01012345678');
  assert.equal(normalizeEgyptMobile('00201198765432'), '01198765432');
  assert.equal(normalizeEgyptMobile('201234567890'), '01234567890');
  assert.equal(normalizeEgyptMobile('٠١٠١٢٣٤٥٦٧٨'), '01012345678');

  // Invalid prefixes & lengths
  assert.equal(normalizeEgyptMobile('01312345678'), null);
  assert.equal(normalizeEgyptMobile('01912345678'), null);
  assert.equal(normalizeEgyptMobile('0101234567'), null);
  assert.equal(normalizeEgyptMobile('010123456789'), null);
  assert.equal(normalizeEgyptMobile('abc'), null);

  // Worker parity
  assert.equal(workerValidation.normalizeEgyptMobile('+20 151-122-3344'), '01511223344');
});

test('validation: Egyptian landline & mobile helper accepts valid local numbers', () => {
  assert.equal(normalizeEgyptPhone('0223456789'), '0223456789');
  assert.equal(normalizeEgyptPhone('0501234567'), '0501234567');
  assert.equal(normalizeEgyptPhone('01099887766'), '01099887766');
  assert.equal(normalizeEgyptPhone('12345'), null);
});

test('validation: login identifier accepts Egyptian phone or email and rejects invalid inputs', () => {
  assert.deepEqual(validateLoginIdentifier('01012345678'), { ok: true, kind: 'phone', value: '01012345678' });
  assert.deepEqual(validateLoginIdentifier('+201511223344'), { ok: true, kind: 'phone', value: '01511223344' });
  assert.deepEqual(validateLoginIdentifier('Admin@Hadanaty.EG'), { ok: true, kind: 'email', value: 'admin@hadanaty.eg' });
  assert.equal(validateLoginIdentifier('01912345678').ok, false);
  assert.equal(validateLoginIdentifier('bad-email@').ok, false);
  assert.equal(validateLoginIdentifier('').ok, false);
});

test('validation: dates, times, integers, national IDs, subdomains, and password strength', () => {
  assert.equal(validateIsoDate('2026-02-28', 'التاريخ').ok, true);
  assert.equal(validateIsoDate('2026-02-30', 'التاريخ').ok, false);
  assert.equal(validateIsoDate('2099-01-01', 'تاريخ الميلاد', { notFuture: true, maxDate: '2026-12-11' }).ok, false);

  assert.deepEqual(validateTimeHHMM('9:05'), { ok: true, value: '09:05' });
  assert.equal(validateTimeHHMM('25:00').ok, false);

  assert.equal(validateIntRange('15', 'السعة', 1, 200).ok, true);
  assert.equal(validateIntRange('0', 'السعة', 1, 200).ok, false);

  assert.equal(validateEgyptNationalId('29901010101234').ok, true);
  assert.equal(validateEgyptNationalId('19901010101234').ok, false);
  assert.equal(validateEgyptNationalId('123').ok, false);

  assert.equal(validateSubdomain('baraem-cairo').ok, true);
  assert.equal(validateSubdomain('Bad_Domain').ok, false);

  assert.equal(validatePasswordStrength('1234567890', 10).ok, false);
  assert.equal(validatePasswordStrength('StrongNursery#2026', 10).ok, true);
});

test('auth: Worker login supports Egyptian phone numbers (including +20 & Arabic digits) and email fallback', async () => {
  const passHash = await hashPassword('MySecurePass!2026');
  const demoUser = {
    id: 'user-1',
    email: 'parent@hadanaty.eg',
    password_hash: passHash,
    full_name: 'أحمد علي',
    phone: '01012345678',
    is_platform_owner: 0,
  };
  const env = {
    JWT_SECRET: TEST_SECRET,
    DB: {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          first: async () => (sql.includes('lower(email)') && args[0] === 'parent@hadanaty.eg' ? demoUser : null),
          all: async () => {
            if (sql.includes('WHERE phone IS NOT NULL') && args.includes('01012345678')) {
              return { results: [demoUser] };
            }
            if (sql.includes('FROM nursery_memberships')) {
              return { results: [{ id: 'mem-1', nursery_id: 'nursery-1', nursery_name: 'غرس', role: 'parent' }] };
            }
            return { results: [] };
          },
          run: async () => ({ success: true, meta: { changes: 1 } }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database,
  } as Env;

  // Phone sign-in (local, +20, Arabic digits)
  const res1 = await login(env, { identifier: '01012345678', password: 'MySecurePass!2026' });
  assert.equal(res1.user.phone, '01012345678');
  assert.ok(res1.token);

  const res2 = await login(env, { phone: '+20 101-234-5678', password: 'MySecurePass!2026' });
  assert.equal(res2.user.id, 'user-1');

  const res3 = await login(env, { identifier: '٠١٠١٢٣٤٥٦٧٨', password: 'MySecurePass!2026' });
  assert.equal(res3.user.id, 'user-1');

  // Email fallback preserved
  const res4 = await login(env, { identifier: 'parent@hadanaty.eg', password: 'MySecurePass!2026' });
  assert.equal(res4.user.id, 'user-1');

  // Wrong password rejected
  await assert.rejects(
    () => login(env, { identifier: '01012345678', password: 'WrongPassword!' }),
    (err: unknown) => err instanceof AppException && err.status === 401,
  );

  // Invalid phone rejected with 400
  await assert.rejects(
    () => login(env, { identifier: '01912345678', password: 'MySecurePass!2026' }),
    (err: unknown) => err instanceof AppException && err.status === 400,
  );
});

test('validation: Worker handlers reject invalid date ranges, classroom age bounds, and invalid national IDs', async () => {
  const ctx = { nurseryId: 'n1', role: 'admin', membershipId: 'm1', userId: 'u1' };
  const env = {
    JWT_SECRET: TEST_SECRET,
    DB: {
      prepare: () => ({
        bind: () => ({
          first: async () => null,
          all: async () => ({ results: [] }),
          run: async () => ({ success: true, meta: { changes: 1 } }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database,
  } as Env;

  await assert.rejects(
    () => submitAbsenceNotice(env, { ...ctx, role: 'parent' }, {
      childId: 'c1', startDate: '2026-12-20', endDate: '2026-12-18', reason: 'سفر عائلي',
    }),
    (err: unknown) => err instanceof AppException && err.status === 400,
  );

  await assert.rejects(
    () => createClassroom(env, ctx, { name: 'فصل الزهور', capacity: 15, minAgeMonths: 36, maxAgeMonths: 24 }),
    (err: unknown) => err instanceof AppException && err.status === 400,
  );

  await assert.rejects(
    () => addPickup(env, ctx, 'c1', { name: 'خالد محمد', phone: '01012345678', nationalId: '999' }),
    (err: unknown) => err instanceof AppException && err.status === 400,
  );
});
