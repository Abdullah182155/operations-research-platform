import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from './i18n';
import { ToastProvider } from './components/Toast';
import { AuthProvider, useAuth } from './app/AuthContext';
import { AppShell } from './app/AppShell';
import { LoadingState } from './components/Overlays';
import { LoginPage } from './features/auth/LoginPage';
import { OverviewPage } from './features/overview/OverviewPage';
import { OrdersPage } from './features/orders/OrdersPage';
import { ImportsPage } from './features/orders/ImportsPage';
import { CustomersLocationsPage } from './features/orders/CustomersLocationsPage';
import { FleetPage } from './features/fleet/FleetPage';
import { PlanningPage } from './features/planning/PlanningPage';
import { SettingsPage } from './features/settings/SettingsPage';
import {
  ExecutionPlaceholderPage,
  ReportsPlaceholderPage,
} from './features/placeholders/Stage2Placeholders';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <LoadingState />;
  if (!me) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="imports" element={<ImportsPage />} />
        <Route path="customers" element={<CustomersLocationsPage />} />
        <Route path="fleet" element={<FleetPage />} />
        <Route path="planning" element={<PlanningPage />} />
        <Route path="execution" element={<ExecutionPlaceholderPage />} />
        <Route path="reports" element={<ReportsPlaceholderPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
