// @ts-nocheck
// Not part of the Workers runtime: D1 is seeded from worker/schema.sql.
/**
 * حضانتي (Hadanaty) — demo seed
 *
 * Wipes data/hadanaty.db and rebuilds it with a full, realistic demo nursery so the
 * product can be shown to a nursery owner:
 *   - 1 demo nursery (حضانة النجوم الصغيرة) with 4 classrooms / 4 teachers
 *   - 50 children with parents (2 sibling pairs share a parent account)
 *   - 22 weekdays of attendance + daily reports ending today
 *   - invoices for the current and previous month, with payments, receipts and 2 reversals
 *   - announcements, absence notices and contact-change requests in several states
 *
 * Run:  npm run seed:demo      (or: npx tsx server/db/seedDemo.ts)
 *
 * Deterministic: the PRNG is seeded, so regenerating produces the same data (dates move
 * with today). Uses UTC date strings, matching how the app derives "today".
 */

import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------- reset the DB file
const DB_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DB_DIR, { recursive: true });
for (const f of ['hadanaty.db', 'hadanaty.db-wal', 'hadanaty.db-shm']) {
  const p = path.join(DB_DIR, f);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

// Imported after the files are gone so the module opens a fresh database.
const { db, initDatabase } = await import('./database');
const bcrypt = (await import('bcryptjs')).default;

initDatabase(); // base schema + the two small reference tenants (Amal, Zohour)

// ---------------------------------------------------------------- helpers
function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261206);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const chance = (p: number) => rnd() < p;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const TODAY = new Date();
const TODAY_ISO = isoDate(TODAY);
const NOW_ISO = new Date().toISOString();

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthKey = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const monthLabel = (d: Date) => `${AR_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** Sunday→Thursday are school days in Egypt (Friday & Saturday are the weekend). */
const schoolDays: Date[] = [];
for (let back = 29; back >= 0; back--) {
  const d = addDays(TODAY, -back);
  const wd = d.getUTCDay();
  if (wd === 5 || wd === 6) continue;
  schoolDays.push(d);
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

// ---------------------------------------------------------------- name pools
const BOYS = [
  { ar: 'يوسف', en: 'yousef' }, { ar: 'عمر', en: 'omar' }, { ar: 'علي', en: 'ali' },
  { ar: 'حمزة', en: 'hamza' }, { ar: 'مالك', en: 'malek' }, { ar: 'آدم', en: 'adam' },
  { ar: 'زياد', en: 'ziad' }, { ar: 'كريم', en: 'karim' }, { ar: 'مروان', en: 'marwan' },
  { ar: 'سيف', en: 'seif' }, { ar: 'طه', en: 'taha' }, { ar: 'أنس', en: 'anas' },
  { ar: 'بلال', en: 'bilal' }, { ar: 'مصطفى', en: 'mostafa' }, { ar: 'حسن', en: 'hassan' },
  { ar: 'حسين', en: 'hussein' }, { ar: 'إبراهيم', en: 'ibrahim' }, { ar: 'ياسين', en: 'yassin' },
  { ar: 'رامي', en: 'ramy' }, { ar: 'خالد', en: 'khaled' }, { ar: 'محمود', en: 'mahmoud' },
  { ar: 'عبد الله', en: 'abdullah' }, { ar: 'أحمد', en: 'ahmed' }, { ar: 'تيم', en: 'taim' },
  { ar: 'جاسر', en: 'gasser' },
];
const GIRLS = [
  { ar: 'مريم', en: 'maryam' }, { ar: 'فريدة', en: 'farida' }, { ar: 'ليلى', en: 'layla' },
  { ar: 'نور', en: 'nour' }, { ar: 'جنى', en: 'gana' }, { ar: 'سلمى', en: 'salma' },
  { ar: 'حبيبة', en: 'habiba' }, { ar: 'ملك', en: 'malak' }, { ar: 'رقية', en: 'rokaya' },
  { ar: 'ياسمين', en: 'yasmin' }, { ar: 'هدى', en: 'hoda' }, { ar: 'دينا', en: 'dina' },
  { ar: 'رنا', en: 'rana' }, { ar: 'مي', en: 'mai' }, { ar: 'سما', en: 'sama' },
  { ar: 'تالا', en: 'tala' }, { ar: 'ليا', en: 'lia' }, { ar: 'جودي', en: 'joudy' },
  { ar: 'أميرة', en: 'amira' }, { ar: 'نهى', en: 'noha' }, { ar: 'سارة', en: 'sara' },
  { ar: 'هالة', en: 'hala' }, { ar: 'شروق', en: 'shorouk' }, { ar: 'لمار', en: 'lamar' },
  { ar: 'ريتال', en: 'retal' },
];
const FAMILIES = [
  { ar: 'عبد الرحمن', en: 'abdelrahman' }, { ar: 'الشريف', en: 'elsherif' }, { ar: 'النجار', en: 'elnaggar' },
  { ar: 'السيد', en: 'elsayed' }, { ar: 'فتحي', en: 'fathy' }, { ar: 'عادل', en: 'adel' },
  { ar: 'شعبان', en: 'shaban' }, { ar: 'الجندي', en: 'elgendy' }, { ar: 'مرسي', en: 'morsy' },
  { ar: 'رشاد', en: 'rashad' }, { ar: 'عبد العزيز', en: 'abdelaziz' }, { ar: 'سليم', en: 'selim' },
  { ar: 'حجازي', en: 'hegazy' }, { ar: 'منصور', en: 'mansour' }, { ar: 'عثمان', en: 'othman' },
  { ar: 'بدوي', en: 'badawy' }, { ar: 'زكي', en: 'zaki' }, { ar: 'صابر', en: 'saber' },
  { ar: 'قنديل', en: 'kandil' }, { ar: 'لطفي', en: 'lotfy' },
];

const ALLERGIES = [
  'لا توجد حساسية معروفة', 'لا توجد حساسية معروفة', 'لا توجد حساسية معروفة',
  'حساسية من حليب البقر', 'حساسية من الفول السوداني', 'حساسية من بياض البيض',
  'حساسية من الفراولة', 'حساسية من المكسرات', 'حساسية من السمك والجمبري',
  'حساسية موسمية من الأتربة',
];
const MEDICAL = [
  'لا توجد ملاحظات طبية',
  'لا توجد ملاحظات طبية',
  'يحمل بخاخ ربو وقائي مع المعلمة',
  'يحتاج جلسة تنفس عند الإصابة بالبرد',
  'يتناول فيتامين د بعد الغداء (الجرعة مع الإدارة)',
  'ارتجاع بسيط، ينام على وسادة مرتفعة',
  'حساسية جلدية، كريم مرطب بعد الاستحمام',
  'نظارة طبية للنظر القريب',
];
const MEALS = [
  'تناول الإفطار كامل، والغداء (أرز وخضار مشكل) بنسبة 80%',
  'أكل الإفطار بنسبة 70%، ورفض الغداء في أول الأمر ثم أكمل نصف الطبق',
  'تناول وجبتي الإفطار والغداء بالكامل، وطلب إضافة خبز',
  'أكل الإفطار (جبن وخيار) كامل، والغداء (مكرونة بالبشاميل) بنسبة 60%',
  'تناول الإفطار كامل، والغداء (شوربة عدس وخضار) بنسبة 90%',
  'أكل الإفطار بنسبة 50%، والغداء (دجاج وأرز) بنسبة 75%، وشرب ماء كثير',
  'تناول الإفطار والغداء بالكامل، وأكل الفاكهة (موز وتفاح)',
  'رفض الإفطار في البداية، وأكل بعد ذلك نصف ساندوتش جبن، والغداء بنسبة 70%',
];
const ACTIVITIES_BABY = [
  'لعب حسي بالكرات الملونة والقماش الناعم',
  'استماع لأناشيد وأغاني الأطفال مع تحريك اليدين',
  'تمرين زحف على السجادة ومطاردة الألعاب',
  'وقت بطن (tummy time) وممارسة الجلوس بمساعدة',
  'لعب بمكعبات إسفنجية كبيرة وتدريب الإمساك',
];
const ACTIVITIES_MID = [
  'نشاط تلوين بالألوان المائية + تعلم أنشودة الحروف',
  'لعب حركي في الحديقة + لعبة الكراسي الموسيقية',
  'قراءة قصة «الأرنب الذكي» مع أسئلة عن الصور',
  'تشكيل بالصلصال الملون + تدريب على استخدام المقص',
  'نشاط العد بالأزرار الملونة ومطابقة الأشكال',
  'تركيب بازل الحيوانات + تسمية أصوات الحيوانات',
];
const ACTIVITIES_OLD = [
  'نشاط الحروف الهجائية (حرف الميم) وكتابته بالصلصال',
  'نشاط العد حتى ٢٠ + ترتيب الأرقام على السجادة',
  'قصة «النملة النشيطة» + رسم المشهد الذي أعجبه',
  'نشاط مهن وأدوار (طبيب/مهندس) + تمثيل بسيط',
  'تدريب على الاستقلالية: ترتيب الشنطة وارتداء الحذاء',
  'نشاط زراعة بذور في أكواب صغيرة ومتابعتها',
];
const MOODS: Array<'happy' | 'calm' | 'fussy' | 'tired'> = ['happy', 'happy', 'happy', 'calm', 'calm', 'fussy', 'tired'];

function individualNote(firstName: string, roomIdx: number, gender: 'male' | 'female', mood: string, nap: number): string {
  const g = (m: string, f: string) => (gender === 'male' ? m : f);

  const baby = [
    `${g('كان هادئاً', 'كانت هادئة')} اليوم، ونام ${nap} دقيقة بعد الغداء واستيقظ ${g('مبسوطاً', 'مبسوطة')}.`,
    `${firstName} ${g('ابتسم', 'ابتسمت')} كثيراً أثناء الأناشيد و${g('ردّد', 'ردّدت')} الإيقاع ${g('بيديه', 'بيديها')}.`,
    `${g('تعلّق', 'تعلّقت')} اليوم بالألعاب الناعمة و${g('أحب', 'أحبت')} اللعب ${g('منفرداً', 'منفردة')} أكثر من المعتاد.`,
    `أكل ببطء في الإفطار، وشرب ماء كافي، ولم ${g('يبكِ', 'تبكِ')} عند وقت النوم.`,
    `${firstName} ${g('بدأ', 'بدأت')} ${g('يحاول', 'تحاول')} الجلوس ${g('بمفرده', 'بمفردها')}، وسجلنا ${g('له', 'لها')} عدة محاولات ناجحة.`,
  ];
  const mid = [
    `${firstName} ${g('كان متفاعلاً', 'كانت متفاعلة')} جداً في النشاط الجماعي و${g('أظهر', 'أظهرت')} مهارة ممتازة في مشاركة الألعاب مع ${g('زملائه', 'زميلاتها')}.`,
    `${g('انتبه', 'انتبهت')} للنشاط لأكثر من ٢٠ دقيقة، و${g('طلب', 'طلبت')} من المعلمة أن ${g('يعيد', 'تعيد')} التلوين مرة ثانية.`,
    `${g('كان متعباً', 'كانت متعبة')} في أول اليوم، ثم ${g('تجاوب', 'تجاوبت')} بعد الإفطار و${g('شارك', 'شاركت')} في اللعب الحر بتحفظ.`,
    `${firstName} ${g('ساعد', 'ساعدت')} ${g('زميله', 'زميلتها')} في ترتيب المكعبات، و${g('يحتاج', 'تحتاج')} تشجيعاً إضافياً في وقت الجمع.`,
    `${g('ردّد', 'ردّدت')} أنشودة الحروف كاملة اليوم، و${g('أظهر', 'أظهرت')} تحسناً واضحاً في الإمساك بالقلم.`,
    `${g('رفض', 'رفضت')} الأكل في أول ١٠ دقائق، وبعد التشجيع ${g('أكمل', 'أكملت')} الطبق. نام ${nap} دقيقة.`,
    `${g('يومه', 'يومها')} كان هادئاً، ${g('لعب', 'لعبت')} بصلصال طويلاً، و${g('يحتاج', 'تحتاج')} متابعة تغيير الملابس بعد اللعب بالماء.`,
  ];
  const old = [
    `${firstName} ${g('أتقن', 'أتقنت')} كتابة حرف الميم ${g('بمفرده', 'بمفردها')}، و${g('كرّر', 'كرّرت')} النشاط ${g('باختياره', 'باختيارها')} ثلاث مرات.`,
    `${g('شارك', 'شاركت')} في تمثيل دور الطبيب بحماس، و${g('ضبط', 'ضبطت')} نبرة ${g('صوته', 'صوتها')} عند الحديث مع «المريض».`,
    `${g('يحتاج', 'تحتاج')} تدريباً على مسك المقص، لكن ${g('أبدى', 'أبدت')} صبراً في التلوين داخل الخطوط.`,
    `${firstName} ${g('عدّ', 'عدّت')} من ١ إلى ١٨ ثم ${g('توقف', 'توقفت')}، وسنكرر نشاط الأرقام غداً بطريقة مختلفة.`,
    `${g('ساعد', 'ساعدت')} في ترتيب الفصل قبل النشاط، و${g('أخذ', 'أخذت')} دور القائد في اللعبة الجماعية.`,
    `${g('كان', 'كانت')} ${g('فضولياً', 'فضولية')} اليوم: ${g('سأل', 'سألت')} عن البذور، و${g('شارك', 'شاركت')} في سقي الزرع مع ${g('زميله', 'زميلتها')}.`,
    `${g('تعب', 'تعبت')} في آخر النشاط الحركي، ونام ${nap} دقيقة، واستيقظ ${g('في مزاج هادئ', 'في مزاج هادئ')}.`,
  ];
  // a rough day reads like a rough day
  const low = [
    `${g('كان', 'كانت')} ${g('متضايقاً', 'متضايقة')} في أول اليوم، و${g('رفض', 'رفضت')} المشاركة في النشاط الجماعي، ثم ${g('تحسّن', 'تحسّنت')} بعد الغداء.`,
    `${g('نام', 'نامت')} قليلاً اليوم (${nap} دقيقة) و${g('كان', 'كانت')} ${g('متعباً', 'متعبة')} في آخر اليوم. نرجو تقديم موعد النوم الليلة.`,
    `${g('بكى', 'بكت')} عند وقت الجمع، و${g('احتاج', 'احتاجت')} حضن المعلمة، ثم ${g('هدأ', 'هدأت')} مع الموسيقى الهادئة.`,
    `${g('اشتكى', 'اشتكت')} من ${pick(['ألم بسيط في البطن', 'صداع خفيف', 'حكة في الجلد'])} بعد الغداء، و${g('شرب', 'شربت')} ماء و${g('استراح', 'استراحت')} ٢٠ دقيقة ثم ${g('عاد', 'عادت')} للنشاط.`,
  ];

  const pool = roomIdx === 0 ? baby : roomIdx === 3 ? old : mid;
  const useLow = (mood === 'fussy' || mood === 'tired') && chance(0.7);
  const base = useLow ? pick(low) : pick(pool);
  const tails = ['سنواصل نفس التدريب غداً.', 'نرجو متابعة الأمر في البيت.', 'تحسّن ملحوظ هذا الأسبوع.', 'تم إرسال صورة النشاط لولي الأمر.', 'سنقيس الوزن والطول آخر الأسبوع.'];
  return chance(0.3) ? `${base} ${pick(tails)}` : base;
}

// ---------------------------------------------------------------- demo nursery
const NURSERY = 'nursery-nujoom';
const ADMIN = { id: 'user-nujoom-admin', email: 'nujoom.admin@hadanaty.eg', name: 'أ. هالة منصور', phone: '01001234567' };
const TEACHER_DEMO = { id: 'user-nujoom-teacher', email: 'nujoom.teacher@hadanaty.eg', name: 'أ. سارة أحمد', phone: '01022223333' };
const TEACHERS = [
  TEACHER_DEMO,
  { id: 'user-nujoom-teacher-2', email: 'nujoom.teacher2@hadanaty.eg', name: 'أ. مريم يوسف', phone: '01066667777' },
  { id: 'user-nujoom-teacher-3', email: 'nujoom.teacher3@hadanaty.eg', name: 'أ. نهى سليم', phone: '01144445555' },
  { id: 'user-nujoom-teacher-4', email: 'nujoom.teacher4@hadanaty.eg', name: 'أ. دعاء فتحي', phone: '01233334444' },
];

const CLASSROOMS = [
  { id: 'room-nujoom-1', name: 'فصل الفراشات (رضع)', capacity: 12, minAge: 6, maxAge: 18, count: 9, fee: 3200 },
  { id: 'room-nujoom-2', name: 'فصل البراعم (النجوم)', capacity: 15, minAge: 18, maxAge: 30, count: 14, fee: 2800 },
  { id: 'room-nujoom-3', name: 'فصل الحضانة (الأمل)', capacity: 15, minAge: 30, maxAge: 42, count: 14, fee: 2600 },
  { id: 'room-nujoom-4', name: 'فصل التمهيدي (المستقبل)', capacity: 15, minAge: 42, maxAge: 60, count: 13, fee: 2500 },
];

const HOME_STREETS = [
  'شارع الميرغني، مصر الجديدة', 'شارع بغداد، مصر الجديدة', 'شارع الحجاز، مصر الجديدة',
  'شارع النصر، مدينة نصر', 'شارع عباس العقاد، مدينة نصر', 'شارع مصطفى النحاس، مدينة نصر',
  'شارع الخليفة المأمون، مصر الجديدة', 'شارع الثورة، مصر الجديدة', 'شارع الأهرام، المطرية',
  'شارع ترعة الجبل، مصر الجديدة',
];

const PASS = bcrypt.hashSync('Password123!', 10);

// ---------------------------------------------------------------- inserts
db.exec('BEGIN');

db.prepare(`INSERT INTO nurseries (id, name, subdomain, phone, address, city, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`)
  .run(NURSERY, 'حضانة النجوم الصغيرة', 'nujoom', '0226854310', '١٢ شارع الميرغني، مصر الجديدة', 'القاهرة', NOW_ISO);

db.prepare(`INSERT INTO nursery_subscriptions (id, nursery_id, plan_id, status, start_date, current_period_end, created_at)
            VALUES (?, ?, 'plan-pro', 'active', ?, ?, ?)`)
  .run('sub-nujoom', NURSERY, isoDate(addDays(TODAY, -92)), isoDate(addDays(TODAY, 30)), NOW_ISO);

db.prepare(`INSERT INTO subscription_payments (id, nursery_id, amount_piastres, payment_date, payment_method, reference_no, notes, created_by_user_id, created_at)
            VALUES (?, ?, ?, ?, 'instapay', ?, ?, ?, ?)`)
  .run('subpay-nujoom-1', NURSERY, 380000, isoDate(addDays(TODAY, -92)), 'SUB-NUJOOM-202609', 'اشتراك ٣ شهور على باقة Pro', 'user-platform-owner', NOW_ISO);

const insertUser = db.prepare(`INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at)
                               VALUES (?, ?, ?, ?, ?, 0, ?)`);
const insertMember = db.prepare(`INSERT INTO nursery_memberships (id, user_id, nursery_id, role, is_active, created_at)
                                 VALUES (?, ?, ?, ?, 1, ?)`);

insertUser.run(ADMIN.id, ADMIN.email, PASS, ADMIN.name, ADMIN.phone, NOW_ISO);
insertMember.run('mem-nujoom-admin', ADMIN.id, NURSERY, 'admin', NOW_ISO);

TEACHERS.forEach((t, i) => {
  insertUser.run(t.id, t.email, PASS, t.name, t.phone, NOW_ISO);
  insertMember.run(`mem-nujoom-teacher-${i + 1}`, t.id, NURSERY, 'teacher', NOW_ISO);
});

const insertRoom = db.prepare(`INSERT INTO classrooms (id, nursery_id, name, capacity, min_age_months, max_age_months, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?)`);
CLASSROOMS.forEach((c) => insertRoom.run(c.id, NURSERY, c.name, c.capacity, c.minAge, c.maxAge, NOW_ISO));

const DRIVER = { id: 'user-nujoom-driver', email: 'nujoom.driver@hadanaty.eg', name: 'أ. محمود عبد الله', phone: '01099887766' };
insertUser.run(DRIVER.id, DRIVER.email, PASS, DRIVER.name, DRIVER.phone, NOW_ISO);
insertMember.run('mem-nujoom-driver', DRIVER.id, NURSERY, 'driver', NOW_ISO);

const insertAssign = db.prepare(`INSERT INTO teacher_classroom_assignments (id, nursery_id, teacher_user_id, classroom_id, assigned_at)
                                  VALUES (?, ?, ?, ?, ?)`);
// the demo teacher takes فصل البراعم (the busiest room) so her attendance sheet looks full
const ROOM_TEACHER = [TEACHERS[1], TEACHERS[0], TEACHERS[2], TEACHERS[3]];
CLASSROOMS.forEach((c, i) => insertAssign.run(`assign-nujoom-${i + 1}`, NURSERY, ROOM_TEACHER[i].id, c.id, NOW_ISO));

// ------------------------------------------------ children + parents
interface ChildSpec {
  id: string; first: string; last: string; gender: 'male' | 'female';
  dob: string; roomIdx: number; enrollment: string; allergies: string; medical: string;
  emergencyName: string; emergencyPhone: string;
  parentKey: number; relation: 'father' | 'mother';
}
interface ParentSpec {
  key: number; id: string; name: string; email: string; phone: string; relation: 'father' | 'mother';
}

const children: ChildSpec[] = [];
const parents: ParentSpec[] = [];
const usedEmails = new Set<string>();
let phoneSeq = 0;
const nextPhone = () => `${pick(['010', '011', '012', '015'])}${String(10000000 + phoneSeq++ * 1379).slice(0, 8)}`;

function makeParent(key: number, fatherFirst: { ar: string; en: string }, family: { ar: string; en: string }, relation: 'father' | 'mother'): ParentSpec {
  const motherFirst = pick(GIRLS);
  const first = relation === 'father' ? fatherFirst : motherFirst;
  let email = `${first.en}.${family.en}@hadanaty.eg`;
  let n = 2;
  while (usedEmails.has(email)) email = `${first.en}.${family.en}${n++}@hadanaty.eg`;
  usedEmails.add(email);
  return { key, id: `user-nujoom-parent-${key}`, name: `${first.ar} ${family.ar}`, email, phone: nextPhone(), relation };
}

let childSeq = 0;
let parentSeq = 0;
let childIndex = 0;

for (let roomIdx = 0; roomIdx < CLASSROOMS.length; roomIdx++) {
  const room = CLASSROOMS[roomIdx];
  for (let k = 0; k < room.count; k++, childIndex++) {
    const gender: 'male' | 'female' = chance(0.52) ? 'male' : 'female';
    const first = gender === 'male' ? pick(BOYS) : pick(GIRLS);

    // sibling pairs: children 9&10 and 30&31 share a family and a parent account
    const isSiblingOfPrev = childIndex === 10 || childIndex === 31;
    const family = isSiblingOfPrev
      ? FAMILIES.find((f) => f.en === (childIndex === 10 ? 'elsherif' : 'othman'))!
      : childIndex === 9 ? FAMILIES.find((f) => f.en === 'elsherif')!
        : childIndex === 30 ? FAMILIES.find((f) => f.en === 'othman')!
          : pick(FAMILIES);

    let parentKey: number;
    let relation: 'father' | 'mother';
    if (isSiblingOfPrev) {
      const prev = children[childIndex - 1];
      parentKey = prev.parentKey;
      relation = prev.relation;
    } else {
      parentKey = parentSeq++;
      relation = chance(0.62) ? 'father' : 'mother';
      parents.push(makeParent(parentKey, pick(BOYS), family, relation));
    }
    const parent = parents.find((p) => p.key === parentKey)!;

    // age inside the classroom's band
    const ageMonths = room.minAge + rnd() * (room.maxAge - room.minAge - 0.5);
    const dob = new Date(TODAY.getTime() - ageMonths * 30.44 * 86400000);

    children.push({
      id: `child-nujoom-${++childSeq}`,
      first: first.ar,
      last: family.ar,
      gender,
      dob: isoDate(dob),
      roomIdx,
      enrollment: isoDate(addDays(TODAY, -int(45, 280))),
      allergies: pick(ALLERGIES),
      medical: pick(MEDICAL),
      emergencyName: parent.name,
      emergencyPhone: parent.phone,
      parentKey,
      relation,
    });
  }
}

const insertChild = db.prepare(`INSERT INTO children
  (id, nursery_id, classroom_id, first_name, last_name, date_of_birth, gender, enrollment_date, status,
   allergies, medical_notes, emergency_contact_phone, emergency_contact_name, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`);

const insertParent = db.prepare(`INSERT INTO users (id, email, password_hash, full_name, phone, is_platform_owner, created_at)
                                  VALUES (?, ?, ?, ?, ?, 0, ?)`);
const insertLink = db.prepare(`INSERT INTO parent_child_links (id, nursery_id, parent_user_id, child_id, relationship, created_at)
                               VALUES (?, ?, ?, ?, ?, ?)`);
const insertPickup = db.prepare(`INSERT INTO authorized_pickups (id, child_id, nursery_id, name, relationship, phone, national_id, is_primary, created_at)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);

