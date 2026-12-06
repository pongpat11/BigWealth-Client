import { t } from '@/lib/i18n'
// "Heads up" alerts for the Dashboard, derived on the client from data the app
// already loads: budgets near or over their limit, recurring entries coming
// up, savings goals with a close deadline, and debt payments coming due (each
// month, from the debt's due day).
import type { Account } from './accounts'
import type { Budget } from './budgets'
import { billingStart, daysBetween, nextDueDate, previousDueDate } from './dueDate'
import type { Goal } from './goals'
import type { RecurringRule } from './recurring'
import { formatMoney } from './accountMeta'
import { formatTHB } from './format'

export type AlertTone = 'danger' | 'warn' | 'info'

export interface Alert {
  id: string
  tone: AlertTone
  title: string
  detail: string
  /** Screen that deals with it. */
  to: string
}

/** Share of a budget used before it's flagged. */
export const BUDGET_WARN_AT = 0.8
/** How far ahead recurring entries are announced, in days. */
export const RECURRING_DAYS_AHEAD = 3
/** How far ahead a debt's monthly due date is announced, in days. */
export const DEBT_DAYS_AHEAD = 5
/** How long an unpaid debt payment is flagged after its due date, in days. */
export const DEBT_OVERDUE_DAYS = 7
/** How close a goal deadline must be to be flagged, in days. */
export const GOAL_DAYS_AHEAD = 30

const DAY = 86_400_000
const TONE_ORDER: Record<AlertTone, number> = { danger: 0, warn: 1, info: 2 }

/** Whole days from `today` to a 'YYYY-MM-DD' date (local calendar). */
function daysFrom(today: Date, date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((Date.UTC(y, m - 1, d) - start) / DAY)
}

function whenText(days: number): string {
  if (days <= 0) return t('today')
  if (days === 1) return t('tomorrow')
  return t('in {n} days', { n: days })
}

export function buildAlerts(
  {
    budgets = [],
    recurring = [],
    goals = [],
    debts = [],
  }: { budgets?: Budget[]; recurring?: RecurringRule[]; goals?: Goal[]; debts?: Account[] },
  today: Date = new Date(),
): Alert[] {
  const alerts: Alert[] = []
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
  const daysLeft = daysInMonth - today.getDate() + 1

  for (const b of budgets) {
    if (b.limit <= 0) continue
    const name = b.category.name
    if (b.spent > b.limit) {
      alerts.push({
        id: `budget-${b.id}`,
        tone: 'danger',
        title: t('{name} is over budget', { name }),
        detail: t('{spent} of {limit} · {over} over', {
          spent: formatTHB(b.spent),
          limit: formatTHB(b.limit),
          over: formatTHB(b.spent - b.limit),
        }),
        to: '/budgets',
      })
    } else if (b.spent >= b.limit * BUDGET_WARN_AT) {
      const pct = Math.round((b.spent / b.limit) * 100)
      const left = b.limit - b.spent
      alerts.push({
        id: `budget-${b.id}`,
        tone: 'warn',
        title: t('{name} at {pct}% of budget', { name, pct }),
        detail:
          daysLeft === 1
            ? t('{left} left for today', { left: formatTHB(left) })
            : t('{left} left for {n} days', { left: formatTHB(left), n: daysLeft }),
        to: '/budgets',
      })
    }
  }

  for (const r of recurring) {
    if (!r.nextDate) continue
    const days = daysFrom(today, r.nextDate)
    if (days < 0 || days > RECURRING_DAYS_AHEAD) continue
    const name = r.note || r.category?.name || t('Recurring entry')
    const amount = r.currency === 'THB' ? formatTHB(r.amount) : `${r.amount} ${r.currency}`
    alerts.push({
      id: `recurring-${r.id}`,
      tone: 'info',
      title:
        r.type === 'income'
          ? t('{name} arrives {when}', { name, when: whenText(days) })
          : t('{name} due {when}', { name, when: whenText(days) }),
      detail: `${r.type === 'income' ? '+' : '−'}${amount}${r.account ? ` · ${r.account.name}` : ''}`,
      to: '/recurring',
    })
  }

  for (const d of debts) {
    // Nothing owed means nothing to pay (e.g. a card cleared in full).
    if (d.type !== 'debt' || d.dueDay == null || d.currentBalance <= 0) continue
    const dueDay = d.dueDay
    const statementDay = d.debtKind === 'credit_card' ? d.statementDay : null
    const lastPaid = d.lastPaymentAt ? new Date(d.lastPaymentAt) : null
    // A payment recorded since the bill's statement (or the previous due date)
    // means that bill is taken care of.
    const paid = (due: Date) => lastPaid !== null && lastPaid >= billingStart(due, dueDay, statementDay)

    const next = nextDueDate(dueDay, today)
    const days = daysBetween(today, next)
    const missed = previousDueDate(dueDay, today)
    const late = daysBetween(missed, today)
    let tone: AlertTone
    let title: string
    if (days <= DEBT_DAYS_AHEAD && !paid(next)) {
      tone = days <= 1 ? 'warn' : 'info'
      title = t('{name} payment due {when}', { name: d.name, when: whenText(days) })
    } else if (late <= DEBT_OVERDUE_DAYS && !paid(missed)) {
      tone = 'danger'
      title =
        late === 1
          ? t('{name} payment was due yesterday', { name: d.name })
          : t('{name} payment is {n} days overdue', { name: d.name, n: late })
    } else {
      continue
    }
    const money = (n: number) => formatMoney(n, d.currency)
    alerts.push({
      id: `debt-${d.id}`,
      tone,
      title,
      detail:
        d.minPayment != null && d.minPayment > 0
          ? t('{owed} owed · minimum {min}', {
              owed: money(d.currentBalance),
              min: money(Math.min(d.minPayment, d.currentBalance)),
            })
          : t('{owed} owed', { owed: money(d.currentBalance) }),
      to: '/debts',
    })
  }

  for (const g of goals) {
    if (!g.deadline || g.saved >= g.target) continue
    const days = daysFrom(today, g.deadline)
    if (days > GOAL_DAYS_AHEAD) continue
    const toGo = t('{amount} to go', { amount: formatTHB(g.target - g.saved) })
    alerts.push({
      id: `goal-${g.id}`,
      tone: days < 0 ? 'warn' : 'info',
      title:
        days < 0
          ? t('{name} is past its deadline', { name: g.name })
          : t('{name} due {when}', { name: g.name, when: whenText(days) }),
      detail: toGo,
      to: '/goals',
    })
  }

  return alerts.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])
}
