import { Router } from 'express';
import type { Request } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../../db/database';
import { generateToken, requireAuth, AuthenticatedRequest } from '../../middleware/auth';
import { normalizeEgyptMobile, validateLoginIdentifier } from '../../../src/utils/validation';

export const authRouter = Router();

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
function expressLoginAllowed(req: Request): boolean {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  if (loginAttempts.size > 1000) {
    for (const [k, v] of loginAttempts) {
      if (v.resetAt < now) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count++;
  return entry.count <= 20;
}

const COOKIE_SECURE = process.env.NODE_ENV === 'production';

/**
 * Normal Login
 */
authRouter.post('/login', (req, res) => {
  if (!expressLoginAllowed(req)) {
    return res.status(429).json({ error: 'محاولات دخول كثيرة. حاول مرة أخرى بعد قليل' });
  }
  const { identifier, phone, email, password } = req.body;
  const rawId = identifier ?? phone ?? email;

  if (!rawId || !password) {
    return res.status(400).json({ error: 'رقم الموبايل المصري (أو البريد الإلكتروني) وكلمة المرور مطلوبان' });
  }

  const parsed = validateLoginIdentifier(rawId);
  if (!parsed.ok) {
    return res.status(400).json({ error: parsed.error });
  }

  type UserRow = {
    id: string;
    email: string;
    password_hash: string;
    full_name: string;
    phone: string;
    is_platform_owner: number;
  };

  let user: UserRow | undefined;
  if (parsed.kind === 'email') {
    const candidate = db.prepare(`
      SELECT id, email, password_hash, full_name, phone, is_platform_owner
      FROM users
      WHERE LOWER(email) = LOWER(?)
    `).get(parsed.value) as UserRow | undefined;
    if (candidate && bcrypt.compareSync(String(password), candidate.password_hash)) {
      user = candidate;
    }
  } else {
    const candidates = db.prepare(`
      SELECT id, email, password_hash, full_name, phone, is_platform_owner
      FROM users
      WHERE phone IS NOT NULL
        AND replace(replace(replace(replace(replace(trim(phone), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') IN (?, ?, ?)
    `).all(parsed.value, `2${parsed.value}`, `002${parsed.value}`) as UserRow[];
    for (const candidate of candidates) {
      if (normalizeEgyptMobile(candidate.phone) === parsed.value && bcrypt.compareSync(String(password), candidate.password_hash)) {
        user = candidate;
        break;
      }
    }
  }

  if (!user) {
    return res.status(401).json({ error: 'رقم الموبايل أو البريد الإلكتروني أو كلمة المرور غير صحيحة' });
  }

  // Get user memberships
  const memberships = db.prepare(`
    SELECT m.id, m.nursery_id, m.role, n.name as nursery_name
    FROM nursery_memberships m
    JOIN nurseries n ON n.id = m.nursery_id
    WHERE m.user_id = ? AND m.is_active = 1
  `).all(user.id) as Array<{
    id: string;
    nursery_id: string;
    role: 'admin' | 'teacher' | 'parent';
    nursery_name: string;
  }>;

  const firstMem = memberships[0];
  const token = generateToken({
    userId: user.id,
    activeNurseryId: firstMem?.nursery_id,
    activeRole: firstMem?.role,
  });

  res.cookie('hadanaty_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      isPlatformOwner: Boolean(user.is_platform_owner),
      activeMembership: firstMem
        ? {
            id: firstMem.id,
            nurseryId: firstMem.nursery_id,
            nurseryName: firstMem.nursery_name,
            role: firstMem.role,
          }
        : undefined,
      memberships: memberships.map((m) => ({
        id: m.id,
        nurseryId: m.nursery_id,
        nurseryName: m.nursery_name,
        role: m.role,
      })),
    },
  });
});

/**
 * Switch Active Nursery / Role
 */
authRouter.post('/switch-membership', requireAuth, (req: AuthenticatedRequest, res) => {
  const { nurseryId, role } = req.body;
  if (!req.user) return res.status(401).json({ error: 'غير مصرح' });

  // Verify the membership exists
  const membership = db.prepare(`
    SELECT m.id, m.nursery_id, m.role, n.name as nursery_name
    FROM nursery_memberships m
    JOIN nurseries n ON n.id = m.nursery_id
    WHERE m.user_id = ? AND m.nursery_id = ? AND m.role = ? AND m.is_active = 1
  `).get(req.user.id, nurseryId, role) as {
    id: string;
    nursery_id: string;
    role: 'admin' | 'teacher' | 'parent';
    nursery_name: string;
  } | undefined;

  if (!membership) {
    return res.status(403).json({ error: 'لا تمتلك صلاحية لهذا الدور في هذه الحضانة' });
  }

  const token = generateToken({
    userId: req.user.id,
    activeNurseryId: membership.nursery_id,
    activeRole: membership.role,
  });

  res.cookie('hadanaty_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    token,
    activeMembership: {
      id: membership.id,
      nurseryId: membership.nursery_id,
      nurseryName: membership.nursery_name,
      role: membership.role,
    },
  });
});

/**
 * Current User Session Info
 */
authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'غير مصرح' });

  const memberships = db.prepare(`
    SELECT m.id, m.nursery_id, m.role, n.name as nursery_name
    FROM nursery_memberships m
    JOIN nurseries n ON n.id = m.nursery_id
    WHERE m.user_id = ? AND m.is_active = 1
  `).all(req.user.id) as Array<{
    id: string;
    nursery_id: string;
    role: 'admin' | 'teacher' | 'parent';
    nursery_name: string;
  }>;

  res.json({
    user: {
      ...req.user,
      memberships: memberships.map((m) => ({
        id: m.id,
        nurseryId: m.nursery_id,
        nurseryName: m.nursery_name,
        role: m.role,
      })),
    },
  });
});

/**
 * Logout
 */
authRouter.post('/logout', (_req, res) => {
  res.clearCookie('hadanaty_token');
  res.json({ success: true });
});

/**
 * Demo Accounts list for development and testing (explicit opt-in, disabled in production)
 */
const DEMO_AUTH_ENABLED = process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEMO_LOGIN === 'true';

authRouter.get('/demo-accounts', (_req, res) => {
  if (!DEMO_AUTH_ENABLED) {
    return res.status(404).json({ error: 'المسار غير متاح' });
  }
  res.json({
    accounts: [
      {
        role: 'platform_owner',
        title: 'مدير المنصة (Platform Owner)',
        email: 'admin@hadanaty.eg',
        name: 'محمد جمال',
        nursery: 'لوحة إدارة المنصة والاشتراكات',
        description: 'إدارة الحضانات، باقات الاشتراك، تحصيل رسوم المنصة، وتحديد سعة الأطفال.',
      },
      {
        role: 'admin',
        title: 'مديرة الحضانة (Nursery Admin)',
        email: 'nujoom.admin@hadanaty.eg',
        name: 'أ. هالة منصور',
        nursery: 'حضانة النجوم الصغيرة',
        description: 'إدارة الفصول، الأطفال، رسوم أولياء الأمور، الإيصالات، والإعلانات.',
      },
      {
        role: 'teacher',
        title: 'معلمة فصل (Teacher)',
        email: 'nujoom.teacher@hadanaty.eg',
        name: 'أ. سارة أحمد',
        nursery: 'حضانة النجوم الصغيرة - فصل البراعم',
        description: 'تسجيل الحضور والانصراف، استلام الأطفال المصرح لهم، وكتابة التقارير اليومية.',
      },
      {
        role: 'parent',
        title: 'ولي أمر (Parent)',
        email: 'gasser.elsherif@hadanaty.eg',
        name: 'جاسر الشريف',
        nursery: 'حضانة النجوم الصغيرة - ولي أمر يوسف ولمار',
        description: 'متابعة يوميات الطفل، المصروفات والإيصالات، إشعارات الغياب، وتتبع الحافلة.',
      },
      {
        role: 'driver',
        title: 'السواق / المرافق (Driver)',
        email: 'nujoom.driver@hadanaty.eg',
        name: 'أ. محمود عبد الله',
        nursery: 'حضانة النجوم الصغيرة - رحلة النهاردة',
        description: 'بدء الرحلة، إرسال الموقع، وتسليم الأطفال لأولياء الأمور.',
      },
    ],
  });
});

/**
 * Quick switch to demo account (Development only, explicit opt-in)
 */
authRouter.post('/demo-login', (req, res) => {
  if (!DEMO_AUTH_ENABLED) {
    return res.status(404).json({ error: 'المسار غير متاح' });
  }
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'البريد الإلكتروني مطلوب' });

  const user = db.prepare(`
    SELECT id, email, full_name, phone, is_platform_owner
    FROM users
    WHERE LOWER(email) = LOWER(?)
  `).get(email) as {
    id: string;
    email: string;
    full_name: string;
    phone: string;
    is_platform_owner: number;
  } | undefined;

  if (!user) {
    return res.status(404).json({ error: 'الحساب التجريبي غير موجود' });
  }

  const memberships = db.prepare(`
    SELECT m.id, m.nursery_id, m.role, n.name as nursery_name
    FROM nursery_memberships m
    JOIN nurseries n ON n.id = m.nursery_id
    WHERE m.user_id = ? AND m.is_active = 1
  `).all(user.id) as Array<{
    id: string;
    nursery_id: string;
    role: 'admin' | 'teacher' | 'parent';
    nursery_name: string;
  }>;

  const firstMem = memberships[0];
  const token = generateToken({
    userId: user.id,
    activeNurseryId: firstMem?.nursery_id,
    activeRole: firstMem?.role,
  });

  res.cookie('hadanaty_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      isPlatformOwner: Boolean(user.is_platform_owner),
      activeMembership: firstMem
        ? {
            id: firstMem.id,
            nurseryId: firstMem.nursery_id,
            nurseryName: firstMem.nursery_name,
            role: firstMem.role,
          }
        : undefined,
      memberships: memberships.map((m) => ({
        id: m.id,
        nurseryId: m.nursery_id,
        nurseryName: m.nursery_name,
        role: m.role,
      })),
    },
  });
});