for (const p of parents) {
  insertParent.run(p.id, p.email, PASS, p.name, p.phone, NOW_ISO);
  insertMember.run(`mem-${p.id}`, p.id, NURSERY, 'parent', NOW_ISO);
}

const nationalId = (seq: number) => `2${int(85, 95)}${pad(int(1, 12))}${pad(int(1, 28))}01${String(10000 + seq).slice(0, 5)}`;

children.forEach((c, i) => {
  insertChild.run(c.id, NURSERY, CLASSROOMS[c.roomIdx].id, c.first, c.last, c.dob, c.gender, c.enrollment,
    c.allergies, c.medical, c.emergencyPhone, `${c.emergencyName} (${c.relation === 'father' ? 'الأب' : 'الأم'})`, NOW_ISO);

  // saved home location, 1–3 km around the nursery in Heliopolis / Nasr City
  const homeLat = Number((30.0876 + Math.sin(i * 1.7) * 0.022).toFixed(5));
  const homeLng = Number((31.3342 + Math.cos(i * 2.3) * 0.026).toFixed(5));
  const homeLabel = `${int(1, 60)} ${HOME_STREETS[i % HOME_STREETS.length]}`;
  db.prepare('UPDATE children SET home_lat = ?, home_lng = ?, home_label = ? WHERE id = ?')
    .run(homeLat, homeLng, homeLabel, c.id);

  const parent = parents.find((p) => p.key === c.parentKey)!;
  insertLink.run(`link-${c.id}`, NURSERY, parent.id, c.id, c.relation, NOW_ISO);

  const father = parents.find((p) => p.key === c.parentKey && p.relation === 'father') || parent;
  const mother = parents.find((p) => p.key === c.parentKey && p.relation === 'mother') || parent;
  const primaryName = c.relation === 'father' ? father.name : mother.name;
  const secondaryName = c.relation === 'father' ? mother.name : father.name;

  insertPickup.run(`pickup-${c.id}-1`, c.id, NURSERY, primaryName, c.relation === 'father' ? 'الأب' : 'الأم', parent.phone, nationalId(i * 3 + 1), 1, NOW_ISO);
  insertPickup.run(`pickup-${c.id}-2`, c.id, NURSERY, secondaryName, c.relation === 'father' ? 'الأم' : 'الأب', nextPhone(), nationalId(i * 3 + 2), 0, NOW_ISO);
  if (chance(0.7)) {
    insertPickup.run(`pickup-${c.id}-3`, c.id, NURSERY, `${pick(GIRLS).ar} ${c.last}`, 'الجدة', nextPhone(), nationalId(i * 3 + 3), 0, NOW_ISO);
  }
});

