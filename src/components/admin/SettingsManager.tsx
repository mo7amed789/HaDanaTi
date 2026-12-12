import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import { Users, UserPlus, Eye, EyeOff, Power, Building2, MapPin, Phone, Wand2 } from 'lucide-react';
import { openNurserySetup } from '../../utils/onboarding';
import { Toast } from '../common/Toast';
import { formatShortDate, displayStaffEmail } from '../../utils/format';
import {
  isValidEmail,
  normalizeEmail,
  validateEgyptMobileField,
  validateEgyptPhoneField,
  validatePasswordStrength,
  validateTextField,
} from '../../utils/validation';

interface StaffRow {
  membership_id: string; role: string; is_active: number;
  user_id: string; full_name: string; email: string; phone?: string; created_at: string;
}
interface NurseryDetails {
  nursery: { id: string; name: string; phone?: string; address?: string; city?: string; created_at: string };
  staff: unknown[];
  settings?: { monthly_child_fee_piastres: number; proration_enabled: number; invoice_due_day: number; workdays: number[]; holidays: string[]; attendance_start_time: string; attendance_end_time: string };
}

const ROLE_AR: Record<string, string> = { admin: 'مدير', teacher: 'معلمة', driver: 'سائق', parent: 'ولي أمر' };

export const SettingsManager: React.FC = () => {
  const { user } = useAuth();
  const nurseryId = user?.activeMembership?.nurseryId;
  const [details, setDetails] = useState<NurseryDetails | null>(null);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [memberError, setMemberError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [nurseryForm, setNurseryForm] = useState({ name: '', phone: '', address: '', city: '' });
  const [operationsForm, setOperationsForm] = useState({ monthlyChildFeePiastres: '0', invoiceDueDay: '1', workdays: [0, 1, 2, 3, 4] as number[], holidays: '', attendanceStartTime: '07:00', attendanceEndTime: '16:00', prorationEnabled: true });
  const [memberForm, setMemberForm] = useState({ fullName: '', email: '', phone: '', password: '', role: 'teacher' });

  const load = async () => {
    if (!nurseryId) return;
    setLoading(true); setError('');
    try {
      const [det, st] = await Promise.all([
        apiFetch<NurseryDetails>(`/api/nurseries/${nurseryId}/details`),
        apiFetch<{ staff: StaffRow[] }>(`/api/nurseries/${nurseryId}/staff`),
      ]);
      setDetails(det); setStaff(st.staff);
      setNurseryForm({ name: det.nursery.name || '', phone: det.nursery.phone || '', address: det.nursery.address || '', city: det.nursery.city || '' });
      if (det.settings) setOperationsForm({ monthlyChildFeePiastres: String(Number(det.settings.monthly_child_fee_piastres ?? 0) / 100), invoiceDueDay: String(det.settings.invoice_due_day ?? 1), workdays: det.settings.workdays ?? [0, 1, 2, 3, 4], holidays: (det.settings.holidays ?? []).join(', '), attendanceStartTime: det.settings.attendance_start_time ?? '07:00', attendanceEndTime: det.settings.attendance_end_time ?? '16:00', prorationEnabled: Number(det.settings.proration_enabled ?? 1) === 1 });
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل البيانات'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [nurseryId]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault(); if (!nurseryId) return;
    const nameCheck = validateTextField(nurseryForm.name, 'اسم الحضانة', { required: true, min: 2, max: 120 });
    if (!nameCheck.ok) { setSettingsError(nameCheck.error); return; }
    const phoneCheck = validateEgyptPhoneField(nurseryForm.phone, 'هاتف الحضانة', false);
    if (!phoneCheck.ok) { setSettingsError(phoneCheck.error); return; }
    const cityCheck = validateTextField(nurseryForm.city, 'المدينة', { required: false, min: 2, max: 80 });
    if (!cityCheck.ok) { setSettingsError(cityCheck.error); return; }
    const addrCheck = validateTextField(nurseryForm.address, 'العنوان', { required: false, min: 3, max: 250 });
    if (!addrCheck.ok) { setSettingsError(addrCheck.error); return; }

    setSaving(true); setSettingsError(''); setMessage('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: nameCheck.value,
          phone: phoneCheck.value ?? undefined,
          city: cityCheck.value ?? undefined,
          address: addrCheck.value ?? undefined,
          monthlyChildFeePiastres: Math.round(Number(operationsForm.monthlyChildFeePiastres) * 100),
          invoiceDueDay: Number(operationsForm.invoiceDueDay),
          workdays: operationsForm.workdays,
          holidays: operationsForm.holidays.split(',').map((value) => value.trim()).filter(Boolean),
          attendanceStartTime: operationsForm.attendanceStartTime,
          attendanceEndTime: operationsForm.attendanceEndTime,
          prorationEnabled: operationsForm.prorationEnabled,
        }),
      });
      setMessage('تم حفظ بيانات الحضانة بنجاح');
      void load();
    } catch (err) { setSettingsError(err instanceof Error ? err.message : 'تعذر الحفظ'); }
    finally { setSaving(false); }
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault(); if (!nurseryId) return;
    const nameCheck = validateTextField(memberForm.fullName, 'الاسم الكامل', { required: true, min: 2, max: 100 });
    if (!nameCheck.ok) { setMemberError(nameCheck.error); return; }
    const email = memberForm.email.trim();
    if (email && !isValidEmail(email)) { setMemberError('البريد الإلكتروني غير صالح'); return; }
    const phoneCheck = validateEgyptMobileField(memberForm.phone, 'رقم موبايل العضو', true);
    if (!phoneCheck.ok) { setMemberError(phoneCheck.error); return; }
    const passCheck = validatePasswordStrength(memberForm.password, 10, 'كلمة المرور');
    if (!passCheck.ok) { setMemberError(passCheck.error); return; }

    setSaving(true); setMemberError(''); setMessage('');
    try {
      const r = await apiFetch<{ message: string }>(`/api/nurseries/${nurseryId}/staff`, {
        method: 'POST',
        body: JSON.stringify({
          role: memberForm.role,
          fullName: nameCheck.value,
          email: email ? normalizeEmail(email) : undefined,
          phone: phoneCheck.value,
          password: passCheck.value,
        }),
      });
      setMessage(r.message || 'تمت إضافة العضو بنجاح');
      setMemberForm({ fullName: '', email: '', phone: '', password: '', role: 'teacher' });
      void load();
    } catch (err) { setMemberError(err instanceof Error ? err.message : 'تعذر إضافة العضو'); }
    finally { setSaving(false); }
  }

  async function toggleActive(row: StaffRow) {
    if (!nurseryId) return;
    setError(''); setMessage('');
    try {
      const r = await apiFetch<{ message: string }>(`/api/nurseries/${nurseryId}/staff/${row.membership_id}`, {
        method: 'PATCH', body: JSON.stringify({ isActive: !row.is_active }),
      });
      setMessage(r.message); void load();
    } catch (err) { setError(err instanceof Error ? err.message : 'تعذر تحديث حالة العضو'); }
  }

  if (!nurseryId) return <div className="panel" role="alert">لا توجد عضوية حضانة نشطة.</div>;
  if (loading) return <div className="panel empty-state" role="status">جارٍ تحميل الإعدادات…</div>;

  const inputCls = 'w-full border border-neutral-300 rounded-xl px-3 py-2.5 text-sm bg-white';
  const labelCls = 'block text-[13px] font-bold text-neutral-700 mb-1.5';
  const passwordShort = memberForm.password.length > 0 && memberForm.password.length < 10;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-neutral-900 flex items-center gap-2"><Building2 size={22} className="text-teal-700" /> إعدادات الحضانة والفريق</h1>
        <p className="text-xs text-neutral-500 mt-1">عدّل بيانات حضانتك، وأنشئ حسابات المعلمات والسائقين والمديرين الإضافيين.</p>
        <button type="button" className="text-button mt-2" onClick={openNurserySetup}><Wand2 size={15} /> معالج الإعداد السريع</button>
      </div>
      {error && <Toast message={error} variant="error" onClose={() => setError('')} />}
      {message && <Toast message={message} onClose={() => setMessage('')} />}

      <section className="panel" aria-labelledby="settings-heading">
        <h2 id="settings-heading" className="font-bold text-sm text-neutral-900 mb-4">بيانات الحضانة</h2>
        {settingsError && <div className="form-error form-error-near" role="alert" aria-live="assertive">{settingsError}</div>}
        <form onSubmit={saveSettings} className="grid sm:grid-cols-2 gap-4">
          <div><label className={labelCls} htmlFor="set-name">اسم الحضانة *</label>
            <input id="set-name" className={inputCls} required value={nurseryForm.name} onChange={(e) => setNurseryForm({ ...nurseryForm, name: e.target.value })} /></div>
          <div><label className={labelCls} htmlFor="set-city"><MapPin size={14} className="inline" /> المدينة</label>
            <input id="set-city" className={inputCls} value={nurseryForm.city} onChange={(e) => setNurseryForm({ ...nurseryForm, city: e.target.value })} /></div>
          <div><label className={labelCls} htmlFor="set-phone"><Phone size={14} className="inline" /> الهاتف</label>
            <input id="set-phone" className={inputCls} type="tel" dir="ltr" value={nurseryForm.phone} onChange={(e) => setNurseryForm({ ...nurseryForm, phone: e.target.value })} /></div>
          <div><label className={labelCls} htmlFor="set-address">العنوان</label>
            <input id="set-address" className={inputCls} value={nurseryForm.address} onChange={(e) => setNurseryForm({ ...nurseryForm, address: e.target.value })} /></div>
          <div className="sm:col-span-2"><button className="primary-button" type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ بيانات الحضانة'}</button></div>
        </form>
        <div className="mt-6 pt-5 border-t border-neutral-100">
          <h3 className="font-bold text-sm text-neutral-900 mb-1">سياسة التشغيل والاشتراكات</h3>
          <p className="text-xs text-neutral-500 mb-4">هذه القيم تخص حضانتك فقط، وتتحكم في الفاتورة الأولى والحضور.</p>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className={labelCls}>الاشتراك الشهري الافتراضي (جنيه مصري)<input className={inputCls} type="number" min="0" step="0.01" inputMode="decimal" dir="ltr" value={operationsForm.monthlyChildFeePiastres} onChange={(e) => setOperationsForm({ ...operationsForm, monthlyChildFeePiastres: e.target.value })} /><span className="block mt-1 text-[11px] font-normal text-neutral-500">مثال: 1500 جنيه. سيتم حفظه داخليًا بالقروش.</span></label>
            <label className={labelCls}>يوم استحقاق الفاتورة<input className={inputCls} type="number" min="1" max="28" inputMode="numeric" dir="ltr" value={operationsForm.invoiceDueDay} onChange={(e) => setOperationsForm({ ...operationsForm, invoiceDueDay: e.target.value })} /><span className="block mt-1 text-[11px] font-normal text-neutral-500">هو اليوم من كل شهر الذي تصبح فيه الفاتورة مطلوبة للسداد، مثل يوم 1 أو 5.</span></label>
            <label className={labelCls}>بداية الحضور<input className={inputCls} lang="en-GB" type="time" step="300" dir="ltr" value={operationsForm.attendanceStartTime} onChange={(e) => setOperationsForm({ ...operationsForm, attendanceStartTime: e.target.value })} /><span className="block mt-1 text-[11px] font-normal text-neutral-500">اختر الوقت بالساعات والدقائق.</span></label>
            <label className={labelCls}>نهاية الحضور<input className={inputCls} lang="en-GB" type="time" step="300" dir="ltr" value={operationsForm.attendanceEndTime} onChange={(e) => setOperationsForm({ ...operationsForm, attendanceEndTime: e.target.value })} /><span className="block mt-1 text-[11px] font-normal text-neutral-500">مثال: 04:00 مساءً.</span></label>
            <label className="sm:col-span-2 text-xs font-bold text-neutral-700">أيام العمل
              <div className="flex flex-wrap gap-2 mt-2">{[['الأحد', 0], ['الإثنين', 1], ['الثلاثاء', 2], ['الأربعاء', 3], ['الخميس', 4], ['الجمعة', 5], ['السبت', 6]].map(([label, day]) => <label key={String(day)} className="inline-flex items-center gap-1 font-normal"><input type="checkbox" checked={operationsForm.workdays.includes(Number(day))} onChange={(e) => setOperationsForm({ ...operationsForm, workdays: e.target.checked ? [...operationsForm.workdays, Number(day)].sort() : operationsForm.workdays.filter((d) => d !== Number(day)) })} />{label}</label>)}</div>
            </label>
            <label className={labelCls}>الإجازات الرسمية (YYYY-MM-DD مفصولة بفاصلة)<input className={inputCls} value={operationsForm.holidays} onChange={(e) => setOperationsForm({ ...operationsForm, holidays: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-xs font-bold text-neutral-700 mt-6"><input type="checkbox" checked={operationsForm.prorationEnabled} onChange={(e) => setOperationsForm({ ...operationsForm, prorationEnabled: e.target.checked })} /> احتساب الاشتراك بالتناسب عند الالتحاق منتصف الشهر</label>
          </div>
        </div>
        {details && <p className="text-[12px] text-neutral-500 mt-4">عضو منذ {formatShortDate(details.nursery.created_at)}</p>}
      </section>

      <section className="panel" aria-labelledby="staff-heading">
        <h2 id="staff-heading" className="font-bold text-sm text-neutral-900 mb-1 flex items-center gap-2"><Users size={18} className="text-teal-700" /> فريق الحضانة</h2>
        <p className="text-xs text-neutral-500 mb-4">المعلمات والسائقون والمديرون الإضافيون. كل عضو يسجل دخوله ببريده وكلمة مروره.</p>
        <div className="overflow-x-auto mb-6">
          <table className="mobile-records w-full text-start text-xs">
            <thead className="bg-neutral-50 text-neutral-600"><tr>
              <th scope="col" className="py-2.5 px-4 font-bold">الاسم</th><th scope="col" className="py-2.5 px-4 font-bold">البريد</th>
              <th scope="col" className="py-2.5 px-4 font-bold">الدور</th><th scope="col" className="py-2.5 px-4 font-bold">الحالة</th>
              <th scope="col" className="py-2.5 px-4 font-bold">إجراء</th>
            </tr></thead>
            <tbody className="divide-y divide-neutral-100">
              {staff.map((r) => (
                <tr key={r.membership_id}>
                  <td data-label="الاسم" className="py-2.5 px-4 font-medium text-neutral-900"><div className="record-value">{r.full_name}{r.user_id === user?.id ? ' (أنت)' : ''}</div></td>
                  <td data-label="البريد" className="py-2.5 px-4 font-mono"><div className="record-value">{displayStaffEmail(r.email) || '—'}</div></td>
                  <td data-label="الدور" className="py-2.5 px-4"><div className="record-value"><span className="role-badge">{ROLE_AR[r.role] || r.role}</span></div></td>
                  <td data-label="الحالة" className="py-2.5 px-4"><div className="record-value">{r.is_active ? <span className="text-emerald-700 font-bold">نشط</span> : <span className="text-neutral-500 font-bold">معطّل</span>}</div></td>
                  <td data-label="إجراء" className="py-2.5 px-4"><div className="record-value">
                    {r.user_id !== user?.id && (
                      <button type="button" className="secondary-button !min-h-[36px] !px-3 text-[11px]" onClick={() => void toggleActive(r)}>
                        <Power size={13} /> {r.is_active ? 'تعطيل' : 'تفعيل'}
                      </button>
                    )}
                  </div></td>
                </tr>
              ))}
              {!staff.length && <tr><td colSpan={5} className="py-6 text-center text-neutral-500">لا يوجد أعضاء بعد.</td></tr>}
            </tbody>
          </table>
        </div>

        <h3 className="font-bold text-[13px] text-neutral-900 mb-3 flex items-center gap-2"><UserPlus size={16} className="text-teal-700" /> إضافة عضو جديد</h3>
        {memberError && <div className="form-error form-error-near" role="alert" aria-live="assertive">{memberError}</div>}
        <form onSubmit={addMember} className="grid sm:grid-cols-2 gap-4">
          <div><label className={labelCls} htmlFor="staff-role">الدور *</label>
            <select id="staff-role" className={inputCls} value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}>
              <option value="teacher">معلمة</option><option value="driver">سائق</option><option value="admin">مدير إضافي</option>
            </select></div>
          <div><label className={labelCls} htmlFor="staff-name">الاسم الكامل *</label>
            <input id="staff-name" className={inputCls} required value={memberForm.fullName} onChange={(e) => setMemberForm({ ...memberForm, fullName: e.target.value })} placeholder="الاسم الكامل" /></div>
          <div><label className={labelCls} htmlFor="staff-email">البريد الإلكتروني (اختياري)</label>
            <input id="staff-email" className={inputCls} type="email" dir="ltr" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} placeholder="name@example.com" /></div>
          <div><label className={labelCls} htmlFor="staff-phone">رقم الموبايل المصري * (لتسجيل الدخول)</label>
            <input id="staff-phone" className={inputCls} type="tel" inputMode="tel" dir="ltr" required value={memberForm.phone} onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })} placeholder="01012345678" /></div>
          <div className="sm:col-span-2"><label className={labelCls} htmlFor="staff-password">كلمة المرور * (١٠ أحرف على الأقل — سيشاركها العضو عند أول دخول)</label>
            <div className="password-field"><input id="staff-password" className={inputCls} type={showPassword ? 'text' : 'password'} required value={memberForm.password} onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })} placeholder="كلمة مرور مؤقتة قوية" autoComplete="new-password" dir="ltr" style={{ paddingRight: 52 }} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
            {passwordShort && <small className="text-rose-600">كلمة المرور قصيرة — يجب أن تكون ١٠ أحرف على الأقل</small>}</div>
          <div className="sm:col-span-2"><button className="primary-button" type="submit" disabled={saving || passwordShort}>{saving ? 'جارٍ الإنشاء…' : 'إنشاء حساب العضو'}</button></div>
        </form>
      </section>
    </div>
  );
};
