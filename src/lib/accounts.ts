// Accounts API client. Each account (cash, bank, investment, debt) is scoped
// to the signed-in user.
import { apiFetch } from './api'
import { getAccessToken } from './auth'
import type { Currency } from '@/types'

export type AccountType = 'cash' | 'bank' | 'investment' | 'debt'
/** Debt accounts only. null/absent = not set, treated as a loan. */
export type DebtKind = 'loan' | 'credit_card'

export interface Account {
  id: string
  name: string
  institution: string | null
  type: AccountType
  currency: Currency
  /** Starting balance entered at setup. */
  balance: number
  /** What the account is worth (what to display): cash + holdings. */
  currentBalance: number
  /** Starting balance ± this account's transactions. Absent from older servers. */
  cashBalance?: number
  /** Market value of the holdings in this account, in its currency. */
  holdingsValue?: number
  /** Loan details for debt accounts. Absent/null when not set. */
  interestRate?: number | null // annual %
  minPayment?: number | null // per month
  originalAmount?: number | null // amount borrowed
  debtKind?: DebtKind | null
  /** Credit cards: limit, and the day of the month the statement closes. */
  creditLimit?: number | null
  statementDay?: number | null // 1-31
  /** Day of the month payment is due (any debt). */
  dueDay?: number | null // 1-31
  /** Debts: when the latest payment came in (ISO), or null. Server-computed. */
  lastPaymentAt?: string | null
  /** "#rrggbb" the user picked, or null (see accountColor). Absent from older servers. */
  color?: string | null
  /** Position within its type group; the server already returns accounts in order. */
  sortOrder?: number
  createdAt: string
}

export interface NewAccount {
  name: string
  type: AccountType
  institution?: string
  currency?: Currency
  balance?: number
  interestRate?: number | null
  minPayment?: number | null
  originalAmount?: number | null
  debtKind?: DebtKind | null
  creditLimit?: number | null
  statementDay?: number | null
  dueDay?: number | null
  /** "#rrggbb"; null clears it. */
  color?: string | null
}

export interface AccountEdit {
  name?: string
  type?: AccountType
  institution?: string
  currency?: Currency
  balance?: number
  interestRate?: number | null
  minPayment?: number | null
  originalAmount?: number | null
  debtKind?: DebtKind | null
  creditLimit?: number | null
  statementDay?: number | null
  dueDay?: number | null
  /** "#rrggbb"; null clears it. */
  color?: string | null
}

function auth() {
  return { token: getAccessToken() ?? undefined }
}

export async function listAccounts(): Promise<Account[]> {
  const { items } = await apiFetch<{ items: Account[] }>('/accounts', auth())
  return items
}

export async function createAccount(input: NewAccount): Promise<Account> {
  return apiFetch<Account>('/accounts', { method: 'POST', body: input, ...auth() })
}

export async function updateAccount(id: string, input: AccountEdit): Promise<Account> {
  return apiFetch<Account>(`/accounts/${id}`, { method: 'PATCH', body: input, ...auth() })
}

export async function deleteAccount(id: string): Promise<void> {
  await apiFetch<void>(`/accounts/${id}`, { method: 'DELETE', ...auth() })
}

/**
 * Save the order of a group of accounts: each id gets its index as its
 * position. Returns every account, in the new order.
 */
export async function reorderAccounts(ids: string[]): Promise<Account[]> {
  const { items } = await apiFetch<{ items: Account[] }>('/accounts/order', {
    method: 'PUT',
    body: { ids },
    ...auth(),
  })
  return items
}
