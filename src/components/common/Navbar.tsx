import { useDaylight } from './DaylightTheme';
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { WeatherForecast } from './WeatherForecast';
import { Building2, LayoutDashboard, Users, BookOpen, CalendarCheck, Wallet, Megaphone, Heart, FileText, MessageCircle, LogOut, Menu, X, ChevronDown, Bus, MapPin, Settings, Maximize2, Minimize2 } from 'lucide-react';
import { BrandLogo } from './Brand';
import { cairoDate } from '../../utils/daylight';
import { formatArabicDate } from '../../utils/format';
import { NotificationBell } from './NotificationBell';

export const Navbar: React.FC<{ currentTab: string; onTabChange: (tab: string) => void; onPresent?: () => void; presenting?: boolean }> = ({ currentTab, onTabChange, onPresent, presenting }) => {
  const { user, logout, switchMembership } = useAuth();
  const daylight = useDaylight();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [membershipOpen, setMembershipOpen] = useState(false);
  const [accountError, setAccountError] = useState('');
  const membershipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!membershipOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (membershipRef.current && !membershipRef.current.contains(event.target as Node)) {
        setMembershipOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMembershipOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [membershipOpen]);

  if (!user) return null;
  const owner = user.isPlatformOwner && !user.activeMembership;
  const role = user.activeMembership?.role;
  const links = owner ? [
    { id: 'platform_nurseries', label: 'الحضانات والاشتراكات', short: 'الحضانات', icon: Building2, color: 'sky' },
    { id: 'platform_plans', label: 'باقات الاشتراك', short: 'الباقات', icon: Wallet, color: 'peach' },
    { id: 'platform_audit', label: 'سجل العمليات', short: 'السجل', icon: FileText, color: 'lavender' },
  ] : role === 'admin' ? [
    { id: 'admin_dashboard', label: 'نظرة على اليوم', short: 'اليوم', icon: LayoutDashboard, color: 'mint' },
    { id: 'admin_children', label: 'أطفال الحضانة', short: 'الأطفال', icon: Users, color: 'sky' },
    { id: 'admin_classrooms', label: 'الفصول والمعلمات', short: 'الفصول', icon: BookOpen, color: 'peach' },
    { id: 'admin_attendance', label: 'الحضور والانصراف', short: 'الحضور', icon: CalendarCheck, color: 'lavender' },
    { id: 'admin_billing', label: 'المصروفات والإيصالات', short: 'المصروفات', icon: Wallet, color: 'cream' },
    { id: 'admin_trips', label: 'رحلات النقل', short: 'الرحلات', icon: Bus, color: 'sky' },
    { id: 'admin_announcements', label: 'الإعلانات والطلبات', short: 'الإعلانات', icon: Megaphone, color: 'mint' },
    { id: 'admin_settings', label: 'الإعدادات والفريق', short: 'الإعدادات', icon: Settings, color: 'sky' },
  ] : role === 'teacher' ? [
    { id: 'teacher_attendance', label: 'الحضور والانصراف', short: 'الحضور', icon: CalendarCheck, color: 'lavender' },
    { id: 'teacher_reports', label: 'التقارير اليومية', short: 'التقارير', icon: BookOpen, color: 'peach' },
    { id: 'teacher_announcements', label: 'إعلانات الفصل', short: 'الإعلانات', icon: Megaphone, color: 'mint' },
  ] : role === 'driver' ? [
    { id: 'driver_trips', label: 'رحلات النقل', short: 'الرحلات', icon: Bus, color: 'sky' },
  ] : [
    { id: 'parent_timeline', label: 'يوميات طفلي', short: 'يومياتي', icon: Heart, color: 'mint' },
    { id: 'parent_tracking', label: 'تتبع الحافلة', short: 'الحافلة', icon: MapPin, color: 'sky' },
    { id: 'parent_billing', label: 'المصروفات والإيصالات', short: 'المصروفات', icon: Wallet, color: 'peach' },
    { id: 'parent_requests', label: 'الغياب وبيانات الطوارئ', short: 'الطلبات', icon: MessageCircle, color: 'lavender' },
    { id: 'parent_announcements', label: 'إعلانات الحضانة', short: 'الإعلانات', icon: Megaphone, color: 'cream' },
  ];
  const roleLabel = owner ? 'إدارة المنصة' : role === 'admin' ? 'إدارة الحضانة' : role === 'teacher' ? 'المعلمة' : role === 'driver' ? 'السائق' : 'ولي الأمر';
  const hasMultipleMemberships = (user.memberships?.length ?? 0) > 1;
  function navigate(id: string) { onTabChange(id); setMobileOpen(false); window.scrollTo({ top: 0, behavior: 'instant' }); }
  const nav = <>{links.map(({ id, label, icon: Icon, color }) => <button key={id} className={`nav-link ${currentTab === id ? 'active' : ''}`} aria-current={currentTab === id ? 'page' : undefined} onClick={() => navigate(id)}><span className={`nav-icon ${color}`} aria-hidden="true"><Icon size={18} /></span><span>{label}</span>{currentTab === id && <span className="active-dot" />}</button>)}</>;
  const quickLinks = links.slice(0, 4);
  const hasMoreLinks = links.length > 4;
  return <>
    <a className="skip-link" href="#main-content">انتقل إلى المحتوى</a>
    <aside className="app-sidebar no-print">
    <button className="brand" onClick={() => navigate(links[0].id)} aria-label="حضانتي، الصفحة الرئيسية"><BrandLogo /></button>
      <div className="sidebar-context"><span className="eyebrow">مساحة العمل</span><strong>{user.activeMembership?.nurseryName || 'إدارة منصة حضانتي'}</strong><span className="role-badge">{roleLabel}</span></div>
      <nav aria-label="القائمة الرئيسية">{nav}</nav>
      <div className="sidebar-footer">صُنع لأيام مليئة بالحياة <Heart size={14} /></div>
    </aside>
    <header className="app-topbar no-print">
      <div className="topbar-title"><span className="mobile-brand"><BrandLogo className="brand-logo-sm" /></span><span className="topbar-kicker">{user.activeMembership?.nurseryName || 'إدارة منصة حضانتي'} <span className="topbar-kicker-dot" /> {roleLabel}</span><strong className="desktop-greeting">{daylight.greeting}</strong><time className="topbar-date" dateTime={cairoDate()}>{formatArabicDate(cairoDate())}</time></div>
      <div className="topbar-weather"><WeatherForecast compact /></div><div className="topbar-actions">
        {onPresent && (
          <button
            className="fullscreen-button"
            type="button"
            onClick={onPresent}
            aria-pressed={Boolean(presenting)}
            aria-label={presenting ? 'الخروج من العرض بملء الشاشة' : 'عرض المحتوى بملء الشاشة'}
            title={presenting ? 'إنهاء العرض (Esc)' : 'عرض بملء الشاشة'}
          >
            {presenting ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            <span>{presenting ? 'إنهاء العرض' : 'ملء الشاشة'}</span>
          </button>
        )}
        <NotificationBell onNavigate={navigate} />
        <div className="profile-chip"><span className="profile-avatar">{user.fullName.charAt(0)}</span><span><strong>{user.fullName}</strong><small>{roleLabel}</small></span></div>
        <button className="logout-button" onClick={logout} aria-label="تسجيل الخروج" title="تسجيل الخروج"><LogOut size={18} /><span>خروج</span></button>
      </div>
    </header>
    {(hasMultipleMemberships || accountError) && (
      <div className="workspace-tools no-print">
        <span className="workspace-name"><Building2 size={16} />{user.activeMembership?.nurseryName || 'إدارة المنصة'}</span>
        <div className="workspace-tool-actions">
          {hasMultipleMemberships && (
            <div className="membership-picker" ref={membershipRef}>
              <button className="text-button" onClick={() => setMembershipOpen(!membershipOpen)} aria-expanded={membershipOpen}>
                تبديل العضوية<ChevronDown size={16} />
              </button>
              {membershipOpen && (
                <div className="membership-menu">
                  {user.memberships.map(m => (
                    <button key={m.id} onClick={async () => { try { await switchMembership(m.nurseryId, m.role); setMembershipOpen(false); setAccountError(''); } catch { setAccountError('تعذر تبديل العضوية. حاول مرة أخرى.'); } }}>
                      <strong>{m.nurseryName}</strong>
                      <small>{m.role === 'admin' ? 'إدارة الحضانة' : m.role === 'teacher' ? 'معلمة' : m.role === 'driver' ? 'سائق' : 'ولي أمر'}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {accountError && <p role="alert">{accountError}</p>}
      </div>
    )}
    <nav id="mobile-navigation" aria-label="التنقل على الهاتف" className="mobile-navigation mobile-tabbar no-print">
      {quickLinks.map(({ id, short, icon: Icon, color }) => <button key={id} className={`nav-link ${currentTab === id ? 'active' : ''}`} aria-current={currentTab === id ? 'page' : undefined} onClick={() => navigate(id)}><span className={`nav-icon ${color}`} aria-hidden="true"><Icon size={18} /></span><span>{short}</span></button>)}
      {hasMoreLinks && <button className={`nav-link ${mobileOpen ? 'active' : ''}`} aria-expanded={mobileOpen} aria-controls="mobile-drawer" onClick={() => setMobileOpen(!mobileOpen)}><span className="nav-icon lavender" aria-hidden="true"><Menu size={18} /></span><span>المزيد</span></button>}
    </nav>
    {mobileOpen && (
      <div className="mobile-drawer no-print" id="mobile-drawer" role="dialog" aria-modal="true" aria-label="كل الصفحات">
        <button className="mobile-drawer-veil" aria-label="إغلاق القائمة" onClick={() => setMobileOpen(false)} />
        <div className="mobile-drawer-card">
          <div className="mobile-drawer-head"><strong>كل الصفحات</strong><button className="drawer-close" onClick={() => setMobileOpen(false)} aria-label="إغلاق"><X size={18} /></button></div>
          <div className="mobile-drawer-grid">{nav}</div>
        </div>
      </div>
    )}
  </>;
};
