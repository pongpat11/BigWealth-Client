import { lazy, type ComponentType } from 'react'

// Each screen is its own chunk, so the first load only parses the screen you
// open (charts, the CSV importer and so on come later). After the app is up,
// prefetchPages() fetches the rest in the background: the service worker then
// has every screen cached for offline use, and switching screens stays instant.

const loaders: (() => Promise<unknown>)[] = []

// After a deploy, an open tab may ask for a chunk hash that no longer exists.
// Reload once to pick up the new build; if it fails again, let the route's
// error boundary show it.
const RELOAD_KEY = 'bw-chunk-reload'

function page<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
) {
  const importPage = () => load().then((m) => ({ default: m[name] }))
  loaders.push(importPage)
  return lazy(() =>
    importPage().then(
      (mod) => {
        sessionStorage.removeItem(RELOAD_KEY)
        return mod
      },
      (err: unknown) => {
        if (navigator.onLine && !sessionStorage.getItem(RELOAD_KEY)) {
          sessionStorage.setItem(RELOAD_KEY, '1')
          window.location.reload()
          return new Promise<never>(() => {}) // keep the fallback up until the reload
        }
        throw err
      },
    ),
  )
}

export const Login = page(() => import('./Login'), 'Login')
export const Dashboard = page(() => import('./Dashboard'), 'Dashboard')
export const Transactions = page(() => import('./Transactions'), 'Transactions')
export const ImportTransactions = page(() => import('./ImportTransactions'), 'ImportTransactions')
export const Categories = page(() => import('./Categories'), 'Categories')
export const Labels = page(() => import('./Labels'), 'Labels')
export const Portfolio = page(() => import('./Portfolio'), 'Portfolio')
export const HoldingDetail = page(() => import('./HoldingDetail'), 'HoldingDetail')
export const Budgets = page(() => import('./Budgets'), 'Budgets')
export const More = page(() => import('./More'), 'More')
export const Recurring = page(() => import('./Recurring'), 'Recurring')
export const Goals = page(() => import('./Goals'), 'Goals')
export const Debts = page(() => import('./Debts'), 'Debts')
export const Reports = page(() => import('./Reports'), 'Reports')
export const Export = page(() => import('./Export'), 'Export')
export const Accounts = page(() => import('./Accounts'), 'Accounts')
export const AccountDetail = page(() => import('./AccountDetail'), 'AccountDetail')
export const Settings = page(() => import('./Settings'), 'Settings')
export const NotFound = page(() => import('./NotFound'), 'NotFound')

let prefetched = false

/** Fetch every screen's chunk when the browser is idle. Safe to call twice. */
export function prefetchPages(): void {
  if (prefetched) return
  prefetched = true
  const run = () => {
    for (const load of loaders) load().catch(() => {})
  }
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5000 })
  else setTimeout(run, 2000)
}
