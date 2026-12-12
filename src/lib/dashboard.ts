// Dashboard summary API client — aggregated overview for the home screen.
import type { Account } from './accounts'
import { apiFetch } from './api'
import { getAccessToken } from './auth'
import type { Transaction } from './transactions'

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
  /** Every account; sent when asked for (see getHomeScreen). */
  accounts?: Account[]
  /** The newest transactions; sent when asked for (see getHomeScreen). */
  recentTransactions?: Transaction[]
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>('/dashboard/summary', {
    token: getAccessToken() ?? undefined,
  })
}

/** How many recent transactions the home screen lists. */
export const HOME_RECENT = 4

/**
 * The summary plus every account and the newest transactions, in one
 * request. A server from before the extras existed leaves them out; the
 * caller then asks for them separately.
 */
export async function getHomeScreen(): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>(`/dashboard/summary?accounts=true&recent=${HOME_RECENT}`, {
    token: getAccessToken() ?? undefined,
  })
}
