// Dashboard summary API client — aggregated overview for the home screen.
import { listAccounts, type Account } from './accounts'
import { apiFetch } from './api'
import { getAccessToken } from './auth'
import { listTransactions, type Transaction } from './transactions'

export interface MonthCashFlow {
  month: string // 'YYYY-MM'
  income: number
  expense: number
}

export interface DashboardSummary {
  /**
   * Assets − debts in THB: foreign accounts and holdings at today's rate (left
   * out when there is none), plus holdings in no account.
   */
  netWorth: number
  totalAssets: number
  /** Positive figure. */
  totalDebt: number
  /** Current month income − expense (proxy for the monthly net-worth delta). */
  monthDelta: number
  /** Last 6 calendar months, oldest first, zero-filled. */
  cashFlow: MonthCashFlow[]
  /** Every account; sent when asked for (see loadHomeScreen). */
  accounts?: Account[]
  /** The newest transactions; sent when asked for (see loadHomeScreen). */
  recentTransactions?: Transaction[]
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>('/dashboard/summary', {
    token: getAccessToken() ?? undefined,
  })
}

/** How many recent transactions the home screen lists. */
export const HOME_RECENT = 4

export interface HomeScreen {
  summary: DashboardSummary
  accounts: Account[]
  /** The newest HOME_RECENT transactions. */
  recent: Transaction[]
}

// Whether the server sends the home screen's extras with the summary; null
// until its first answer. A server from before them is asked separately, in
// parallel, from then on (until the page reloads).
let serverSendsExtras: boolean | null = null

/** Forget what the server supports (tests). */
export function resetHomeScreen(): void {
  serverSendsExtras = null
}

/** Everything the home screen shows, in one request where the server allows. */
export async function loadHomeScreen(): Promise<HomeScreen> {
  if (serverSendsExtras === false) {
    const [summary, accounts, recent] = await Promise.all([
      getDashboardSummary(),
      listAccounts(),
      listTransactions(HOME_RECENT),
    ])
    return { summary, accounts, recent: recent.slice(0, HOME_RECENT) }
  }
  const summary = await apiFetch<DashboardSummary>(
    `/dashboard/summary?accounts=true&recent=${HOME_RECENT}`,
    { token: getAccessToken() ?? undefined },
  )
  serverSendsExtras = summary.accounts !== undefined && summary.recentTransactions !== undefined
  const [accounts, recent] = await Promise.all([
    summary.accounts ?? listAccounts(),
    summary.recentTransactions ?? listTransactions(HOME_RECENT),
  ])
  return { summary, accounts, recent: recent.slice(0, HOME_RECENT) }
}