// ------------------------------------------------ attendance + daily reports
const insertAttendance = db.prepare(`INSERT INTO attendance_records
  (id, nursery_id, child_id, classroom_id, date, status, check_in_time, check_out_time, pickup_person_name, checked_out_by_user_id, notes, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const insertReport = db.prepare(`INSERT INTO daily_reports
  (id, nursery_id, child_id, classroom_id, date, mood, meals_summary, nap_minutes, activities_summary, individual_notes, teacher_user_id, published_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

let attendanceRows = 0;
let reportRows = 0;

children.forEach((c, ci) => {
  const room = CLASSROOMS[c.roomIdx];
  const teacher = ROOM_TEACHER[c.roomIdx];
  const pickupsForChild = await db.prepare('SELECT name FROM authorized_pickups WHERE child_id = ? ORDER BY is_primary DESC').all(c.id) as Array<{ name: string }>;

  schoolDays.forEach((day, di) => {
    const date = isoDate(day);
    const isToday = date === TODAY_ISO;

    // a child has an occasional longer absence
    const longAbsence = ci % 17 === 0 && di >= 3 && di <= 5;
    const roll = rnd();
    let status: 'present' | 'absent' | 'excused';
    if (longAbsence) status = 'excused';
    else if (roll < 0.86) status = 'present';
    else if (roll < 0.94) status = 'absent';
    else status = 'excused';

    if (status !== 'present') {
      insertAttendance.run(`att-${c.id}-${date}`, NURSERY, c.id, room.id, date, status, null, null, null, null,
        status === 'excused' ? pick(['إشعار غياب مسبق من ولي الأمر', 'ظرف عائلي، تم إبلاغ الإدارة', 'موعد طبي']) : null, NOW_ISO);
      attendanceRows++;
      return;
    }

    const checkIn = int(7 * 60 + 40, 9 * 60 + 10);
    // today: some children are still at the nursery
    const checkedOut = !isToday || ci % 5 < 2;
    const checkOut = checkedOut ? int(13 * 60 + 30, 16 * 60 + 15) : null;
    const collector = checkOut ? pick(pickupsForChild).name : null;

    insertAttendance.run(`att-${c.id}-${date}`, NURSERY, c.id, room.id, date, 'present', hhmm(checkIn),
      checkOut ? hhmm(checkOut) : null, collector, checkOut ? teacher.id : null,
      chance(0.12) ? pick(['وصل متأخراً بسبب الزحام', 'انصراف مبكر بموافقة الإدارة', 'استلمه الجد', 'جاء بعد جلسة العلاج الطبيعي']) : null,
      NOW_ISO);
    attendanceRows++;

    const nap = c.roomIdx === 0 ? int(80, 130) : c.roomIdx === 3 ? int(0, 50) : int(40, 90);
    const activityPool = c.roomIdx === 0 ? ACTIVITIES_BABY : c.roomIdx === 3 ? ACTIVITIES_OLD : ACTIVITIES_MID;

    const mood = pick(MOODS);
    insertReport.run(`rep-${c.id}-${date}`, NURSERY, c.id, room.id, date, mood, pick(MEALS), nap,
      pick(activityPool), individualNote(c.first, c.roomIdx, c.gender, mood, nap), teacher.id,
      new Date(day.getTime() + 13 * 3600000).toISOString());
    reportRows++;
  });
});

// ------------------------------------------------ invoices + payments
const insertInvoice = db.prepare(`INSERT INTO child_fee_invoices
  (id, nursery_id, child_id, invoice_number, title, amount_piastres, due_date, status, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const insertPayment = db.prepare(`INSERT INTO child_fee_payments
  (id, nursery_id, invoice_id, receipt_number, amount_piastres, payment_date, payment_method, reference_no, recorded_by_user_id, is_reversal, reversal_reason, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

const thisMonth = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth(), 1));
const prevMonth = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth() - 1, 1));
const monthCounters: Record<string, number> = {};
const receiptCounters: Record<string, number> = {};

