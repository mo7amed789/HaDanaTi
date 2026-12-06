import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import { Users, UserCheck, Wallet, Bell, ArrowLeft, BookOpen, AlertCircle, CalendarCheck, Sprout, Megaphone } from 'lucide-react';
import { WelcomeBanner } from '../common/NurseryArt';

interface DashboardStats {
  activeChildrenCount: number;
  attendanceToday: { totalLogged: number; currentlyPresent: number; checkedOut: number };
  outstandingBalancePiastres: number;
  classroomsCount: number;
  reportsCountToday: number;
  subscription?: { status: string; plan_name: string; max_children: number };
  recentAnnouncements: Array<{ id: string; title: string; content: string; created_at: string; author_name: string }>;
}
export const NurseryAdminDashboard: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const nurseryId = user?.activeMembership?.nurseryId;
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!nurseryId) return;
    let active = true;
    setLoading(true); setError('');
    apiFetch<DashboardStats>(`/api/nurseries/${nurseryId}/dashboard`)
      .then(data => { if (active) setStats(data); })
      .catch(err => { if (active) setError(err.message || 'تعذر تحميل تفاصيل اليوم'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [nurseryId, retry]);
  const percent = stats?.subscription ? Math.round(stats.activeChildrenCount / stats.subscription.max_children * 100) : 0;
  return <div className="space-y-6">
    <WelcomeBanner title={`أهلًا بك، ${user?.fullName.split(' ').slice(0, 2).join(' ') || ''}`} description="يوم جديد مليء بالخطوات الصغيرة. إليك ما يحدث في حضانتك اليوم.">
      <div className="welcome-actions"><button className="primary-button" onClick={() => onNavigate('admin_attendance')}><CalendarCheck size={18} />تسجيل الحضور</button><button className="secondary-button" onClick={() => onNavigate('admin_children')}><Users size={18} />أطفال الحضانة</button></div>
    </WelcomeBanner>
    {loading ? <div className="panel empty-state" role="status">جارٍ تجهيز تفاصيل يومك…</div> : error || !stats ? <div className="panel" role="alert"><p>{error || 'تعذر تحميل البيانات'}</p><button className="secondary-button mt-4" onClick={() => setRetry(retry + 1)}>إعادة المحاولة</button></div> : <>
      <section aria-labelledby="today-heading"><div className="section-heading"><h2 id="today-heading">حضانتك اليوم</h2><p>تفاصيل مهمة، بنظرة واحدة</p></div>
        <div className="stats-grid">
          <button className="stat-card mint" onClick={() => onNavigate('admin_children')}><span className="stat-label">أطفال الحضانة<Users size={21} /></span><span className="stat-number">{stats.activeChildrenCount}<small>طفل</small></span><small>{stats.subscription ? `من ${stats.subscription.max_children} مكانًا في الباقة` : 'الأطفال المقيدون حاليًا'}</small></button>
          <button className="stat-card sky" onClick={() => onNavigate('admin_attendance')}><span className="stat-label">حاضرون الآن<UserCheck size={21} /></span><span className="stat-number">{stats.attendanceToday.currentlyPresent}<small>طفل</small></span><small>{stats.attendanceToday.checkedOut} انصرفوا اليوم</small></button>
          <button className="stat-card peach" onClick={() => onNavigate('admin_billing')}><span className="stat-label">مصروفات مستحقة<Wallet size={21} /></span><span className="stat-number">{(stats.outstandingBalancePiastres / 100).toLocaleString('ar-EG')}<small>ج.م</small></span><small>متبقي التحصيل من أولياء الأمور</small></button>
          <button className="stat-card lavender" onClick={() => onNavigate('admin_classrooms')}><span className="stat-label">فصول الحضانة<BookOpen size={21} /></span><span className="stat-number">{stats.classroomsCount}<small>فصول</small></span><small>{stats.reportsCountToday} تقارير نُشرت اليوم</small></button>
        </div>
      </section>
      {stats.subscription && percent >= 85 && <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-sm text-amber-900" role="status"><AlertCircle size={21} /><p>اقتربت الحضانة من سعتها: {stats.activeChildrenCount} طفل من {stats.subscription.max_children}. لزيادة السعة، تواصل مع إدارة المنصة.</p></div>}
      <div className="dashboard-columns">
        <section className="panel"><div className="section-heading"><div><h2>نبدأ من هنا</h2><p>مهامك اليومية، بخطوات بسيطة</p></div><Sprout size={24} className="text-teal-600" /></div><div className="quick-actions">
          {[{ tab: 'admin_attendance', title: 'الحضور والانصراف', detail: 'متابعة وصول الأطفال واستلامهم', icon: CalendarCheck, color: 'sky' }, { tab: 'admin_children', title: 'ملفات الأطفال', detail: 'البيانات والتسجيل وجهات الطوارئ', icon: Users, color: 'mint' }, { tab: 'admin_billing', title: 'المصروفات والإيصالات', detail: 'الفواتير والتحصيل في مكان واحد', icon: Wallet, color: 'peach' }, { tab: 'admin_announcements', title: 'تواصل مع الأهل', detail: 'إعلانات الحضانة وطلبات أولياء الأمور', icon: Megaphone, color: 'lavender' }].map(({ tab, title, detail, icon: Icon, color }) => <button key={tab} className="quick-action" onClick={() => onNavigate(tab)}><span className={`icon-tile ${color}`}><Icon size={21} /></span><span><strong>{title}</strong><small>{detail}</small></span></button>)}
        </div></section>
        <section className="panel"><div className="section-heading"><h2>من أخبار حضانتنا</h2><button className="text-button" onClick={() => onNavigate('admin_announcements')}>عرض الكل<ArrowLeft size={17} /></button></div>
          {!stats.recentAnnouncements.length ? <div className="empty-state"><Bell size={28} /><p>مساحة للأخبار الجميلة.</p><p>ستظهر إعلانات الحضانة هنا عند نشرها.</p></div> : stats.recentAnnouncements.map((ann, index) => <article key={ann.id} className="announcement-card"><span className={`icon-tile ${index % 2 ? 'sky' : 'peach'}`}><Bell size={20} /></span><div><h3>{ann.title}</h3><p className="line-clamp-2">{ann.content}</p><time dateTime={ann.created_at}>{new Date(ann.created_at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })}</time></div></article>)}
        </section>
      </div>
    </>}
  </div>;
};
