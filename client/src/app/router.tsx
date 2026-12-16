import * as React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppShell } from '@/components/layout/app-shell';
import { ProtectedRoute } from '@/features/auth/components/protected-route';
import { Loader2 } from 'lucide-react';

const DashboardPage = React.lazy(() => import('@/pages/dashboard'));
const WorkflowsPage = React.lazy(() => import('@/pages/workflows'));
const WorkflowEditorPage = React.lazy(() => import('@/pages/workflow-editor'));
const SettingsPage = React.lazy(() => import('@/pages/settings'));
const LoginPage = React.lazy(() => import('@/pages/login'));
const RegisterPage = React.lazy(() => import('@/pages/register'));
const NotFoundPage = React.lazy(() => import('@/pages/not-found'));

function PageLoader(): React.JSX.Element {
  return (
    <div className="flex h-[60vh] w-full items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}

export function AppRouter(): React.JSX.Element {
  return (
    <React.Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Public Routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        {/* Protected App Routes */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="workflows" element={<WorkflowsPage />} />
          <Route path="workflows/:id/edit" element={<WorkflowEditorPage />} />
          <Route path="workflows/new" element={<WorkflowEditorPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        {/* 404 & Fallback */}
        <Route path="/404" element={<NotFoundPage />} />
        <Route path="*" element={<Navigate to="/404" replace />} />
      </Routes>
    </React.Suspense>
  );
}
