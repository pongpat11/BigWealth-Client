// Totals shown on the Transactions list: each day's net under its heading, and
// money in / out for a filtered view. Amounts stay in their own currency; a
// list never converts USD to baht.

import { formatTHB } from '@/lib/format'
import type { Transaction } from '@/lib/transactions'

/**
 * What a row adds to (+) or takes from (−) the view. A transfer moves money
 * between your own accounts, so it counts only when the list is filtered to
 * one of its two accounts.
 */
export function signedAmount(tx: Transaction, viewAccountId?: string): number {
  if (tx.type === 'income') return tx.amount
  if (tx.type === 'expense') return -tx.amount
  if (viewAccountId && tx.toAccountId === viewAccountId) return tx.amount
  if (viewAccountId && tx.accountId === viewAccountId) return -tx.amount
  return 0
}

export interface CurrencyTotal {
  currency: string
  inflow: number
  outflow: number
  net: number
}

/** Money in and out per currency, THB first; currencies with no movement are left out. */
export function totalsByCurrency(rows: Transaction[], viewAccountId?: string): CurrencyTotal[] {
  const byCurrency = new Map<string, CurrencyTotal>()
  for (const tx of rows) {
    const amount = signedAmount(tx, viewAccountId)
    if (amount === 0) continue
    const total = byCurrency.get(tx.currency) ?? { currency: tx.currency, inflow: 0, outflow: 0, net: 0 }
    if (amount > 0) total.inflow += amount
    else total.outflow -= amount
    total.net += amount
    byCurrency.set(tx.currency, total)
  }
  return [...byCurrency.values()].sort((a, b) =>
    a.currency === 'THB' ? -1 : b.currency === 'THB' ? 1 : a.currency.localeCompare(b.currency),
  )
}

/** ฿1,234 / $12.99 / 1,000 JPY, without a sign (as the list's rows show them). */
export function formatMoney(amount: number, currency: string): string {
  if (currency === 'THB') return formatTHB(amount)
  if (currency === 'USD') return '$' + amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return `${amount.toLocaleString('en-US')} ${currency}`
}

/** +฿1,234 / −$12.99 (a real minus sign); no sign for zero. */
export function formatSignedMoney(amount: number, currency: string): string {
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : ''
  return sign + formatMoney(Math.abs(amount), currency)
}
