import { DaylightIndicator, useDaylight } from '../common/DaylightTheme';
import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Baby, ArrowLeft, Heart, BookOpen, Sun, Eye, EyeOff, Building2, Users, Sprout, Bus } from 'lucide-react';
import { SkyScene } from '../common/SkyScene';

const demos = [
  { email: 'nujoom.admin@hadanaty.eg', role: 'مديرة الحضانة', detail: 'حضانة النجوم الصغيرة · كل تفاصيل اليوم', icon: Sprout, color: 'mint' },
  { email: 'nujoom.teacher@hadanaty.eg', role: 'معلمة الفصل', detail: 'الحضور والتقارير اليومية لأطفال فصلك', icon: BookOpen, color: 'sky' },
  { email: 'gasser.elsherif@hadanaty.eg', role: 'ولي أمر', detail: 'يوميات يوسف ولمار وتتبع الحافلة', icon: Heart, color: 'peach' },
  { email: 'nujoom.driver@hadanaty.eg', role: 'السائق', detail: 'رحلة الحافلة ومواقع الأطفال', icon: Bus, color: 'cream' },
  { email: 'admin@hadanaty.eg', role: 'إدارة المنصة', detail: 'الحضانات والباقات والاشتراكات', icon: Building2, color: 'lavender' },
];
export const LoginView: React.FC = () => {
  const { login, demoLogin } = useAuth();
  const daylight = useDaylight();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showDemo, setShowDemo] = useState(true);
  async function signIn(action: () => Promise<void>) {
    setLoading(true); setError('');
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول. حاول مرة أخرى.'); }
    finally { setLoading(false); }
  }
  return <main className="login-page" dir="rtl">
    <header className="login-header"><a href="#login-form" className="brand"><span className="brand-mark"><Baby /></span><span>حضانتي<small>بدايات صغيرة، حكايات جميلة</small></span></a><DaylightIndicator /></header>
    <div className="login-layout">
      <section className="login-story">
        <span className="eyebrow"><DaylightIndicator /> {daylight.welcome}</span>
        <h1>كل يوم صغير،<br /><span>خطوة كبيرة.</span></h1>
        <p>نقرّبك من تفاصيل يوم طفلك، ونجعل إدارة الحضانة أسهل؛ لتبقى المساحة الأكبر للرعاية واللعب والتعلّم.</p>
        <SkyScene className="login-art" />
        <div className="story-features"><span><Heart size={18} /> متابعة باهتمام</span><span><BookOpen size={18} /> تعلّم ولحظات جميلة</span><span><Sprout size={18} /> تواصل يجمعنا</span></div>
      </section>
      <section className="login-card" aria-labelledby="login-heading">
        <span className="icon-tile mint"><Sprout /></span>
        <h2 id="login-heading">أهلًا بعودتك!</h2><p className="muted">مكانك هنا، وكل تفاصيل اليوم أقرب إليك.</p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <form id="login-form" onSubmit={e => { e.preventDefault(); void signIn(() => login(email, password)); }} className="login-form" aria-busy={loading}>
          <div><label htmlFor="login-email">البريد الإلكتروني</label><input id="login-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" dir="ltr" /></div>
          <div><label htmlFor="login-password">كلمة المرور</label><div className="password-field"><input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="أدخل كلمة المرور" dir="ltr" /><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} aria-pressed={showPassword}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div></div>
          <button className="primary-button" type="submit" disabled={loading}>{loading ? 'جارٍ تسجيل الدخول…' : 'دخول إلى حضانتي'}<ArrowLeft size={18} /></button>
        </form>
        <div className="login-divider"><span>تستكشف حضانتي لأول مرة؟</span></div>
        <button className="secondary-button demo-toggle" onClick={() => setShowDemo(!showDemo)} aria-expanded={showDemo} aria-controls="demo-options">{showDemo ? 'إخفاء الحسابات التجريبية' : 'جرّب المنصة بحساب تجريبي'}<Users size={18} /></button>
        {showDemo && <div id="demo-options" className="demo-options">{demos.map(({ email: demoEmail, role, detail, icon: Icon, color }) => <button key={demoEmail} disabled={loading} onClick={() => void signIn(() => demoLogin(demoEmail))}><span className={`icon-tile ${color}`}><Icon size={20} /></span><span><strong>{role}</strong><small>{detail}</small></span><ArrowLeft size={17} /></button>)}</div>}
        <p className="login-footnote">للأهل والمعلمات وإدارة الحضانة، بكل اهتمام.</p>
      </section>
    </div>
    <footer className="login-footer">حضانتي <span>✳</span> نرعى التفاصيل، لتكبر الحكاية.</footer>
  </main>;
};
