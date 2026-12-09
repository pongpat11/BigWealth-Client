import { Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { RequireAuth } from '@/components/auth/RequireAuth'
import { AppShell } from '@/components/layout/AppShell'
import { PageFallback } from '@/components/layout/PageFallback'
import {
  AccountDetail,
  Accounts,
  Budgets,
  Categories,
  Dashboard,
  Debts,
  Export,
  Goals,
  HoldingDetail,
  ImportTransactions,
  Labels,
  Login,
  More,
  NotFound,
  Portfolio,
  Recurring,
  Reports,
  Settings,
  Transactions,
} from '@/pages/lazy'

// Every app screen requires a session (RequireAuth). Unauthenticated visitors
// are redirected to /login and returned to their target after signing in.
// Screens load on demand (pages/lazy.ts); AppShell has its own Suspense so the
// navigation stays put while a screen loads.
function App() {
  return (
    <Suspense fallback={<PageFallback />}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/transactions/import" element={<ImportTransactions />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/labels" element={<Labels />} />
          <Route path="/portfolio" element={<Portfolio />} />
          <Route path="/portfolio/:id" element={<HoldingDetail />} />
          <Route path="/budgets" element={<Budgets />} />
          <Route path="/more" element={<More />} />
          <Route path="/recurring" element={<Recurring />} />
          <Route path="/goals" element={<Goals />} />
          <Route path="/debts" element={<Debts />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/export" element={<Export />} />
          <Route path="/accounts" element={<Accounts />} />
          <Route path="/accounts/:id" element={<AccountDetail />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
    </Suspense>
  )
}

export default App
