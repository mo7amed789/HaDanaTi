import { useDaylight } from '../common/DaylightTheme';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, Heart, BookOpen, Eye, EyeOff, Sprout, Smartphone, ShieldCheck } from 'lucide-react';
import { IDLE_MINUTES, clearActivity, takeIdleNotice } from '../../utils/idleSession';
import { BrandLogo } from '../common/Brand';
import { SkyScene } from '../common/SkyScene';
import { validateLoginIdentifier } from '../../utils/validation';

export const LoginView: React.FC<{ onRegister?: () => void }> = ({ onRegister }) => {
  const { login } = useAuth();
  const daylight = useDaylight();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    clearActivity();
    if (takeIdleNotice()) {
      setNotice(`تم تسجيل خروجك تلقائيًا لحماية حسابك، بعد ${IDLE_MINUTES} دقيقة من عدم النشاط.`);
    }
  }, []);

  const trimmedId = identifier.trim();
  const idCheck = trimmedId ? validateLoginIdentifier(trimmedId) : null;

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    const check = validateLoginIdentifier(identifier);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (!password) {
      setError('كلمة المرور مطلوبة');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await login(check.value, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول. حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }

  return <main className="login-page" dir="rtl">
    <header className="login-header"><a href="#login-form" className="brand" aria-label="حضانتي"><BrandLogo /></a></header>
    <div className="login-layout">
      <section className="login-story">
        <span className="eyebrow">{daylight.welcome}</span>
        <h1>كل يوم صغير،{' '}<br /><span>خطوة كبيرة.</span></h1>
        <p>نقرّبك من تفاصيل يوم طفلك، ونجعل إدارة الحضانة أسهل؛ لتبقى المساحة الأكبر للرعاية واللعب والتعلّم.</p>
        <SkyScene className="login-art" />
        <div className="story-features"><span><Heart size={18} /> متابعة باهتمام</span><span><BookOpen size={18} /> تعلّم ولحظات جميلة</span><span><Sprout size={18} /> تواصل يجمعنا</span></div>
      </section>
      <section className="login-card" aria-labelledby="login-heading">
        <span className="icon-tile mint"><Sprout /></span>
        <h2 id="login-heading">أهلًا بعودتك!</h2><p className="muted">سجّل دخولك برقم الموبايل المصري لمتابعة يوم طفلك وإدارة الحضانة.</p>
        {notice && <div className="session-notice" role="status"><ShieldCheck size={17} /><span>{notice}</span></div>}
        {error && <div className="form-error" role="alert">{error}</div>}
        <form id="login-form" onSubmit={signIn} className="login-form" aria-busy={loading} noValidate>
          <div>
            <label htmlFor="login-identifier" className="flex items-center gap-1.5">
              <Smartphone size={15} className="text-teal-700" />
              <span>رقم الموبايل</span>
              <span className="text-xs font-normal text-neutral-500">(أو البريد الإلكتروني)</span>
            </label>
            <input
              id="login-identifier"
              type="text"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={identifier}
              onChange={e => { setIdentifier(e.target.value); if (error) setError(''); }}
              placeholder="01012345678 أو name@example.com"
              dir="ltr"
              aria-invalid={Boolean(idCheck && !idCheck.ok)}
              aria-describedby="login-identifier-hint"
            />
            {idCheck && !idCheck.ok ? (
              <small id="login-identifier-hint" className="block mt-1.5 text-xs text-rose-700 font-medium">{idCheck.error}</small>
            ) : (
              <small id="login-identifier-hint" className="block mt-1.5 text-xs text-neutral-500">رقم موبايل من 11 رقمًا يبدأ بـ 010 أو 011 أو 012 أو 015 (يدعم +20)، أو بريد إلكتروني كامل.</small>
            )}
          </div>
          <div>
            <label htmlFor="login-password">كلمة المرور</label>
            <div className="password-field">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={e => { setPassword(e.target.value); if (error) setError(''); }}
                placeholder="أدخل كلمة المرور"
                dir="ltr"
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} aria-pressed={showPassword}>
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </div>
          <button className="primary-button" type="submit" disabled={loading}>{loading ? 'جارٍ تسجيل الدخول…' : 'دخول إلى حضانتي'}<ArrowLeft size={18} /></button>
        </form>
        {onRegister && (
          <div className="login-divider">
            <span>تستكشف حضانتي لأول مرة؟</span>
            <div className="mt-2">
              <button type="button" className="text-button" onClick={onRegister}>
                سجّل حضانتك مجانًا (تجربة ١٤ يومًا)
              </button>
            </div>
          </div>
        )}
        <p className="login-footnote">للأهل والمعلمات وإدارة الحضانة، بكل اهتمام.</p>
      </section>
    </div>
    <footer className="login-footer">حضانتي <span>✳</span> نرعى التفاصيل، لتكبر الحكاية.</footer>
  </main>;
};