function nextInvoiceNo(d: Date) {
  const k = monthKey(d);
  monthCounters[k] = (monthCounters[k] || 0) + 1;
  return `INV-${k}-${String(monthCounters[k]).padStart(4, '0')}`;
}
function nextReceiptNo(d: Date) {
  const k = monthKey(d);
  receiptCounters[k] = (receiptCounters[k] || 0) + 1;
  return `REC-${k}-${String(receiptCounters[k]).padStart(4, '0')}`;
}
const METHODS = ['cash', 'instapay', 'wallet'];

// Continue the existing sequences (the base seed already used a couple of numbers).
for (const m of [prevMonth, thisMonth]) {
  const k = monthKey(m);
  const receipts = (await db.prepare('SELECT COUNT(*) AS c FROM child_fee_payments WHERE receipt_number LIKE ?').get(`REC-${k}-%`) as { c: number }).c;
  const invoices = (await db.prepare('SELECT COUNT(*) AS c FROM child_fee_invoices WHERE invoice_number LIKE ?').get(`INV-${k}-%`) as { c: number }).c;
  receiptCounters[k] = receipts;
  monthCounters[k] = invoices;
}

let invoiceRows = 0;
let paymentRows = 0;

children.forEach((c, ci) => {
  const room = CLASSROOMS[c.roomIdx];
  const parent = parents.find((p) => p.key === c.parentKey)!;

  [prevMonth, thisMonth].forEach((m, mi) => {
    const total = room.fee * 100 + (chance(0.15) ? int(150, 400) * 100 : 0);
    const dueDate = isoDate(new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), 10)));
    const invoiceId = `inv-${c.id}-${monthKey(m)}`;
    const invoiceNo = nextInvoiceNo(m);
    const title = `مصروفات شهر ${monthLabel(m)}${total > room.fee * 100 ? ' (شاملة نشاط إضافي)' : ' (شاملة الوجبات والأنشطة)'}`;

    // previous month: mostly settled. current month: mixed, because it is still being collected.
    const roll = rnd();
    let paid = 0;
    if (mi === 0) {
      if (roll < 0.7) paid = total;
      else if (roll < 0.9) paid = Math.floor(total * (0.3 + rnd() * 0.4) / 100) * 100;
    } else {
      if (roll < 0.3) paid = total;
      else if (roll < 0.55) paid = Math.floor(total * (0.25 + rnd() * 0.5) / 100) * 100;
    }

    const status = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    insertInvoice.run(invoiceId, NURSERY, c.id, invoiceNo, title, total, dueDate, status,
      new Date(m.getTime() + 2 * 86400000).toISOString());
    invoiceRows++;

    if (paid > 0) {
      const payDate = isoDate(addDays(m, int(1, mi === 0 ? 26 : Math.max(1, TODAY.getUTCDate() - 1))));
      const method = pick(METHODS);
      insertPayment.run(`pay-${invoiceId}`, NURSERY, invoiceId, nextReceiptNo(m), paid, payDate, method,
        method === 'instapay' ? `INSTA-${int(1000000, 9999999)}` : method === 'wallet' ? `WALL-${int(100000, 999999)}` : `CASH-${String(int(1, 999)).padStart(3, '0')}`,
        ADMIN.id, 0, null, new Date(new Date(payDate).getTime() + 10 * 3600000).toISOString());
      paymentRows++;
    }
  });
});

