import { AppException, Env, Row, all, audit, batch, isBlank, isUniqueViolation, newId, nextInvoiceNumber, nowIso, one, run, stmt, todayUtc } from './env';
import { NurseryContext, hashPassword } from './security';
import { findUsersByEgyptPhone } from './handlers-auth';
import { getNurserySettings } from './handlers-nursery';
import { calculateProratedFee } from './working-calendar';
import {
  optionalEgyptPhone,
  optionalNationalId,
  optionalText,
  requireEgyptMobile,
  requireEgyptPhone,
  requireEmail,
  requireEnum,
  requireIsoDate,
  requirePassword,
  requireText,
} from './validation';

type Body = Record<string, any>;

const CHILD_COLS = `id, nursery_id, classroom_id, first_name, last_name, date_of_birth, gender,
  enrollment_date, status, allergies, medical_notes, emergency_contact_name, emergency_contact_phone,
  home_lat, home_lng, home_label, created_at`;

function childRow(c: Row, roomNames: Map<string, string>, parentNames: string[] | null) {
  return {
    id: c.id,
    nursery_id: c.nursery_id,
    classroom_id: c.classroom_id ?? null,
    first_name: c.first_name,
    last_name: c.last_name,
    date_of_birth: c.date_of_birth,
    gender: c.gender,
    enrollment_date: c.enrollment_date,
    status: c.status,
    allergies: c.allergies ?? null,
    medical_notes: c.medical_notes ?? null,
    emergency_contact_name: c.emergency_contact_name ?? null,
    emergency_contact_phone: c.emergency_contact_phone ?? null,
    home_lat: c.home_lat ?? null,
    home_lng: c.home_lng ?? null,
    home_label: c.home_label ?? null,
    created_at: c.created_at,
    classroom_name: c.classroom_id ? (roomNames.get(String(c.classroom_id)) ?? null) : null,
    ...(parentNames ? { parents_names: parentNames.join('، ') } : {}),
  };
}

async function roomNameMap(env: Env, nurseryId: string): Promise<Map<string, string>> {
  const rows = await all<Row>(env, 'SELECT id, name FROM classrooms WHERE nursery_id = ?', nurseryId);
  return new Map(rows.map((r) => [String(r.id), String(r.name)]));
}

async function ensureClassroomCapacity(env: Env, nurseryId: string, classroomId: unknown, excludingChildId: string | null) {
  if (isBlank(classroomId)) return;
  const room = await one<Row>(env, 'SELECT id, capacity FROM classrooms WHERE id = ? AND nursery_id = ?', classroomId, nurseryId);
  if (!room) throw AppException.bad('الفصل المختار غير موجود في هذه الحضانة');
  const enrolled = await one<{ c: number }>(
    env,
    `SELECT COUNT(*) AS c FROM children WHERE classroom_id = ? AND nursery_id = ? AND status = 'active' AND id != ?`,
    classroomId, nurseryId, excludingChildId ?? '',
  );
  if (Number(enrolled?.c ?? 0) >= Number(room.capacity))
    throw AppException.bad(`الفصل مكتمل السعة (${room.capacity} أطفال). يرجى اختيار فصل آخر`);
}

export async function listChildren(env: Env, ctx: NurseryContext, classroomId: string | null, status: string | null) {
  let sql = `SELECT ${CHILD_COLS} FROM children WHERE nursery_id = ?`;
  const params: unknown[] = [ctx.nurseryId];
  if (ctx.role === 'parent') {
    sql += ' AND id IN (SELECT child_id FROM parent_child_links WHERE parent_user_id = ? AND nursery_id = ?)';
    params.push(ctx.userId, ctx.nurseryId);
  } else if (ctx.role === 'teacher') {
    sql += ` AND classroom_id IS NOT NULL AND classroom_id IN
      (SELECT classroom_id FROM teacher_classroom_assignments WHERE teacher_user_id = ? AND nursery_id = ?)`;
    params.push(ctx.userId, ctx.nurseryId);
  }
  if (classroomId) { sql += ' AND classroom_id = ?'; params.push(classroomId); }
  sql += ' AND status = ? ORDER BY first_name';
  params.push(status && status.trim() !== '' ? status : 'active');

  const children = await all<Row>(env, sql, ...params);
  const roomNames = await roomNameMap(env, ctx.nurseryId);
  const ids = children.map((c) => String(c.id));
  const parentsByChild = new Map<string, string[]>();
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    const links = await all<Row>(
      env,
      `SELECT l.child_id AS child_id, u.full_name AS full_name FROM parent_child_links l
         JOIN users u ON u.id = l.parent_user_id WHERE l.nursery_id = ? AND l.child_id IN (${ph})`,
      ctx.nurseryId, ...ids,
    );
    for (const l of links) {
      const k = String(l.child_id);
      parentsByChild.set(k, [...(parentsByChild.get(k) ?? []), String(l.full_name)]);
    }
  }
  return { children: children.map((c) => childRow(c, roomNames, parentsByChild.get(String(c.id)) ?? [])) };
}

