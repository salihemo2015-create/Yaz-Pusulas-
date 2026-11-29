import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/Primitives';
import type { UserRole } from './shared/types';

import {
  ForgotPasswordPage,
  InitialTeacherSetupPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  TeacherLoginPage,
} from './pages/auth/AuthPages';
import {
  NotFoundPage,
  NotificationsPage,
  ProfilePage,
  UnauthorizedPage,
} from './pages/shared/SharedPages';
import { SystemStatusPage } from './pages/admin/SystemStatusPage';
import { DemoPage } from './pages/demo/DemoPage';

import { StudentDashboardPage } from './pages/student/StudentDashboardPage';
import {
  AssignmentDetailsPage,
  WeeklyAssignmentsPage,
} from './pages/student/StudentAssignmentsPages';
import {
  OcrReviewPage,
  PhotoUploadPage,
  WritingEditorPage,
} from './pages/student/StudentWritingPages';
import {
  MyHistoryPage,
  MyProgressPage,
  MyResultsPage,
  MySubmissionsPage,
  SubmissionDetailsPage,
} from './pages/student/StudentSubmissionsPages';

import {
  ClassManagementPage,
  StudentManagementPage,
  TeacherDashboardPage,
} from './pages/teacher/TeacherDashboardPage';
import {
  AssignmentFormPage,
  AssignmentManagementPage,
} from './pages/teacher/TeacherAssignmentPages';
import {
  AssignmentResultsPage,
  SubmissionReviewPage,
  TeacherStudentDetailPage,
} from './pages/teacher/TeacherReviewPages';
import {
  AiEvaluationQueuePage,
  RankingManagementPage,
  ReportsPage,
  StudentProgressTeacherPage,
} from './pages/teacher/TeacherOperationsPages';
import {
  AiSettingsPage,
  GeneralSettingsPage,
  RubricSettingsPage,
} from './pages/teacher/TeacherSettingsPages';
import { TeacherSecurityPage } from './pages/teacher/TeacherSecurityPage';

function HomeRedirect() {
  const { user, bootstrapStatus, loading } = useAuth();
  if (loading) {
    return (
      <div className="mx-auto max-w-md py-20">
        <LoadingState label="YazıPusulası hazırlanıyor..." />
      </div>
    );
  }
  if (!user) {
    if (bootstrapStatus && !bootstrapStatus.teacherBootstrapped) {
      return <Navigate to="/giris" replace />;
    }
    return <Navigate to="/giris" replace />;
  }
  return <Navigate to={user.role === 'teacher' || user.role === 'admin' ? '/ogretmen' : '/ogrenci'} replace />;
}

function ProtectedShell({
  roles,
  requireAiTools = false,
  children,
}: {
  roles?: UserRole[];
  requireAiTools?: boolean;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="mx-auto max-w-md py-20">
        <LoadingState label="Oturum doğrulanıyor..." />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/giris" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/yetkisiz" replace />;
  }
  if (requireAiTools && !user.canUseAiTools) {
    return <Navigate to="/yetkisiz" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />

          {/* Public Auth Routes */}
          <Route path="/giris" element={<LoginPage />} />
          <Route path="/kayit" element={<RegisterPage />} />
          <Route path="/sifremi-unuttum" element={<ForgotPasswordPage />} />
          <Route path="/sifre-sifirla" element={<ResetPasswordPage />} />
          <Route path="/ogretmen-girisi" element={<TeacherLoginPage />} />
          <Route path="/kurulum" element={<InitialTeacherSetupPage />} />
          <Route
            path="/demo"
            element={
              <ProtectedShell roles={['teacher', 'admin']} requireAiTools>
                <DemoPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/sistem-durumu"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <SystemStatusPage />
              </ProtectedShell>
            }
          />
          <Route path="/yetkisiz" element={<UnauthorizedPage />} />

          {/* Shared Authenticated Routes */}
          <Route
            path="/profil"
            element={
              <ProtectedShell>
                <ProfilePage />
              </ProtectedShell>
            }
          />
          <Route
            path="/bildirimler"
            element={
              <ProtectedShell>
                <NotificationsPage />
              </ProtectedShell>
            }
          />

          {/* Student Panel Routes */}
          <Route
            path="/ogrenci"
            element={
              <ProtectedShell roles={['student']}>
                <StudentDashboardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/odevler"
            element={
              <ProtectedShell roles={['student']}>
                <WeeklyAssignmentsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/odevler/:id"
            element={
              <ProtectedShell roles={['student']}>
                <AssignmentDetailsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/yaz/:id"
            element={
              <ProtectedShell roles={['student']}>
                <WritingEditorPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/fotograf/:id"
            element={
              <ProtectedShell roles={['student']}>
                <PhotoUploadPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/ocr/:id"
            element={
              <ProtectedShell roles={['student']}>
                <OcrReviewPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/teslimlerim"
            element={
              <ProtectedShell roles={['student']}>
                <MySubmissionsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/sonuclarim"
            element={
              <ProtectedShell roles={['student']}>
                <MyResultsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/gelisimim"
            element={
              <ProtectedShell roles={['student']}>
                <MyProgressPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/gecmisim"
            element={
              <ProtectedShell roles={['student']}>
                <MyHistoryPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogrenci/teslim/:submissionId"
            element={
              <ProtectedShell roles={['student', 'teacher', 'admin']}>
                <SubmissionDetailsPage />
              </ProtectedShell>
            }
          />

          {/* Teacher Ahmet Hoca Panel Routes */}
          <Route
            path="/ogretmen"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <TeacherDashboardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/siniflar"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <ClassManagementPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/ogrenciler"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <StudentManagementPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/ogrenciler/:studentId"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <TeacherStudentDetailPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/odevler"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <AssignmentManagementPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/odevler/yeni"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <AssignmentFormPage mode="create" />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/odevler/:id/duzenle"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <AssignmentFormPage mode="edit" />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/odevler/:id/sonuclar"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <AssignmentResultsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/inceleme/:submissionId"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <SubmissionReviewPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/kuyruk"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <AiEvaluationQueuePage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/siralamalar"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <RankingManagementPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/ogrenci-gelisimi"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <StudentProgressTeacherPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/raporlar"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <ReportsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/rubrik"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <RubricSettingsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/yapay-zeka"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <AiSettingsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/guvenlik"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <TeacherSecurityPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/ogretmen/ayarlar"
            element={
              <ProtectedShell roles={['teacher', 'admin']}>
                <GeneralSettingsPage />
              </ProtectedShell>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
