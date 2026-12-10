// Presentation helpers shared by the Accounts list and the account detail screen.
import { CreditCard, Landmark, TrendingUp, Wallet } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { AccountType } from './accounts'
import { categoryColor } from './categoryColor'
import { formatTHB } from './format'
import type { Currency } from '@/types'

// Display order + presentation for each account type.
export const ACCOUNT_TYPES: { value: AccountType; label: string; icon: typeof Wallet }[] = [
  { value: 'cash', label: t('Cash'), icon: Wallet },
  { value: 'bank', label: t('Bank'), icon: Landmark },
  { value: 'investment', label: t('Investment'), icon: TrendingUp },
  { value: 'debt', label: t('Debt'), icon: CreditCard },
]

export function formatMoney(amount: number, currency: Currency) {
  if (currency === 'THB') return formatTHB(amount)
  return `${amount.toLocaleString('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

/**
 * Display colour of an account: the one the user picked, else a stable colour
 * from its id (same palette as categories), so rows are easy to tell apart.
 */
export function accountColor(account: { id: string; color?: string | null }): string {
  return categoryColor({ id: account.id, color: account.color })
}
