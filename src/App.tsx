import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AppShell, MoreMenu } from './components/AppShell'
import { Button } from './components/ui'
import { configuredStore, DataProvider, useData } from './data/DataProvider'
import { ActivitiesPage } from './pages/ActivitiesPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { BudgetPage } from './pages/BudgetPage'
import { ConnectionDetailPage } from './pages/ConnectionDetailPage'
import { ConnectionsPage } from './pages/ConnectionsPage'
import { DashboardPage } from './pages/DashboardPage'
import { DatesPage } from './pages/DatesPage'
import { LoginPage, MfaChallengePage, SetupRequiredPage } from './pages/LoginPage'
import { PipelinePage } from './pages/PipelinePage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { TasksPage } from './pages/TasksPage'

function FullScreenMessage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center text-sm text-stone-600">{children}</div>
}

function Gate() {
  const { authReady, user, data, loadError, reload, store } = useData()

  if (!authReady) return <FullScreenMessage>Loading…</FullScreenMessage>
  if (!user) return <LoginPage />
  if (user.mfaPending) return <MfaChallengePage />
  if (loadError && !data) {
    return (
      <FullScreenMessage>
        <p role="alert">{loadError}</p>
        <div className="flex gap-2">
          <Button onClick={() => void reload()}>Try again</Button>
          {store.mode === 'supabase' && (
            <Button variant="secondary" onClick={() => void store.signOut()}>
              Sign out
            </Button>
          )}
        </div>
      </FullScreenMessage>
    )
  }
  if (!data) return <FullScreenMessage>Loading your data…</FullScreenMessage>

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="connections" element={<ConnectionsPage />} />
        <Route path="connections/:id" element={<ConnectionDetailPage />} />
        <Route path="pipeline" element={<PipelinePage />} />
        <Route path="dates" element={<DatesPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="activities" element={<ActivitiesPage />} />
        <Route path="budget" element={<BudgetPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/:section" element={<SettingsPage />} />
        <Route path="more" element={<MoreMenu />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export function App() {
  if (!configuredStore) return <SetupRequiredPage />
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <DataProvider store={configuredStore}>
        <Gate />
      </DataProvider>
    </BrowserRouter>
  )
}
