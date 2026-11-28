import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { usePWA } from './hooks/usePWA';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import PWAStatusBanner from './components/PWAStatusBanner';
import RegisterModal from './components/RegisterModal';
import LoginModal from './components/LoginModal';
import PortalIssueModal from './components/PortalIssueModal';
import LandingPage from './pages/LandingPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage'));
const AdminLayout = lazy(() => import('./components/admin/AdminLayout'));
const AdminOverviewPage = lazy(() => import('./pages/admin/AdminOverviewPage'));
const AdminApprovalsPage = lazy(() => import('./pages/admin/AdminApprovalsPage'));
const AdminAccountsPage = lazy(() => import('./pages/admin/AdminAccountsPage'));
const AdminReportsPage = lazy(() => import('./pages/admin/AdminReportsPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));

function AppShell() {
  const location = useLocation();
  // Signed-in workspaces bring their own header; the admin sign-in page keeps the public one.
  const isWorkspace = /^\/(dashboard|admin(?!\/login))(\/|$)/.test(location.pathname);

  const [showRegister, setShowRegister] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [loginStep, setLoginStep] = useState('');
  const [showReportIssue, setShowReportIssue] = useState(false);

  const { user } = useAuth();
  const { isOnline, canInstall, installApp, queue, syncMessage, retryQueued, discardQueued } = usePWA(user?.id);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <PWAStatusBanner
        isOnline={isOnline}
        queue={queue}
        syncMessage={syncMessage}
        onRetry={retryQueued}
        onDiscard={discardQueued}
      />
      {!isWorkspace && (
        <Navbar
          onOpenRegister={() => setShowRegister(true)}
          onOpenLogin={() => setShowLogin(true)}
          canInstall={canInstall}
          onInstallApp={installApp}
        />
      )}

      <div style={{ flex: 1 }}>
        <Suspense fallback={<div style={{ padding: '60px 24px', textAlign: 'center' }}>Loading City Fix workspace...</div>}>
        <Routes>
          <Route
            path="/"
            element={
              <LandingPage
                onOpenRegister={() => setShowRegister(true)}
                onOpenReportIssue={() => setShowReportIssue(true)}
              />
            }
          />
          <Route
            path="/dashboard/*"
            element={
              <DashboardPage
                onOpenReportIssue={() => setShowReportIssue(true)}
                canInstall={canInstall}
                onInstallApp={installApp}
              />
            }
          />
          <Route path="/privacy" element={<PrivacyPage onOpenReportIssue={() => setShowReportIssue(true)} />} />
          <Route
            path="/admin/login"
            element={
              <AdminLoginPage
                onForgotPassword={() => {
                  setLoginStep('request');
                  setShowLogin(true);
                }}
              />
            }
          />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminOverviewPage />} />
            <Route path="approvals" element={<AdminApprovalsPage />} />
            <Route path="accounts" element={<AdminAccountsPage />} />
            <Route path="reports" element={<AdminReportsPage />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </div>

      {!isWorkspace && <Footer />}

      <RegisterModal
        open={showRegister}
        onClose={() => setShowRegister(false)}
        onSwitchToLogin={() => {
          setShowRegister(false);
          setShowLogin(true);
        }}
      />

      <LoginModal
        open={showLogin}
        initialStep={loginStep}
        onClose={() => {
          setShowLogin(false);
          setLoginStep('');
        }}
        onSwitchToRegister={() => {
          setShowLogin(false);
          setLoginStep('');
          setShowRegister(true);
        }}
      />

      <PortalIssueModal open={showReportIssue} onClose={() => setShowReportIssue(false)} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
}
