import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Sprout, CheckCircle2, Building2, User, Lock, MapPin, Phone } from 'lucide-react';
import { BrandLogo } from '../common/Brand';
import { SkyScene } from '../common/SkyScene';
import {
  isValidEmail,
  normalizeEmail,
  validateEgyptMobileField,
  validateEgyptPhoneField,
  validatePasswordStrength,
  validateTextField,
} from '../../utils/validation';

interface Plan {
  id: string;
  name: string;
  max_children: number;
  monthly_price_piastres: number;
  is_active: number;
}

export const RegisterView: React.FC<{ onBackToLogin: () => void }> = ({ onBackToLogin }) => {
  const { register } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [form, setForm] = useState({
    nurseryName: '',
    city: '',
    phone: '',
    address: '',
    planId: 'plan-starter',
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    adminPassword: '',
    confirmPassword: '',
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    apiFetch<{ plans: Plan[] }>('/api/public/plans')
      .then((d) => { setPlans(d.plans); if (d.plans[0]) setForm((f) => ({ ...f, planId: d.plans[0].id })); })
      .catch(() => setError('تعذر تحميل الباقات. حاول مرة أخرى.'));
  }, []);

  const passwordCheck = validatePasswordStrength(form.adminPassword, 10);
  const passwordOk = passwordCheck.ok;
  const passwordsMatch = form.adminPassword === form.confirmPassword && form.adminPassword.length > 0;
  const emailOk = isValidEmail(form.adminEmail);
  const adminPhoneCheck = form.adminPhone.trim() ? validateEgyptMobileField(form.adminPhone, 'رقم موبايل المدير', true) : null;
  const nurseryPhoneCheck = form.phone.trim() ? validateEgyptPhoneField(form.phone, 'هاتف الحضانة', false) : null;

  function nextFromStep1(e: React.FormEvent) {
    e.preventDefault();
    const nameCheck = validateTextField(form.nurseryName, 'اسم الحضانة', { required: true, min: 2, max: 120 });
    if (!nameCheck.ok) { setError(nameCheck.error); return; }
    const phoneCheck = validateEgyptPhoneField(form.phone, 'هاتف الحضانة', false);
    if (!phoneCheck.ok) { setError(phoneCheck.error); return; }
    const cityCheck = validateTextField(form.city, 'المدينة', { required: false, min: 2, max: 80 });
    if (!cityCheck.ok) { setError(cityCheck.error); return; }
    const addrCheck = validateTextField(form.address, 'العنوان', { required: false, min: 3, max: 250 });
    if (!addrCheck.ok) { setError(addrCheck.error); return; }
    setError('');
    setStep(2);
  }

  async function submit() {
    const adminNameCheck = validateTextField(form.adminName, 'اسم المدير', { required: true, min: 2, max: 100 });
    if (!adminNameCheck.ok) { setError(adminNameCheck.error); return; }
    if (!emailOk) { setError('أدخل بريداً إلكترونياً صحيحاً'); return; }
    const mobileCheck = validateEgyptMobileField(form.adminPhone, 'رقم موبايل المدير', true);
    if (!mobileCheck.ok) { setError(mobileCheck.error); return; }
    if (!passwordCheck.ok) { setError(passwordCheck.error); return; }
    if (!passwordsMatch) { setError('كلمتا المرور غير متطابقتين'); return; }

    setError(''); setLoading(true);
    try {
      const nPhone = validateEgyptPhoneField(form.phone, 'هاتف الحضانة', false);
      await register({
        name: form.nurseryName.trim(),
        city: form.city.trim() || undefined,
        phone: nPhone.ok && nPhone.value ? nPhone.value : undefined,
        address: form.address.trim() || undefined,
        planId: form.planId,
        adminName: form.adminName.trim(),
        adminEmail: normalizeEmail(form.adminEmail),
        adminPhone: mobileCheck.value!,
        adminPassword: form.adminPassword,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب. حاول مرة أخرى.');
    } finally { setLoading(false); }
  }

  const inputCls = 'w-full border border-neutral-300 rounded-xl px-3 py-2.5 text-sm bg-white';
  const labelCls = 'block text-[13px] font-bold text-neutral-700 mb-1.5';

  return (
    <main className="login-page" dir="rtl">
      <header className="login-header"><button type="button" className="brand" onClick={onBackToLogin} aria-label="حضانتي"><BrandLogo /></button></header>
      <div className="login-layout">
        <section className="login-story">
          <span className="eyebrow"><Sprout size={16} /> تجربة مجانية ١٤ يومًا</span>
          <h1>سجّل حضانتك،<br /><span>وابدأ اليوم.</span></h1>
          <p>أنشئ حسابك في دقائق. ستحصل على تجربة مجانية كاملة لمدة ١٤ يومًا على الباقة التي تختارها، من غير بطاقة بنكية.</p>
          <SkyScene className="login-art" />
          <div className="story-features"><span>✓ تجربة مجانية ١٤ يومًا</span><span>✓ من غير بطاقة بنكية</span><span>✓ إلغاء في أي وقت</span></div>
        </section>
        <section className="login-card" aria-labelledby="register-heading">
          <span className="icon-tile mint"><Building2 /></span>
          <h2 id="register-heading">إنشاء حساب حضانة جديدة</h2>
          <p className="muted">خطوة {step} من ٣ — {step === 1 ? 'بيانات الحضانة' : step === 2 ? 'اختيار الباقة' : 'حساب المدير'}</p>
          <div className="grid grid-cols-3 gap-2 mt-4" aria-hidden="true">
            {[1, 2, 3].map((s) => (
              <div key={s} className={`h-1.5 rounded-full transition-colors ${step >= s ? 'bg-teal-600' : 'bg-neutral-200'}`} />
            ))}
          </div>
          {error && <div className="form-error" role="alert">{error}</div>}

          {step === 1 && (
            <form className="login-form" onSubmit={nextFromStep1} noValidate>
              <div><label className={labelCls} htmlFor="reg-nursery">اسم الحضانة *</label>
                <input id="reg-nursery" className={inputCls} required value={form.nurseryName} onChange={set('nurseryName')} placeholder="مثال: حضانة براعم المستقبل" /></div>
              <div><label className={labelCls} htmlFor="reg-city"><MapPin size={14} className="inline" /> المدينة</label>
                <input id="reg-city" className={inputCls} value={form.city} onChange={set('city')} placeholder="القاهرة" /></div>
              <div><label className={labelCls} htmlFor="reg-phone"><Phone size={14} className="inline" /> هاتف الحضانة (موبايل أو أرضي مصري)</label>
                <input id="reg-phone" className={inputCls} type="tel" dir="ltr" value={form.phone} onChange={set('phone')} placeholder="01001234567" />
                {nurseryPhoneCheck && !nurseryPhoneCheck.ok && <small className="text-rose-600">{nurseryPhoneCheck.error}</small>}</div>
              <div><label className={labelCls} htmlFor="reg-address">العنوان</label>
                <input id="reg-address" className={inputCls} value={form.address} onChange={set('address')} placeholder="الشارع والحي" /></div>
              <button className="primary-button" type="submit">التالي: اختيار الباقة<ArrowLeft size={18} /></button>
            </form>
          )}

          {step === 2 && (
            <div className="login-form">
              <div role="radiogroup" aria-label="اختر الباقة" className="grid gap-3">
                {plans.map((p) => (
                  <label key={p.id} className={`flex items-center gap-3 border rounded-2xl p-4 cursor-pointer ${form.planId === p.id ? 'border-teal-600 bg-teal-50' : 'border-neutral-200 bg-white'}`}>
                    <input type="radio" name="plan" value={p.id} checked={form.planId === p.id} onChange={set('planId')} className="accent-teal-700" />
                    <span className="flex-1"><strong className="block text-sm text-neutral-900">{p.name}</strong>
                      <small className="text-neutral-500">حتى {p.max_children} طفل</small></span>
                    <span className="text-sm font-extrabold text-teal-800">{(p.monthly_price_piastres / 100).toLocaleString('en-US')} ج.م<small className="block text-[11px] font-normal text-neutral-500">شهريًا بعد التجربة</small></span>
                  </label>
                ))}
                {!plans.length && <p className="text-sm text-neutral-500">جارٍ تحميل الباقات…</p>}
              </div>
              <p className="text-xs text-neutral-500 flex items-center gap-1.5"><CheckCircle2 size={15} className="text-teal-700" /> تجربة مجانية ١٤ يومًا على هذه الباقة — لن يُخصم أي مبلغ اليوم.</p>
              <div className="flex gap-2">
                <button type="button" className="secondary-button flex-1" onClick={() => setStep(1)}><ArrowRight size={17} /> رجوع</button>
                <button type="button" className="primary-button flex-[2]" onClick={() => setStep(3)}>التالي: حساب المدير<ArrowLeft size={18} /></button>
              </div>
            </div>
          )}

          {step === 3 && (
            <form className="login-form" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
              <div><label className={labelCls} htmlFor="reg-admin-name"><User size={14} className="inline" /> اسم المدير *</label>
                <input id="reg-admin-name" className={inputCls} required value={form.adminName} onChange={set('adminName')} placeholder="اسمك الكامل" autoComplete="name" /></div>
              <div><label className={labelCls} htmlFor="reg-admin-phone"><Phone size={14} className="inline" /> رقم الموبايل المصري * (لتسجيل الدخول)</label>
                <input id="reg-admin-phone" className={inputCls} type="tel" inputMode="tel" dir="ltr" required value={form.adminPhone} onChange={set('adminPhone')} placeholder="01012345678" />
                {adminPhoneCheck && !adminPhoneCheck.ok && <small className="text-rose-600">{adminPhoneCheck.error}</small>}</div>
              <div><label className={labelCls} htmlFor="reg-admin-email">البريد الإلكتروني *</label>
                <input id="reg-admin-email" className={inputCls} type="email" dir="ltr" required value={form.adminEmail} onChange={set('adminEmail')} placeholder="name@nursery.eg" autoComplete="email" />
                {form.adminEmail && !emailOk && <small className="text-rose-600">أدخل بريدًا إلكترونيًا صحيحًا</small>}</div>
              <div><label className={labelCls} htmlFor="reg-admin-password"><Lock size={14} className="inline" /> كلمة المرور * (١٠ أحرف على الأقل)</label>
                <div className="password-field"><input id="reg-admin-password" className={inputCls} type={showPassword ? 'text' : 'password'} required value={form.adminPassword} onChange={set('adminPassword')} placeholder="أنشئ كلمة مرور قوية" autoComplete="new-password" dir="ltr" style={{ paddingRight: 52 }} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
                {form.adminPassword && !passwordCheck.ok && <small className="text-rose-600">{passwordCheck.error}</small>}</div>
              <div><label className={labelCls} htmlFor="reg-confirm">تأكيد كلمة المرور *</label>
                <input id="reg-confirm" className={inputCls} type="password" required value={form.confirmPassword} onChange={set('confirmPassword')} placeholder="أعد كتابة كلمة المرور" autoComplete="new-password" dir="ltr" />
                {form.confirmPassword && !passwordsMatch && <small className="text-rose-600">كلمتا المرور غير متطابقتين</small>}</div>
              <div className="flex gap-2">
                <button type="button" className="secondary-button flex-1" onClick={() => setStep(2)} disabled={loading}><ArrowRight size={17} /> رجوع</button>
                <button className="primary-button flex-[2]" type="submit" disabled={loading || !passwordOk || !passwordsMatch || !emailOk || !form.adminName || !form.adminPhone || Boolean(adminPhoneCheck && !adminPhoneCheck.ok)}>
                  {loading ? 'جارٍ إنشاء الحساب…' : 'إنشاء الحساب والبدء مجانًا'}<ArrowLeft size={18} /></button>
              </div>
              <p className="text-[12px] text-neutral-500 text-center">بالتسجيل أنت توافق على الشروط. يمكنك الإلغاء في أي وقت من لوحة التحكم.</p>
            </form>
          )}
          <button type="button" className="text-button mt-4" onClick={onBackToLogin}>عندي حساب بالفعل — تسجيل دخول</button>
        </section>
      </div>
      <footer className="login-footer">حضانتي <span>✳</span> نرعى التفاصيل، لتكبر الحكاية.</footer>
    </main>
  );
};