export async function getChild(env: Env, ctx: NurseryContext, childId: string) {
  const child = await one<Row>(env, `SELECT ${CHILD_COLS} FROM children WHERE id = ? AND nursery_id = ?`, childId, ctx.nurseryId);
  if (!child) throw AppException.notFound('الطفل غير موجود في هذه الحضانة');
  if (ctx.role === 'parent') {
    const linked = await one(env, 'SELECT id FROM parent_child_links WHERE child_id = ? AND parent_user_id = ? AND nursery_id = ?', childId, ctx.userId, ctx.nurseryId);
    if (!linked) throw AppException.forbidden('ليس لديك صلاحية للاطلاع على بيانات هذا الطفل');
  } else if (ctx.role === 'teacher') {
    const assigned = child.classroom_id
      ? await one(env, 'SELECT id FROM teacher_classroom_assignments WHERE classroom_id = ? AND teacher_user_id = ? AND nursery_id = ?', child.classroom_id, ctx.userId, ctx.nurseryId)
      : null;
    if (!assigned) throw AppException.forbidden('الطفل ليس ضمن فصولك المسندة إليك');
  }
  const roomNames = await roomNameMap(env, ctx.nurseryId);
  const pickups = await all<Row>(
    env,
    `SELECT id, name, relationship, phone, national_id, is_primary FROM authorized_pickups
      WHERE child_id = ? AND nursery_id = ? ORDER BY is_primary DESC, name`,
    childId, ctx.nurseryId,
  );
  const parents = await all<Row>(
    env,
    `SELECT l.id AS link_id, l.relationship AS relationship, u.id AS user_id, u.full_name AS full_name, u.email AS email, u.phone AS phone
       FROM parent_child_links l JOIN users u ON u.id = l.parent_user_id
      WHERE l.child_id = ? AND l.nursery_id = ?`,
    childId, ctx.nurseryId,
  );
  return {
    child: childRow(child, roomNames, null),
    authorizedPickups: pickups.map((p) => ({
      id: p.id, name: p.name, relationship: p.relationship, phone: p.phone,
      nationalId: p.national_id ?? null, isPrimary: Number(p.is_primary),
    })),
    linkedParents: parents,
  };
}

