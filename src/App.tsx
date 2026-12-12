import React, { useState, useEffect } from 'react';
import { DaylightTheme } from './components/common/DaylightTheme';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/common/Navbar';
import { LoginView } from './components/auth/LoginView';
import { RegisterView } from './components/auth/RegisterView';
import { PlatformOwnerDashboard } from './components/platform/PlatformOwnerDashboard';
import { NurseryAdminDashboard } from './components/admin/NurseryAdminDashboard';
import { SettingsManager } from './components/admin/SettingsManager';
import { ChildrenManager } from './components/admin/ChildrenManager';
import { ClassroomsManager } from './components/admin/ClassroomsManager';
import { BillingManager } from './components/admin/BillingManager';
import { AnnouncementsManager } from './components/admin/AnnouncementsManager';
import { ParentRequestsManager } from './components/admin/ParentRequestsManager';
import { TeacherWorkspace } from './components/teacher/TeacherWorkspace';
import { ParentPortal } from './components/parent/ParentPortal';
import { TripDriverView } from './components/driver/TripDriverView';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { BootStartup } from './components/common/BootStartup';

const AppContent: React.FC = () => {
  const { user, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('');
  const [showRegister, setShowRegister] = useState(false);
  const [bootFinished, setBootFinished] = useState(false);

  // Synchronize default tab on role/membership change
  useEffect(() => {
    if (!user) return;
    if (user.isPlatformOwner && !user.activeMembership) {
      setCurrentTab('platform_nurseries');
    } else if (user.activeMembership?.role === 'admin') {
      setCurrentTab('admin_dashboard');
    } else if (user.activeMembership?.role === 'teacher') {
      setCurrentTab('teacher_attendance');
    } else if (user.activeMembership?.role === 'parent') {
      setCurrentTab('parent_timeline');
    } else if (user.activeMembership?.role === 'driver') {
      setCurrentTab('driver_trips');
    }
  }, [user?.id, user?.activeMembership?.id]);

  if (loading) return <BootStartup onFinished={() => setBootFinished(true)} />;

  const appView = !user ? (
    showRegister ? <RegisterView onBackToLogin={() => setShowRegister(false)} /> : <LoginView onRegister={() => setShowRegister(true)} />
  ) : (() => {
    const isPlatformOwner = user.isPlatformOwner && !user.activeMembership;
    const role = user.activeMembership?.role;
    return (
    <div className="app-shell font-sans" dir="rtl">
      {/* Top Navbar */}
      <Navbar currentTab={currentTab} onTabChange={setCurrentTab} />

      {/* Main Viewport Container */}
      <main id="main-content" tabIndex={-1} className="app-main" key={`${user.id}-${user.activeMembership?.id || 'platform'}`}>
        {isPlatformOwner ? (
          <PlatformOwnerDashboard activeSubTab={currentTab} />
        ) : role === 'admin' ? (
          <>
            {currentTab === 'admin_dashboard' && <NurseryAdminDashboard onNavigate={setCurrentTab} />}
            {currentTab === 'admin_children' && <ChildrenManager />}
            {currentTab === 'admin_classrooms' && <ClassroomsManager />}
            {currentTab === 'admin_attendance' && <TeacherWorkspace activeTab="teacher_attendance" />}
            {currentTab === 'admin_billing' && <BillingManager />}
            {currentTab === 'admin_announcements' && (
              <div className="space-y-6">
                <AnnouncementsManager />
                <ParentRequestsManager />
              </div>
            )}
            {currentTab === 'admin_settings' && <SettingsManager />}
          </>
        ) : role === 'teacher' ? (
          currentTab === 'teacher_announcements' ? <AnnouncementsManager /> : <TeacherWorkspace activeTab={currentTab} />
        ) : role === 'driver' ? (
          <TripDriverView />
        ) : role === 'parent' ? (
          <ParentPortal activeTab={currentTab} />
        ) : (
          <div className="p-8 text-center text-xs text-neutral-500">
            يرجى اختيار عضوية الحضانة من شريط التنقل العلوي
          </div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="app-footer no-print">
          <span>حضانتي · معًا، نرعى التفاصيل الصغيرة</span>
          <span>بتوقيت القاهرة · جميع المبالغ بالجنيه المصري</span>
      </footer>
    </div>
    );
  })();

  return (
    <>
      <div className={!bootFinished ? 'app-under-boot' : undefined} aria-hidden={!bootFinished}>
        {appView}
      </div>
      {!bootFinished && <BootStartup onFinished={() => setBootFinished(true)} />}
    </>
  );
};

export default function App() {
  return <AppErrorBoundary><DaylightTheme><AuthProvider><AppContent /></AuthProvider></DaylightTheme></AppErrorBoundary>;
}