// two reversals: a payment taken twice by mistake, corrected the same day
const reversalTargets = [
  { invoice: `inv-child-nujoom-11-${monthKey(prevMonth)}`, reason: 'الدفعة سُجلت مرتين بالخطأ، تم عكس الزيادة' },
  { invoice: `inv-child-nujoom-24-${monthKey(prevMonth)}`, reason: 'ولي الأمر دفع نقداً بعد تحويل انستاباي، تم إلغاء التحويل' },
];
for (const [i, t] of reversalTargets.entries()) {
  const original = await db.prepare('SELECT * FROM child_fee_payments WHERE invoice_id = ? AND is_reversal = 0').get(t.invoice) as any;
  if (!original) continue;
  insertPayment.run(`rev-${i}`, NURSERY, t.invoice, `REV-${monthKey(prevMonth)}-${String(100 + i)}`, original.amount_piastres,
    original.payment_date, original.payment_method, original.receipt_number, ADMIN.id, 1, t.reason,
    new Date(new Date(original.payment_date).getTime() + 3600000).toISOString());
  paymentRows++;
  await db.prepare('UPDATE child_fee_invoices SET status = ? WHERE id = ?').run('unpaid', t.invoice);
}

// ------------------------------------------------ announcements
const insertAnn = db.prepare(`INSERT INTO announcements (id, nursery_id, classroom_id, title, content, author_user_id, created_at)
                              VALUES (?, ?, ?, ?, ?, ?, ?)`);