export async function createChild(env: Env, ctx: NurseryContext, body: Body, idempotencyKey?: string | null) {
  if (idempotencyKey) {
    const existing = await one<Row>(env, 'SELECT id FROM children WHERE nursery_id = ? AND idempotency_key = ?', ctx.nurseryId, idempotencyKey);
    if (existing) {
      const invoice = await one<Row>(env, 'SELECT id FROM child_fee_invoices WHERE nursery_id = ? AND child_id = ? AND is_automatic = 1 ORDER BY created_at DESC LIMIT 1', ctx.nurseryId, existing.id);
      return { success: true, childId: existing.id, invoiceId: invoice?.id ?? null, message: 'تم تسجيل الطفل بالفعل' };
    }
  }
  const firstName = requireText(body?.firstName, 'الاسم الأول', 1, 80);
  const lastName = requireText(body?.lastName, 'اسم العائلة', 1, 80);
  const dateOfBirth = requireIsoDate(body?.dateOfBirth, 'تاريخ الميلاد', { notFuture: true, maxDate: todayUtc() });
  const gender = requireEnum(body?.gender, ['male', 'female'] as const, 'النوع يجب أن يكون ذكر أو أنثى');
  const enrollmentDate = isBlank(body?.enrollmentDate) ? todayUtc() : requireIsoDate(body.enrollmentDate, 'تاريخ الالتحاق');
  const allergies = optionalText(body?.allergies, 'الحساسية', 500);
  const medicalNotes = optionalText(body?.medicalNotes, 'الملاحظات الطبية', 1000);
  const emergencyContactName = optionalText(body?.emergencyContactName, 'اسم جهة اتصال الطوارئ', 100);
  const emergencyContactPhone = optionalEgyptPhone(body?.emergencyContactPhone, 'رقم هاتف الطوارئ');
  const feeOverride = isBlank(body?.monthlyFeeOverridePiastres) ? null : Number(body.monthlyFeeOverridePiastres);
  if (feeOverride !== null && (!Number.isInteger(feeOverride) || feeOverride < 0 || feeOverride > 50_000_000))
    throw AppException.bad('القيمة الشهرية الخاصة بالطفل غير صالحة');

  const sub = await one<Row>(
    env,
    `SELECT s.status AS status, p.max_children AS max_children FROM nursery_subscriptions s
       JOIN saas_plans p ON p.id = s.plan_id WHERE s.nursery_id = ?`,
    ctx.nurseryId,
  );
  if (!sub || sub.status === 'suspended')
    throw AppException.forbidden('اشتراك الحضانة معلّق أو غير متاح. يرجى تجديد الاشتراك أولاً');
  const activeCount = await one<{ c: number }>(
    env, `SELECT COUNT(*) AS c FROM children WHERE nursery_id = ? AND status = 'active'`, ctx.nurseryId,
  );
  if (Number(activeCount?.c ?? 0) >= Number(sub.max_children))
    throw AppException.forbidden(`تم الوصول إلى الحد الأقصى للأطفال المتاحين في باقة اشتراك الحضانة (${sub.max_children} طفل). يرجى ترقية الباقة لإضافة المزيد`);

  await ensureClassroomCapacity(env, ctx.nurseryId, body.classroomId, null);

  const now = nowIso();
  const childId = newId('child');
  const settings = await getNurserySettings(env, ctx.nurseryId);
  const periodStart = `${enrollmentDate.slice(0, 7)}-01`;
  const periodEnd = new Date(Date.UTC(Number(enrollmentDate.slice(0, 4)), Number(enrollmentDate.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const fee = feeOverride ?? settings.monthly_child_fee_piastres;
  const amount = settings.proration_enabled ? calculateProratedFee(fee, enrollmentDate, periodStart, periodEnd, { workdays: settings.workdays, holidays: settings.holidays }) : fee;
  const dueDay = Math.min(settings.invoice_due_day, Number(periodEnd.slice(8, 10)));
  const dueDate = `${periodStart.slice(0, 8)}${String(dueDay).padStart(2, '0')}`;
  const invoiceNumber = await nextInvoiceNumber(env, periodStart.slice(0, 7).replace('-', ''));
  const invoiceId = newId('inv');
  const stmts: D1PreparedStatement[] = [
    stmt(env,
      `INSERT INTO children (id, nursery_id, classroom_id, first_name, last_name, date_of_birth, gender,
         enrollment_date, status, allergies, medical_notes, emergency_contact_name, emergency_contact_phone, monthly_fee_override_piastres, idempotency_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`,
      childId, ctx.nurseryId, isBlank(body.classroomId) ? null : body.classroomId,
      firstName, lastName, dateOfBirth, gender,
      enrollmentDate,
      allergies, medicalNotes,
      emergencyContactName, emergencyContactPhone, feeOverride, idempotencyKey ?? null, now,
    ),
    stmt(env,
      `INSERT INTO child_fee_invoices (id, nursery_id, child_id, invoice_number, title, amount_piastres, due_date, status, billing_period, is_automatic, period_start, period_end, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, 1, ?, ?, ?)`,
      invoiceId, ctx.nurseryId, childId, invoiceNumber, `اشتراك شهر ${periodStart.slice(0, 7)}`, amount, dueDate,
      periodStart.slice(0, 7), periodStart, periodEnd, now,
    ),
  ];
  const persons: any[] = Array.isArray(body.pickupPersons) ? body.pickupPersons : [];
  for (const person of persons) {
    if (isBlank(person?.name) && isBlank(person?.phone)) continue;
    const pName = requireText(person?.name, 'اسم المفوض بالاستلام', 2, 100);
    const pPhone = requireEgyptPhone(person?.phone, 'رقم هاتف المفوض بالاستلام');
    const pRel = optionalText(person?.relationship, 'صلة القرابة', 60) ?? 'مفوض استلام';
    const pNationalId = optionalNationalId(person?.nationalId);
    stmts.push(stmt(env,
      `INSERT INTO authorized_pickups (id, child_id, nursery_id, name, relationship, phone, national_id, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId('pickup'), childId, ctx.nurseryId, pName, pRel, pPhone, pNationalId, person.isPrimary ? 1 : 0, now,
    ));
  }
  try {
    await batch(env, stmts);
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      const existing = await one<Row>(env, 'SELECT id FROM children WHERE nursery_id = ? AND idempotency_key = ?', ctx.nurseryId, idempotencyKey);
      if (existing) return { success: true, childId: existing.id, message: 'تم تسجيل الطفل بالفعل' };
    }
    throw error;
  }
  await audit(env, ctx.userId, 'CREATE_CHILD', 'child', childId, ctx.nurseryId,
    { name: `${firstName} ${lastName}`, classroomId: body.classroomId ?? null });
  return { success: true, childId, invoiceId, message: 'تم تسجيل الطفل وإنشاء فاتورة الاشتراك الأولى بنجاح' };
}

export async function updateChild(env: Env, ctx: NurseryContext, childId: string, body: Body) {
  const child = await one<Row>(env, 'SELECT id FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!child) throw AppException.notFound('الطفل غير موجود');
  const normalizedClassroomId = body?.classroomId === '' ? null : body?.classroomId;
  if (!isBlank(normalizedClassroomId)) {
    await ensureClassroomCapacity(env, ctx.nurseryId, normalizedClassroomId, childId);
  }
  const sets: string[] = [];
  const params: unknown[] = [];
  if (body?.firstName !== undefined && body?.firstName !== null) { sets.push('first_name = ?'); params.push(requireText(body.firstName, 'الاسم الأول', 1, 80)); }
  if (body?.lastName !== undefined && body?.lastName !== null) { sets.push('last_name = ?'); params.push(requireText(body.lastName, 'اسم العائلة', 1, 80)); }
  if (body?.dateOfBirth !== undefined && body?.dateOfBirth !== null) { sets.push('date_of_birth = ?'); params.push(requireIsoDate(body.dateOfBirth, 'تاريخ الميلاد', { notFuture: true, maxDate: todayUtc() })); }
  if (body?.gender !== undefined && body?.gender !== null) { sets.push('gender = ?'); params.push(requireEnum(body.gender, ['male', 'female'] as const, 'النوع يجب أن يكون ذكر أو أنثى')); }
  if (body?.status !== undefined && body?.status !== null) { sets.push('status = ?'); params.push(requireEnum(body.status, ['active', 'archived'] as const, 'حالة الطفل غير صالحة')); }
  if (body?.classroomId !== undefined) { sets.push('classroom_id = ?'); params.push(isBlank(normalizedClassroomId) ? null : normalizedClassroomId); }
  if (body?.allergies !== undefined) { sets.push('allergies = ?'); params.push(optionalText(body.allergies, 'الحساسية', 500)); }
  if (body?.medicalNotes !== undefined) { sets.push('medical_notes = ?'); params.push(optionalText(body.medicalNotes, 'الملاحظات الطبية', 1000)); }
  if (body?.emergencyContactName !== undefined) { sets.push('emergency_contact_name = ?'); params.push(optionalText(body.emergencyContactName, 'اسم جهة اتصال الطوارئ', 100)); }
  if (body?.emergencyContactPhone !== undefined) { sets.push('emergency_contact_phone = ?'); params.push(optionalEgyptPhone(body.emergencyContactPhone, 'رقم هاتف الطوارئ')); }

  if (sets.length) await run(env, `UPDATE children SET ${sets.join(', ')} WHERE id = ? AND nursery_id = ?`, ...params, childId, ctx.nurseryId);
  await audit(env, ctx.userId, 'UPDATE_CHILD', 'child', childId, ctx.nurseryId, body);
  return { success: true, message: 'تم تحديث بيانات الطفل' };
}

export async function addPickup(env: Env, ctx: NurseryContext, childId: string, body: Body) {
  const name = requireText(body?.name, 'اسم الشخص المفوض', 2, 100);
  const phone = requireEgyptPhone(body?.phone, 'رقم هاتف الشخص المفوض');
  const relationship = optionalText(body?.relationship, 'صلة القرابة', 60) ?? 'مفوض استلام';
  const nationalId = optionalNationalId(body?.nationalId);
  const exists = await one(env, 'SELECT id FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!exists) throw AppException.notFound('الطفل غير موجود في هذه الحضانة');
  const dup = await one(env, 'SELECT id FROM authorized_pickups WHERE child_id = ? AND nursery_id = ? AND phone = ?', childId, ctx.nurseryId, phone);
  if (dup) throw AppException.bad('هذا الشخص مسجل بالفعل كمفوض استلام لهذا الطفل');
  const pickupId = newId('pickup');
  await run(env,
    `INSERT INTO authorized_pickups (id, child_id, nursery_id, name, relationship, phone, national_id, is_primary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    pickupId, childId, ctx.nurseryId, name, relationship, phone, nationalId, body?.isPrimary ? 1 : 0, nowIso(),
  );
  await audit(env, ctx.userId, 'ADD_AUTHORIZED_PICKUP', 'authorized_pickup', pickupId, ctx.nurseryId, { childId, name, phone });
  return { success: true, pickupId, message: 'تمت إضافة المفوض بالاستلام' };
}

function randomPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export async function linkParent(env: Env, ctx: NurseryContext, childId: string, body: Body) {
  // The phone number is the login identity. Email is optional.
  const rawEmail = typeof body?.parentEmail === 'string' ? body.parentEmail.trim() : '';
  const email = rawEmail ? requireEmail(rawEmail, 'بريد ولي الأمر') : '';
  const relationship = requireText(body?.relationship, 'صلة القرابة', 2, 60);
  const childExists = await one(env, 'SELECT id FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!childExists) throw AppException.notFound('الطفل غير موجود في هذه الحضانة');

  const parentPassword = isBlank(body?.parentPassword)
    ? randomPassword()
    : requirePassword(body.parentPassword, 8, 'كلمة مرور ولي الأمر');

  const now = nowIso();
  let user = email ? await one<Row>(env, 'SELECT * FROM users WHERE lower(email) = ?', email) : null;
  if (user && Number(user.is_platform_owner) === 1)
    throw AppException.bad('لا يمكن ربط حساب مدير المنصة كولي أمر');
  const stmts: D1PreparedStatement[] = [];
  if (!user) {
    const parentName = optionalText(body?.parentName, 'اسم ولي الأمر', 100) ?? 'ولي أمر';
    const parentPhone = requireEgyptMobile(body?.parentPhone, 'رقم موبايل ولي الأمر');
    const phoneMatches = await findUsersByEgyptPhone(env, parentPhone);
    if (phoneMatches.length > 0) {
      throw AppException.bad('رقم الموبايل مسجل بالفعل لحساب آخر');
    }
    user = { id: newId('user') } as Row;
    const storedEmail = email || `parent-${parentPhone.replace(/\D/g, '')}@hadanaty.local`;
    stmts.push(stmt(env,
      'INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      user.id, storedEmail, await hashPassword(parentPassword), parentName, parentPhone, now,
    ));
  }
  const hasMembership = await one(env,
    `SELECT id FROM nursery_memberships WHERE user_id = ? AND nursery_id = ? AND role = 'parent'`, user.id, ctx.nurseryId);
  if (!hasMembership) {
    stmts.push(stmt(env,
      `INSERT INTO nursery_memberships (id, user_id, nursery_id, role, is_active, created_at) VALUES (?, ?, ?, 'parent', 1, ?)`,
      newId('mem'), user.id, ctx.nurseryId, now,
    ));
  }
  const existingLink = await one(env,
    'SELECT id FROM parent_child_links WHERE parent_user_id = ? AND child_id = ?', user.id, childId);
  if (existingLink) throw AppException.bad('ولي الأمر مرتبط بالفعل بهذا الطفل');

  const linkId = newId('link');
  stmts.push(stmt(env,
    'INSERT INTO parent_child_links (id, nursery_id, parent_user_id, child_id, relationship, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    linkId, ctx.nurseryId, user.id, childId, relationship, now,
  ));
  try {
    await batch(env, stmts);
  } catch (e) {
    if (isUniqueViolation(e)) throw AppException.bad('ولي الأمر مرتبط بالفعل بهذا الطفل');
    throw e;
  }
  await audit(env, ctx.userId, 'LINK_PARENT', 'parent_link', linkId, ctx.nurseryId, { parentUserId: user.id, childId, relationship });
  return { success: true, linkId, message: 'تم ربط ولي الأمر بالطفل بنجاح' };
}
