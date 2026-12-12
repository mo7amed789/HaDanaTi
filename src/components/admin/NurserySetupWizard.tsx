import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Building2, Check, Plus, Trash2, Users, UserPlus, Sparkles } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { BrandLogo } from '../common/Brand';
import { completeNurserySetup } from '../../utils/onboarding';
import { displayStaffEmail } from '../../utils/format';
import {
  isValidEmail,
  normalizeEmail,
  validateEgyptMobileField,
  validateEgyptPhoneField,
  validateIntRange,
  validatePasswordStrength,
  validateTextField,
} from '../../utils/validation';

interface SetupDetails {
  nursery: { name: string; phone?: string; address?: string; city?: string };
  settings?: {
    monthly_child_fee_piastres: number;
    proration_enabled: number;
    invoice_due_day: number;
    workdays: number[];
    holidays: string[];
    attendance_start_time: string;
    attendance_end_time: string;
  };
}

interface StaffRow {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: number;
}

interface ClassroomRow {
  id: string;
  name: string;
  capacity: number;
  min_age_months: number;
  max_age_months: number;
  enrolled_children_count: number;
  assigned_teachers?: string | null;
}

const WEEKDAYS: [string, number][] = [['الأحد', 0], ['الإثنين', 1], ['الثلاثاء', 2], ['الأربعاء', 3], ['الخميس', 4], ['الجمعة', 5], ['السبت', 6]];
const STEP_LABELS = ['بيانات الحضانة', 'الفصول الدراسية', 'فريق العمل'];
const ROLE_AR: Record<string, string> = { admin: 'مدير', teacher: 'معلمة', driver: 'سائق', parent: 'ولي أمر' };

/** The API may return a wrapper object or a plain list. */
function listFrom<T>(value: unknown, key: string): T[] {
  if (Array.isArray(value)) return value as T[];
  const inner = (value as Record<string, unknown> | null | undefined)?.[key];
  return Array.isArray(inner) ? (inner as T[]) : [];
}