const announcements = [
  { id: 'ann-nujoom-1', room: null, by: ADMIN.id, title: 'موعد رحلة حديقة الحيوان', content: 'الرحلة يوم الخميس القادم الساعة ٨ صباحاً. مطلوب موافقة مكتوبة من ولي الأمر، وشنطة صغيرة فيها ساندوتش ومياه وقبعة. العودة ٢ ظهراً إن شاء الله.' },
  { id: 'ann-nujoom-2', room: null, by: ADMIN.id, title: 'تجديد المصروفات الشهرية', content: 'نرجو سداد مصروفات الشهر قبل يوم ١٠. يمكن الدفع نقداً في الاستقبال أو تحويل انستاباي على رقم الحضانة، والإيصال بيوصل لولي الأمر على حسابه في النظام.' },
  { id: 'ann-nujoom-3', room: 'room-nujoom-1', by: TEACHERS[0].id, title: 'ملابس إضافية لفصل الرضع', content: 'نرجو إرسال طقم ملابس إضافي و(٢) حفاضة يومياً داخل شنطة الطفل، لأننا بنغيّر الملابس بعد اللعب بالمياه.' },
  { id: 'ann-nujoom-4', room: 'room-nujoom-2', by: TEACHERS[1].id, title: 'يوم المهن والألوان', content: 'غداً يوم المهن لفصل البراعم. يرجى إرسال زي مهنة بسيط (طبيب، مهندس، رجل إطفاء) وملابس مريحة للأنشطة الحركية.' },
  { id: 'ann-nujoom-5', room: null, by: ADMIN.id, title: 'إجازة عيد الثورة', content: 'الحضانة مغلقة يوم ٢٣ يوليو. نتمنى لكم إجازة سعيدة، ونستقبل الأطفال كالمعتاد في اليوم التالي.' },
];
for (const a of announcements) insertAnn.run(a.id, NURSERY, a.room, a.title, a.content, a.by, NOW_ISO);

