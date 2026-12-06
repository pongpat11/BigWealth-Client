import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, ChevronRight, TriangleAlert } from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import type { Account } from '@/lib/accounts'
import { buildAlerts, type AlertTone } from '@/lib/alerts'
import { getBudgets, type Budget } from '@/lib/budgets'
import { listGoals, type Goal } from '@/lib/goals'
import { listRecurring, type RecurringRule } from '@/lib/recurring'
import { monthKey } from '@/lib/format'
import { t } from '@/lib/i18n'

const TONE_STYLE: Record<AlertTone, string> = {
  danger: 'bg-rose-500/10 text-[var(--color-loss)]',
  warn: 'bg-amber-500/10 text-amber-600',
  info: 'bg-brand-500/10 text-brand-600',
}

interface Sources {
  budgets: Budget[]
  recurring: RecurringRule[]
  goals: Goal[]
}

/**
 * Dashboard "Heads up" list. Each source loads on its own and a failure only
 * drops that source's alerts; with nothing to say the card isn't shown.
 * `accounts` comes from the Dashboard, which already loads them (debt
 * payment reminders); null while loading.
 */
export function AlertsCard({ accounts }: { accounts: Account[] | null }) {
  const [sources, setSources] = useState<Sources | null>(null)

  useEffect(() => {
    let live = true
    Promise.allSettled([getBudgets(monthKey()), listRecurring(), listGoals()]).then(
      ([budgets, recurring, goals]) => {
        if (!live) return
        setSources({
          budgets: budgets.status === 'fulfilled' ? budgets.value.items : [],
          recurring: recurring.status === 'fulfilled' ? recurring.value : [],
          goals: goals.status === 'fulfilled' ? goals.value : [],
        })
      },
    )
    return () => {
      live = false
    }
  }, [])

  const alerts = useMemo(
    () => (sources ? buildAlerts({ ...sources, debts: accounts ?? [] }) : []),
    [sources, accounts],
  )

  if (alerts.length === 0) return null

  return (
    <Card>
      <CardHeader title={t('Heads up')} />
      <CardBody className="divide-y divide-[var(--color-line)] p-0 px-4">
        {alerts.map((a) => {
          const IconCmp = a.tone === 'info' ? CalendarClock : TriangleAlert
          return (
            <Link key={a.id} to={a.to} className="flex items-center gap-3 py-3">
              <span
                className={`flex size-9 shrink-0 items-center justify-center rounded-full ${TONE_STYLE[a.tone]}`}
              >
                <IconCmp size={16} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--color-ink)]">{a.title}</p>
                <p className="tnum truncate text-xs text-[var(--color-muted)]">{a.detail}</p>
              </div>
              <ChevronRight size={16} className="shrink-0 text-[var(--color-muted)]" aria-hidden />
            </Link>
          )
        })}
      </CardBody>
    </Card>
  )
}