export const NurserySetupWizard: React.FC<{ nurseryId: string; nurseryName: string; onFinish: () => void }> = ({ nurseryId, nurseryName, onFinish }) => {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [details, setDetails] = useState<SetupDetails | null>(null);
  const [classrooms, setClassrooms] = useState<ClassroomRow[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);

  const [nurseryForm, setNurseryForm] = useState({ name: '', city: '', phone: '', address: '' });
  const [opsForm, setOpsForm] = useState({ fee: '1500', dueDay: '1', workdays: [0, 1, 2, 3, 4] as number[], startTime: '07:00', endTime: '16:00' });
  const [roomForm, setRoomForm] = useState({ name: '', capacity: '15', minAge: '12', maxAge: '48' });
  const [memberForm, setMemberForm] = useState({ fullName: '', email: '', phone: '', password: '', role: 'teacher' });
  const [assign, setAssign] = useState({ classroomId: '', teacherId: '' });

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [det, rooms, team] = await Promise.all([
        apiFetch<SetupDetails>(`/api/nurseries/${nurseryId}/details`),
        apiFetch<{ classrooms: ClassroomRow[] }>(`/api/nurseries/${nurseryId}/classrooms`),
        apiFetch<{ staff: StaffRow[] }>(`/api/nurseries/${nurseryId}/staff`),
      ]);
      setDetails(det);
      setClassrooms(listFrom<ClassroomRow>(rooms, 'classrooms'));
      setStaff(listFrom<StaffRow>(team, 'staff'));
      setNurseryForm({ name: det.nursery.name || nurseryName, city: det.nursery.city || '', phone: det.nursery.phone || '', address: det.nursery.address || '' });
      if (det.settings) {
        setOpsForm({
          fee: String(Number(det.settings.monthly_child_fee_piastres ?? 0) / 100),
          dueDay: String(det.settings.invoice_due_day ?? 1),
          workdays: det.settings.workdays ?? [0, 1, 2, 3, 4],
          startTime: det.settings.attendance_start_time ?? '07:00',
          endTime: det.settings.attendance_end_time ?? '16:00',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات حضانتك');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [nurseryId]);

  const inputCls = 'w-full border border-neutral-300 rounded-xl px-3 py-2.5 text-sm bg-white';
  const labelCls = 'block text-[13px] font-bold text-neutral-700 mb-1.5';

  function goTo(next: number) {
    setError('');
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveNursery(e: React.FormEvent) {
    e.preventDefault();
    const nameCheck = validateTextField(nurseryForm.name, 'اسم الحضانة', { required: true, min: 2, max: 120 });
    if (!nameCheck.ok) return setError(nameCheck.error);
    const phoneCheck = validateEgyptPhoneField(nurseryForm.phone, 'هاتف الحضانة', false);
    if (!phoneCheck.ok) return setError(phoneCheck.error);
    const cityCheck = validateTextField(nurseryForm.city, 'المدينة', { required: false, min: 2, max: 80 });
    if (!cityCheck.ok) return setError(cityCheck.error);
    const addressCheck = validateTextField(nurseryForm.address, 'العنوان', { required: false, min: 3, max: 250 });
    if (!addressCheck.ok) return setError(addressCheck.error);
    const fee = Number(opsForm.fee);
    if (!Number.isFinite(fee) || fee < 0) return setError('أدخل قيمة اشتراك شهرية صحيحة');
    const dueDay = Number(opsForm.dueDay);
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) return setError('يوم الاستحقاق يجب أن يكون بين 1 و28');
    if (!opsForm.workdays.length) return setError('اختر يوم عمل واحدًا على الأقل');

    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: nameCheck.value,
          phone: phoneCheck.value ?? undefined,
          city: cityCheck.value ?? undefined,
          address: addressCheck.value ?? undefined,
          monthlyChildFeePiastres: Math.round(fee * 100),
          invoiceDueDay: dueDay,
          workdays: opsForm.workdays,
          attendanceStartTime: opsForm.startTime,
          attendanceEndTime: opsForm.endTime,
          prorationEnabled: true,
        }),
      });
      goTo(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الحضانة');
    } finally {
      setSaving(false);
    }
  }

  async function addRoom(e: React.FormEvent) {
    e.preventDefault();
    const nameCheck = validateTextField(roomForm.name, 'اسم الفصل', { required: true, min: 2, max: 80 });
    if (!nameCheck.ok) return setError(nameCheck.error);
    const capCheck = validateIntRange(roomForm.capacity, 'السعة', 1, 200);
    if (!capCheck.ok) return setError(capCheck.error);
    const minCheck = validateIntRange(roomForm.minAge, 'السن الأدنى', 0, 120);
    if (!minCheck.ok) return setError(minCheck.error);
    const maxCheck = validateIntRange(roomForm.maxAge, 'السن الأقصى', 1, 144);
    if (!maxCheck.ok) return setError(maxCheck.error);
    if (maxCheck.value <= minCheck.value) return setError('السن الأقصى يجب أن يكون أكبر من السن الأدنى');

    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/classrooms`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ name: nameCheck.value, capacity: capCheck.value, minAgeMonths: minCheck.value, maxAgeMonths: maxCheck.value }),
      });
      setRoomForm({ name: '', capacity: '15', minAge: '12', maxAge: '48' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الفصل');
    } finally {
      setSaving(false);
    }
  }

  async function removeRoom(room: ClassroomRow) {
    if (!window.confirm(`حذف فصل ${room.name}؟`)) return;
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/classrooms/${room.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الفصل — قد يكون به أطفال مسجلون');
    } finally {
      setSaving(false);
    }
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    const nameCheck = validateTextField(memberForm.fullName, 'الاسم الكامل', { required: true, min: 2, max: 100 });
    if (!nameCheck.ok) return setError(nameCheck.error);
    const email = memberForm.email.trim();
    if (email && !isValidEmail(email)) return setError('أدخل بريدًا إلكترونيًا صحيحًا');
    const phoneCheck = validateEgyptMobileField(memberForm.phone, 'رقم الموبايل', true);
    if (!phoneCheck.ok) return setError(phoneCheck.error);
    const passCheck = validatePasswordStrength(memberForm.password, 10, 'كلمة المرور');
    if (!passCheck.ok) return setError(passCheck.error);

    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/staff`, {
        method: 'POST',
        body: JSON.stringify({ role: memberForm.role, fullName: nameCheck.value, email: email ? normalizeEmail(email) : undefined, phone: phoneCheck.value, password: passCheck.value }),
      });
      setMemberForm({ fullName: '', email: '', phone: '', password: '', role: 'teacher' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة العضو');
    } finally {
      setSaving(false);
    }
  }

  async function assignTeacher(e: React.FormEvent) {
    e.preventDefault();
    if (!assign.classroomId || !assign.teacherId) return setError('اختر الفصل والمعلمة أولًا');
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/classrooms/${assign.classroomId}/teachers`, {
        method: 'POST',
        body: JSON.stringify({ teacherUserId: assign.teacherId }),
      });
      setAssign({ classroomId: '', teacherId: '' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إسناد المعلمة');
    } finally {
      setSaving(false);
    }
  }

  function finish() {
    completeNurserySetup();
    onFinish();
  }

  const teachers = staff.filter((member) => member.role === 'teacher');

  return (
    <div className="setup-page" dir="rtl">
      <div className="setup-shell">
        <header className="setup-header">
          <BrandLogo />
          <button type="button" className="text-button" onClick={finish}>إكمال الإعداد لاحقًا</button>
        </header>

        <ol className="setup-steps" aria-label="خطوات الإعداد">
          {STEP_LABELS.map((label, index) => {
            const number = index + 1;
            return (
              <li key={label} className={`setup-step ${step === number ? 'is-current' : ''} ${step > number ? 'is-done' : ''}`}>
                <span className="setup-step-dot">{step > number ? <Check size={15} /> : number}</span>
                <span>{label}</span>
              </li>
            );
          })}
        </ol>

        <section className="panel setup-card">
          <span className="eyebrow"><Sparkles size={15} /> إعداد حضانتك</span>
          <h1>{step === 1 ? 'بيانات الحضانة والتشغيل' : step === 2 ? 'فصول الحضانة' : 'فريق العمل'}</h1>
          <p className="setup-lead">
            {step === 1 ? 'هذه البيانات تظهر لأولياء الأمور، وتحدد الاشتراك وأيام العمل.' : step === 2 ? 'أضف فصولك. يمكنك إضافة المزيد لاحقًا من صفحة الفصول.' : 'أضف المعلمات والسائقين. كل عضو يدخل ببريده وكلمة المرور.'}
          </p>

          {error && <div className="form-error" role="alert">{error}</div>}
          {loading && <p className="setup-loading" role="status">جارٍ تحميل بيانات حضانتك…</p>}
          {!loading && details === null && <button className="secondary-button" onClick={() => void load()}>إعادة المحاولة</button>}

          {!loading && details && step === 1 && (
            <form className="setup-form" onSubmit={saveNursery} noValidate>
              <div className="setup-grid">
                <div><label className={labelCls} htmlFor="setup-name"><Building2 size={14} className="inline" /> اسم الحضانة *</label>
                  <input id="setup-name" className={inputCls} required value={nurseryForm.name} onChange={(e) => setNurseryForm({ ...nurseryForm, name: e.target.value })} /></div>
                <div><label className={labelCls} htmlFor="setup-city">المدينة</label>
                  <input id="setup-city" className={inputCls} value={nurseryForm.city} onChange={(e) => setNurseryForm({ ...nurseryForm, city: e.target.value })} placeholder="القاهرة" /></div>
                <div><label className={labelCls} htmlFor="setup-phone">هاتف الحضانة</label>
                  <input id="setup-phone" className={inputCls} type="tel" dir="ltr" value={nurseryForm.phone} onChange={(e) => setNurseryForm({ ...nurseryForm, phone: e.target.value })} placeholder="01001234567" /></div>
                <div><label className={labelCls} htmlFor="setup-address">العنوان</label>
                  <input id="setup-address" className={inputCls} value={nurseryForm.address} onChange={(e) => setNurseryForm({ ...nurseryForm, address: e.target.value })} placeholder="الشارع والحي" /></div>
              </div>

              <h2 className="setup-subhead">التشغيل والاشتراكات</h2>
              <div className="setup-grid">
                <div><label className={labelCls} htmlFor="setup-fee">الاشتراك الشهري الافتراضي (ج.م)</label>
                  <input id="setup-fee" className={inputCls} type="number" min="0" step="1" dir="ltr" value={opsForm.fee} onChange={(e) => setOpsForm({ ...opsForm, fee: e.target.value })} />
                  <small className="setup-hint">يُستخدم لفاتورة كل طفل جديد.</small></div>
                <div><label className={labelCls} htmlFor="setup-due">يوم استحقاق الفاتورة</label>
                  <input id="setup-due" className={inputCls} type="number" min="1" max="28" dir="ltr" value={opsForm.dueDay} onChange={(e) => setOpsForm({ ...opsForm, dueDay: e.target.value })} />
                  <small className="setup-hint">من 1 إلى 28.</small></div>
                <div><label className={labelCls} htmlFor="setup-start">بداية الحضور</label>
                  <input id="setup-start" className={inputCls} type="time" dir="ltr" value={opsForm.startTime} onChange={(e) => setOpsForm({ ...opsForm, startTime: e.target.value })} /></div>
                <div><label className={labelCls} htmlFor="setup-end">نهاية الحضور</label>
                  <input id="setup-end" className={inputCls} type="time" dir="ltr" value={opsForm.endTime} onChange={(e) => setOpsForm({ ...opsForm, endTime: e.target.value })} /></div>
              </div>

              <fieldset className="setup-days">
                <legend>أيام العمل</legend>
                <div className="setup-day-options">
                  {WEEKDAYS.map(([label, day]) => (
                    <label key={day} className="setup-day">
                      <input
                        type="checkbox"
                        checked={opsForm.workdays.includes(day)}
                        onChange={(e) => setOpsForm({ ...opsForm, workdays: e.target.checked ? [...opsForm.workdays, day].sort() : opsForm.workdays.filter((value) => value !== day) })}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="setup-actions">
                <button className="primary-button" type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ ومتابعة'}<ArrowLeft size={18} /></button>
              </div>
            </form>
          )}

          {!loading && details && step === 2 && (
            <div className="setup-form">
              <ul className="setup-list">
                {classrooms.map((room) => (
                  <li key={room.id} className="setup-item">
                    <span className="setup-item-icon mint"><BookOpen size={18} /></span>
                    <span className="setup-item-copy">
                      <strong>{room.name}</strong>
                      <small>سعة {room.capacity} · أعمار {room.min_age_months}–{room.max_age_months} شهر · {room.enrolled_children_count} طفل</small>
                    </span>
                    <button type="button" className="setup-item-remove" onClick={() => void removeRoom(room)} aria-label={`حذف ${room.name}`}><Trash2 size={16} /></button>
                  </li>
                ))}
              </ul>
              {!classrooms.length && <p className="setup-empty">لم تضف فصولًا بعد. أضف فصلًا واحدًا على الأقل، أو أكمل وأضفها لاحقًا.</p>}

              <form onSubmit={addRoom} className="setup-add" noValidate>
                <h2 className="setup-subhead"><Plus size={16} /> إضافة فصل</h2>
                <div className="setup-grid setup-grid-room">
                  <div><label className={labelCls} htmlFor="setup-room-name">اسم الفصل *</label>
                    <input id="setup-room-name" className={inputCls} value={roomForm.name} onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })} placeholder="مثال: فصل البراعم" /></div>
                  <div><label className={labelCls} htmlFor="setup-room-cap">السعة *</label>
                    <input id="setup-room-cap" className={inputCls} type="number" min="1" max="200" dir="ltr" value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })} /></div>
                  <div><label className={labelCls} htmlFor="setup-room-min">السن الأدنى (شهر)</label>
                    <input id="setup-room-min" className={inputCls} type="number" min="0" dir="ltr" value={roomForm.minAge} onChange={(e) => setRoomForm({ ...roomForm, minAge: e.target.value })} /></div>
                  <div><label className={labelCls} htmlFor="setup-room-max">السن الأقصى (شهر)</label>
                    <input id="setup-room-max" className={inputCls} type="number" min="1" dir="ltr" value={roomForm.maxAge} onChange={(e) => setRoomForm({ ...roomForm, maxAge: e.target.value })} /></div>
                </div>
                <button className="secondary-button" type="submit" disabled={saving}>{saving ? 'جارٍ الإضافة…' : 'إضافة الفصل'}</button>
              </form>

              <div className="setup-actions">
                <button className="secondary-button" type="button" onClick={() => goTo(1)}><ArrowRight size={17} /> رجوع</button>
                <button className="primary-button" type="button" onClick={() => goTo(3)}>التالي: فريق العمل<ArrowLeft size={18} /></button>
              </div>
            </div>
          )}

          {!loading && details && step === 3 && (
            <div className="setup-form">
              <ul className="setup-list">
                {staff.filter((member) => member.role !== 'parent').map((member) => (
                  <li key={member.membership_id} className="setup-item">
                    <span className="setup-item-icon sky"><Users size={18} /></span>
                    <span className="setup-item-copy">
                      <strong>{member.full_name}</strong>
                      <small>{ROLE_AR[member.role] || member.role}{displayStaffEmail(member.email) ? ` · ${displayStaffEmail(member.email)}` : ''}</small>
                    </span>
                  </li>
                ))}
              </ul>

              <form onSubmit={addMember} className="setup-add" noValidate>
                <h2 className="setup-subhead"><UserPlus size={16} /> إضافة عضو</h2>
                <div className="setup-grid">
                  <div><label className={labelCls} htmlFor="setup-staff-role">الدور *</label>
                    <select id="setup-staff-role" className={inputCls} value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}>
                      <option value="teacher">معلمة</option>
                      <option value="driver">سائق</option>
                      <option value="admin">مدير إضافي</option>
                    </select></div>
                  <div><label className={labelCls} htmlFor="setup-staff-name">الاسم الكامل *</label>
                    <input id="setup-staff-name" className={inputCls} value={memberForm.fullName} onChange={(e) => setMemberForm({ ...memberForm, fullName: e.target.value })} /></div>
                  <div><label className={labelCls} htmlFor="setup-staff-email">البريد الإلكتروني (اختياري)</label>
                    <input id="setup-staff-email" className={inputCls} type="email" dir="ltr" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} placeholder="name@example.com" /></div>
                  <div><label className={labelCls} htmlFor="setup-staff-phone">رقم الموبايل *</label>
                    <input id="setup-staff-phone" className={inputCls} type="tel" dir="ltr" value={memberForm.phone} onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })} placeholder="01012345678" /></div>
                  <div className="setup-span"><label className={labelCls} htmlFor="setup-staff-pass">كلمة مرور مؤقتة * (١٠ أحرف على الأقل)</label>
                    <input id="setup-staff-pass" className={inputCls} type="text" dir="ltr" value={memberForm.password} onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })} placeholder="كلمة مرور قوية" autoComplete="new-password" />
                    <small className="setup-hint">شاركها مع العضو. يمكنه تغييرها لاحقًا.</small></div>
                </div>
                <button className="secondary-button" type="submit" disabled={saving}>{saving ? 'جارٍ الإضافة…' : 'إضافة العضو'}</button>
              </form>

              {classrooms.length > 0 && teachers.length > 0 && (
                <form onSubmit={assignTeacher} className="setup-assign">
                  <h2 className="setup-subhead">إسناد معلمة لفصل (اختياري)</h2>
                  <div className="setup-grid">
                    <div><label className={labelCls} htmlFor="setup-assign-room">الفصل</label>
                      <select id="setup-assign-room" className={inputCls} value={assign.classroomId} onChange={(e) => setAssign({ ...assign, classroomId: e.target.value })}>
                        <option value="">اختر الفصل…</option>
                        {classrooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                      </select></div>
                    <div><label className={labelCls} htmlFor="setup-assign-teacher">المعلمة</label>
                      <select id="setup-assign-teacher" className={inputCls} value={assign.teacherId} onChange={(e) => setAssign({ ...assign, teacherId: e.target.value })}>
                        <option value="">اختر المعلمة…</option>
                        {teachers.map((teacher) => <option key={teacher.user_id} value={teacher.user_id}>{teacher.full_name}</option>)}
                      </select></div>
                  </div>
                  <button className="secondary-button" type="submit" disabled={saving}>إسناد</button>
                </form>
              )}

              <div className="setup-actions">
                <button className="secondary-button" type="button" onClick={() => goTo(2)}><ArrowRight size={17} /> رجوع</button>
                <button className="primary-button" type="button" onClick={finish}><Check size={18} /> ابدأ استخدام حضانتي</button>
              </div>
            </div>
          )}
        </section>

        <p className="setup-footnote">يمكنك تغيير كل شيء لاحقًا من صفحة «الإعدادات والفريق» و«الفصول».</p>
      </div>
    </div>
  );
};