const insertRead = db.prepare(`INSERT OR IGNORE INTO announcement_reads (id, announcement_id, user_id, read_at) VALUES (?, ?, ?, ?)`);
parents.slice(0, 20).forEach((p, i) => {
  announcements.slice(0, 3).forEach((a, j) => {
    if ((i + j) % 3 !== 0) insertRead.run(`read-${p.id}-${a.id}`, a.id, p.id, NOW_ISO);
  });
});

// ------------------------------------------------ parent requests
const insertAbsence = db.prepare(`INSERT INTO absence_notices (id, nursery_id, child_id, parent_user_id, start_date, end_date, reason, status, created_at)
                                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const absenceSeeds = [
  { child: 'child-nujoom-2', start: -6, end: -5, reason: 'حرارة وبرد، الدكتور طلب راحة يومين', status: 'acknowledged' },
  { child: 'child-nujoom-14', start: -3, end: -3, reason: 'موعد تطعيم', status: 'acknowledged' },
  { child: 'child-nujoom-27', start: 2, end: 4, reason: 'سفر العائلة للأسكندرية', status: 'submitted' },
  { child: 'child-nujoom-33', start: 5, end: 5, reason: 'حفل ختان ابن خالته', status: 'submitted' },
  { child: 'child-nujoom-41', start: 1, end: 2, reason: 'إسهال بسيط، نرجو المتابعة', status: 'submitted' },
  { child: 'child-nujoom-46', start: -12, end: -10, reason: 'إجازة العائلة', status: 'acknowledged' },
];
for (const [i, a] of absenceSeeds.entries()) {
  const child = children.find((c) => c.id === a.child)!;
  const parent = parents.find((p) => p.key === child.parentKey)!;
  insertAbsence.run(`abs-nujoom-${i + 1}`, NURSERY, a.child, parent.id,
    isoDate(addDays(TODAY, a.start)), isoDate(addDays(TODAY, a.end)), a.reason, a.status,
    new Date(addDays(TODAY, a.start - 1).getTime() + 9 * 3600000).toISOString());
}

const insertCcr = db.prepare(`INSERT INTO contact_change_requests (id, nursery_id, child_id, parent_user_id, requested_data_json, status, reviewed_by_user_id, review_notes, created_at)
                              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const ccrSeeds = [
  { child: 'child-nujoom-4', name: 'محمود السيد', phone: '01099887766', notes: 'غيرنا رقم الموبايل', status: 'pending', reviewer: null, review: null },
  { child: 'child-nujoom-18', name: 'نهى منصور', phone: '01155667788', notes: 'رقم الطوارئ القديم اتلغى', status: 'pending', reviewer: null, review: null },
  { child: 'child-nujoom-29', name: 'خالد حجازي', phone: '01233445566', notes: 'إضافة رقم الأب الجديد', status: 'approved', reviewer: ADMIN.id, review: 'تم التأكد من الرقم بالاتصال' },
  { child: 'child-nujoom-38', name: 'سارة بدوي', phone: '01011223344', notes: 'تغيير جهة الاتصال', status: 'rejected', reviewer: ADMIN.id, review: 'الطلب مكرر، والبيانات الحالية صحيحة' },
];
for (const [i, r] of ccrSeeds.entries()) {
  const child = children.find((c) => c.id === r.child)!;
  const parent = parents.find((p) => p.key === child.parentKey)!;
  insertCcr.run(`ccr-nujoom-${i + 1}`, NURSERY, r.child, parent.id,
    JSON.stringify({ emergencyContactName: r.name, emergencyContactPhone: r.phone, notes: r.notes }),
    r.status, r.reviewer, r.review, new Date(addDays(TODAY, -(i + 2)).getTime() + 11 * 3600000).toISOString());
}

// ------------------------------------------------ audit trail sample
const insertAudit = db.prepare(`INSERT INTO audit_logs (id, nursery_id, user_id, action, entity_type, entity_id, details_json, created_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
const auditSeeds = [
  [ADMIN.id, 'CREATE_INVOICE', 'child_fee_invoice', 'inv-child-nujoom-9-' + monthKey(thisMonth), { count: 50 }],
  [ADMIN.id, 'RECORD_PAYMENT', 'child_fee_payment', 'pay-inv-child-nujoom-9-' + monthKey(thisMonth), { amountPiastres: 280000 }],
  [TEACHERS[0].id, 'PUBLISH_DAILY_REPORT', 'daily_report', 'rep-child-nujoom-1-' + TODAY_ISO, { childId: 'child-nujoom-1' }],
  [TEACHERS[1].id, 'PUBLISH_ANNOUNCEMENT', 'announcement', 'ann-nujoom-4', { title: 'يوم المهن والألوان' }],
  [ADMIN.id, 'REVIEW_CONTACT_CHANGE_APPROVE', 'contact_change_request', 'ccr-nujoom-3', { childId: 'child-nujoom-29' }],
];
auditSeeds.forEach((a, i) => insertAudit.run(`audit-nujoom-${i + 1}`, NURSERY, a[0] as string, a[1] as string, a[2] as string, a[3] as string,
  JSON.stringify(a[4]), new Date(addDays(TODAY, -i).getTime() + 12 * 3600000).toISOString()));

// ------------------------------------------------ live trip tracking (demo data)
const insertTrip = db.prepare(`INSERT INTO trips (id, nursery_id, driver_user_id, vehicle_label, status, direction, started_at, ended_at, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const insertTripChild = db.prepare(`INSERT INTO trip_children (id, nursery_id, trip_id, child_id, home_lat, home_lng, home_label)
                                    SELECT ?, ?, ?, ?, home_lat, home_lng, home_label FROM children WHERE id = ?`);
const insertPosition = db.prepare(`INSERT INTO trip_positions (id, nursery_id, trip_id, lat, lng, recorded_at, source)
                                   VALUES (?, ?, ?, ?, ?, ?, ?)`);

const tripDemoChild = children[9]; // يوسف الشريف — the demo parent's child
const eveningKids = [tripDemoChild, children[10], children[11]];
const morningKids = [children[12], children[13], children[14], children[15]];

// morning run: already finished today, with a short trail
const morningStart = new Date(TODAY.getTime());
morningStart.setUTCHours(5, 15, 0, 0); // 07:15 Cairo
const morningEnd = new Date(morningStart.getTime() + 32 * 60000);
insertTrip.run('trip-nujoom-morning', NURSERY, DRIVER.id, 'حافلة رقم ١ (تويوتا هايس)', 'arrived', 'to_nursery',
  morningStart.toISOString(), morningEnd.toISOString(), new Date(morningStart.getTime() - 600000).toISOString());
morningKids.forEach((k, i) => insertTripChild.run(`tc-morning-${i}`, NURSERY, 'trip-nujoom-morning', k.id, k.id));
for (let i = 0; i < 8; i++) {
  const home = await db.prepare('SELECT home_lat, home_lng FROM children WHERE id = ?').get(morningKids[0].id) as { home_lat: number; home_lng: number };
  const lat = home.home_lat + (0.021 * (1 - i / 8));
  const lng = home.home_lng - (0.018 * (1 - i / 8));
  insertPosition.run(`pos-morning-${i}`, NURSERY, 'trip-nujoom-morning', lat, lng,
    new Date(morningStart.getTime() + i * 4 * 60000).toISOString(), 'demo');
}

// evening run: the one the demo starts (no positions yet, status not_started)
insertTrip.run('trip-nujoom-evening', NURSERY, DRIVER.id, 'حافلة رقم ١ (تويوتا هايس)', 'not_started', 'to_home',
  null, null, new Date(TODAY.getTime()).toISOString());
eveningKids.forEach((k, i) => insertTripChild.run(`tc-evening-${i}`, NURSERY, 'trip-nujoom-evening', k.id, k.id));

// second bus, waiting
insertTrip.run('trip-nujoom-bus2', NURSERY, TEACHERS[2].id, 'حافلة رقم ٢ (كيا)', 'not_started', 'to_home',
  null, null, new Date(TODAY.getTime() + 60000).toISOString());
[children[24], children[25], children[26], children[27]].forEach((k, i) =>
  insertTripChild.run(`tc-bus2-${i}`, NURSERY, 'trip-nujoom-bus2', k.id, k.id));

db.exec('COMMIT');
db.exec('PRAGMA wal_checkpoint(TRUNCATE);');

// ---------------------------------------------------------------- summary
const count = async (t: string) => (await db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number }).c;
const demoChild = children[9];
const demoParent = parents.find((p) => p.key === demoChild.parentKey)!;

console.log('\n=== demo seed ready ===');
console.log('nursery:', 'حضانة النجوم الصغيرة', '(', NURSERY, ')');
console.log('rows:', {
  users: count('users'), nurseries: count('nurseries'), memberships: count('nursery_memberships'),
  classrooms: count('classrooms'), children: count('children'), parent_links: count('parent_child_links'),
  pickups: count('authorized_pickups'), attendance: count('attendance_records'), reports: count('daily_reports'),
  invoices: count('child_fee_invoices'), payments: count('child_fee_payments'),
  announcements: count('announcements'), absence_notices: count('absence_notices'),
  contact_change_requests: count('contact_change_requests'), audit_logs: count('audit_logs'),
});
console.log('school days seeded:', schoolDays.length, `(${isoDate(schoolDays[0])} → ${TODAY_ISO})`);
console.log('demo logins (password Password123!):');
console.log('  admin  :', ADMIN.email);
console.log('  teacher:', TEACHER_DEMO.email, '(classroom: فصل البراعم)');
console.log('  parent :', demoParent.email, '→', demoChild.first, demoChild.last);
console.log('  driver :', DRIVER.email, '(escort, trip-nujoom-evening)');
console.log('done.');
