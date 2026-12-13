import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { categoryColor, categoryIconColor } from '@/lib/categoryColor'
import { formatMonth, formatSignedTHB, formatTHB } from '@/lib/format'
import { t } from '@/lib/i18n'
import {
  getReport,
  percentChange,
  reportCategoryName,
  transactionsLink,
  type Report,
} from '@/lib/reports'

/** How many spending categories the card lists. */
const TOP_CATEGORIES = 3

/**
 * This month's report, cut down to what matters at a glance: what is left
 * over, income and spending, and where most of the money went. Best effort:
 * on failure, or with nothing recorded this month, the card isn't shown.
 * While loading it holds its place, so the cards below don't jump down.
 * Budget warnings stay in AlertsCard.
 */
export function HomeReportCard() {
  // undefined: loading; null: failed.
  const [report, setReport] = useState<Report | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    getReport('1M')
      .then((r) => active && setReport(r))
      .catch(() => active && setReport(null))
    return () => {
      active = false
    }
  }, [])

  if (report === undefined) {
    return (
      <Card aria-busy="true" aria-label={t('Loading…')}>
        <CardBody className="space-y-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-16 w-48" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-28 w-full" />
        </CardBody>
      </Card>
    )
  }
  if (report === null || (report.totalIncome <= 0 && report.totalExpense <= 0)) return null

  const net = report.totalIncome - report.totalExpense
  const savingsRate = report.totalIncome > 0 ? Math.round((net / report.totalIncome) * 100) : null
  // Same days of last month, so the 13th is compared with the 13th.
  const spendChange = percentChange(report.totalExpense, report.previous.totalExpense)
  const spendPct = spendChange === null ? 0 : Math.round(spendChange)
  const top = report.spendingByCategory.slice(0, TOP_CATEGORIES)
  const largest = top[0]?.amount ?? 0

  return (
    <Card>
      <CardHeader
        title={t('Report — {month}', { month: formatMonth(report.to.slice(0, 7)) })}
        action={
          <Link to="/reports" className="text-xs font-medium text-brand-600 hover:text-brand-700">
            {t('See report ›')}
          </Link>
        }
      />
      <CardBody className="space-y-4">
        <div>
          <p className="text-xs text-[var(--color-muted)]">{t('Left over')}</p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span
              className={
                'tnum text-[26px] font-bold leading-tight ' +
                (net >= 0 ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]')
              }
            >
              {formatSignedTHB(net)}
            </span>
            {savingsRate !== null && savingsRate > 0 && (
              <span className="tnum text-xs font-semibold text-[var(--color-gain)]">
                {t('Saved {pct}%', { pct: savingsRate })}
              </span>
            )}
          </p>
          {spendPct !== 0 && (
            <span
              className={
                'tnum mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ' +
                (spendPct < 0
                  ? 'bg-emerald-500/10 text-[var(--color-gain)]'
                  : 'bg-rose-500/10 text-[var(--color-loss)]')
              }
            >
              {spendPct < 0
                ? t('Spent {pct}% less than last month', { pct: -spendPct })
                : t('Spent {pct}% more than last month', { pct: spendPct })}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-[var(--color-canvas)] px-3 py-2.5">
            <p className="text-xs text-[var(--color-muted)]">{t('Income')}</p>
            <p className="tnum text-base font-bold text-[var(--color-gain)]">
              {formatTHB(report.totalIncome)}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--color-canvas)] px-3 py-2.5">
            <p className="text-xs text-[var(--color-muted)]">{t('Expense')}</p>
            <p className="tnum text-base font-bold text-[var(--color-loss)]">
              {formatTHB(report.totalExpense)}
            </p>
          </div>
        </div>

        {top.length > 0 && (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[var(--color-muted)]">{t('Top spending')}</p>
            <ul className="space-y-2.5">
              {top.map((c) => {
                const color = categoryColor(c)
                const share = report.totalExpense > 0 ? Math.round((c.amount / report.totalExpense) * 100) : 0
                const row = (
                  <>
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-full"
                        style={{ background: `${color}1f`, color: categoryIconColor(c) }}
                      >
                        <Icon name={c.icon ?? 'Circle'} size={15} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="flex justify-between gap-2 text-[13px]">
                          <span className="truncate font-medium text-[var(--color-ink)]">
                            {reportCategoryName(c)}
                          </span>
                          <span className="tnum shrink-0 font-semibold text-[var(--color-ink)]">
                            {formatTHB(c.amount)}{' '}
                            <span className="font-medium text-[var(--color-muted)]">· {share}%</span>
                          </span>
                        </span>
                        <span className="block h-1.5 overflow-hidden rounded-full bg-[var(--color-canvas)]">
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${largest > 0 ? (c.amount / largest) * 100 : 0}%`,
                              background: color,
                            }}
                          />
                        </span>
                      </span>
                  </>
                )
                return (
                  <li key={c.categoryId ?? 'none'}>
                    {/* Transactions can't filter to "no category", so that row isn't a link. */}
                    {c.categoryId ? (
                      <Link
                        to={transactionsLink(report, { type: 'expense', category: c.categoryId })}
                        className="flex items-center gap-2.5"
                      >
                        {row}
                      </Link>
                    ) : (
                      <div className="flex items-center gap-2.5">{row}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
