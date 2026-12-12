import React, { useState, useEffect, useRef } from 'react';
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
import { AutoSignOut } from './components/common/AutoSignOut';
import { SignInTransition } from './components/common/SignInTransition';
import { NurserySetupWizard } from './components/admin/NurserySetupWizard';
import { isNurserySetupRequested, completeNurserySetup, SETUP_EVENT } from './utils/onboarding';

const AppContent: React.FC = () => {
  const { user, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('');
  const [showRegister, setShowRegister] = useState(false);
  const [bootFinished, setBootFinished] = useState(false);
  const [signInVeil, setSignInVeil] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const wasLoggedOut = useRef(false);

  // New nurseries land in the guided setup until it is finished or skipped.
  useEffect(() => {
    if (!user) { setSetupOpen(false); return; }
    if (user.activeMembership?.role === 'admin' && isNurserySetupRequested()) setSetupOpen(true);
  }, [user?.id, user?.activeMembership?.id]);

  useEffect(() => {
    const start = () => setSetupOpen(true);
    window.addEventListener(SETUP_EVENT, start);
    return () => window.removeEventListener(SETUP_EVENT, start);
  }, []);

  // A calm welcome veil after a fresh sign-in, not after a reload.
  useEffect(() => {
    if (loading) return;
    if (!user) {
      wasLoggedOut.current = true;
      setSignInVeil(false);
      return;
    }
    if (wasLoggedOut.current) {
      wasLoggedOut.current = false;
      setSignInVeil(true);
    }
  }, [loading, user]);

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

  // One boot screen only. Rendering it again when auth resolves restarts the film.
  const appView = loading ? null : !user ? (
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
          setupOpen && user.activeMembership ? (
            <NurserySetupWizard
              nurseryId={user.activeMembership.nurseryId}
              nurseryName={user.activeMembership.nurseryName || ''}
              onFinish={() => { completeNurserySetup(); setSetupOpen(false); setCurrentTab('admin_dashboard'); }}
            />
          ) : (
          <>
            {currentTab === 'admin_dashboard' && <NurseryAdminDashboard onNavigate={setCurrentTab} />}
            {currentTab === 'admin_children' && <ChildrenManager />}
            {currentTab === 'admin_classrooms' && <ClassroomsManager />}
            {currentTab === 'admin_attendance' && <TeacherWorkspace activeTab="teacher_attendance" />}
            {currentTab === 'admin_billing' && <BillingManager />}
            {currentTab === 'admin_trips' && <TripDriverView />}
            {currentTab === 'admin_announcements' && (
              <div className="space-y-6">
                <AnnouncementsManager />
                <ParentRequestsManager />
              </div>
            )}
            {currentTab === 'admin_settings' && <SettingsManager />}
          </>
          )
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
      <div className={`app-stage${!bootFinished ? ' app-under-boot' : ''}`} aria-hidden={!bootFinished}>
        {appView}
      </div>
      {signInVeil && user && <SignInTransition name={user.fullName.split(' ')[0]} onDone={() => setSignInVeil(false)} />}
      {!bootFinished && <BootStartup onFinished={() => setBootFinished(true)} />}
      <AutoSignOut />
    </>
  );
};

export default function App() {
  return <AppErrorBoundary><DaylightTheme><AuthProvider><AppContent /></AuthProvider></DaylightTheme></AppErrorBoundary>;
}
