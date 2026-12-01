// Breakdown cards for the Reports page: spending trend by category, budgets
// over the range, recurring vs one-off spending, and simple ranked lists
// (by account, by label) that link through to the matching transactions.

import { Link } from 'react-router-dom'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { categoryColor } from '@/lib/categoryColor'
import { formatTHB } from '@/lib/format'
import { t } from '@/lib/i18n'
import { reportCategoryName, type ReportBudget, type ReportCategory } from '@/lib/reports'

/** Categories drawn on their own in the trend chart; the rest stack as "Other". */
const TREND_SERIES = 5

/** Darker than the uncategorized grey, so "Other" and "Uncategorized" differ. */
const OTHER_COLOR = '#475569'
const RECURRING_COLOR = '#6366f1'
const ONE_OFF_COLOR = '#f59e0b'

/** Stacked monthly spending for the largest categories. */
export function SpendingTrendCard({
  categories,
  labels,
}: {
  /** Largest first, each with `monthly` aligned with `labels`. */
  categories: ReportCategory[]
  labels: string[]
}) {
  const shown = categories.slice(0, TREND_SERIES)
  const rest = categories.slice(TREND_SERIES)
  const series = [
    ...shown.map((c, i) => ({ key: `c${i}`, name: reportCategoryName(c), color: categoryColor(c), monthly: c.monthly })),
    ...(rest.length > 0
      ? [
          {
            key: 'other',
            name: t('Other'),
            color: OTHER_COLOR,
            monthly: labels.map((_, m) => rest.reduce((s, c) => s + (c.monthly[m] ?? 0), 0)),
          },
        ]
      : []),
  ]
  const data = labels.map((label, m) => ({
    label,
    ...Object.fromEntries(series.map((s) => [s.key, s.monthly[m] ?? 0])),
  }))

  return (
    <Card>
      <CardHeader title={t('Spending trend')} />
      <CardBody className="space-y-3">
        <div className="h-44" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#64748b' }}
              />
              <Tooltip
                formatter={(value) => formatTHB(Number(value))}
                cursor={{ fill: 'rgba(15,23,42,0.04)' }}
              />
              {series.map((s) => (
                <Bar key={s.key} dataKey={s.key} name={s.name} stackId="spend" fill={s.color} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-hidden>
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 text-xs text-[var(--color-muted)]">
              <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />
              {s.name}
            </li>
          ))}
        </ul>
        {/* Text alternative to the chart. */}
        <table className="sr-only">
          <caption>{t('Spending by category by month')}</caption>
          <thead>
            <tr>
              <th>{t('Category')}</th>
              {labels.map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.key}>
                <td>{s.name}</td>
                {s.monthly.map((v, m) => (
                  <td key={m}>{formatTHB(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  )
}

/** Each budget against what its category spent over the range. */
export function BudgetsCard({
  budgets,
  months,
  custom = false,
}: {
  budgets: ReportBudget[]
  months: number
  /** Dates the user picked: limits are pro-rated for months partly covered. */
  custom?: boolean
}) {
  return (
    <Card>
      <CardHeader title={t('Budgets')} />
      <CardBody className="space-y-3">
        {custom ? (
          <p className="text-xs text-[var(--color-muted)]">
            {t("Each budget counts from the month it was created, at today's monthly limit, pro-rated for months the dates only partly cover.")}
          </p>
        ) : (
          months > 1 && (
            <p className="text-xs text-[var(--color-muted)]">
              {t("Each budget counts from the month it was created, at today's monthly limit.")}
            </p>
          )
        )}
        <ul className="space-y-3">
          {budgets.map((b) => {
            const left = b.limit - b.spent
            const pct = b.limit > 0 ? Math.round((b.spent / b.limit) * 100) : 0
            return (
              <li key={b.categoryId} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium text-[var(--color-ink)]">
                    {b.name}
                    {months > 1 && (
                      <span className="ml-1.5 text-xs font-normal text-[var(--color-muted)]">
                        {b.months === 1 ? t('1 month') : t('{n} months', { n: b.months })}
                      </span>
                    )}
                  </span>
                  <span className="tnum shrink-0 text-xs text-[var(--color-muted)]">
                    <span className="font-semibold text-[var(--color-ink)]">{formatTHB(b.spent)}</span>
                    {' / '}
                    {formatTHB(b.limit)}
                  </span>
                </div>
                <ProgressBar value={b.spent} max={b.limit} />
                <p
                  className={
                    'tnum text-xs ' +
                    (left < 0 ? 'font-medium text-[var(--color-loss)]' : 'text-[var(--color-muted)]')
                  }
                >
                  {pct}% ·{' '}
                  {left >= 0
                    ? t('{amount} left', { amount: formatTHB(left) })
                    : t('{amount} over', { amount: formatTHB(-left) })}
                </p>
              </li>
            )
          })}
        </ul>
      </CardBody>
    </Card>
  )
}

/** Spending from recurring rules (rent, subscriptions…) against everything else. */
export function RecurringCard({ recurring, total }: { recurring: number; total: number }) {
  const oneOff = Math.max(0, total - recurring)
  const share = total > 0 ? (recurring / total) * 100 : 0
  const parts = [
    { key: 'recurring', label: t('Recurring'), amount: recurring, pct: share, color: RECURRING_COLOR },
    { key: 'one-off', label: t('One-off'), amount: oneOff, pct: 100 - share, color: ONE_OFF_COLOR },
  ]
  return (
    <Card>
      <CardHeader title={t('Recurring vs one-off')} />
      <CardBody className="space-y-3">
        <div className="flex h-2 overflow-hidden rounded-full bg-[var(--color-canvas)]" aria-hidden>
          {parts.map((p) => (
            <div key={p.key} style={{ width: `${p.pct}%`, backgroundColor: p.color }} />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {parts.map((p) => (
            <div key={p.key} className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs text-[var(--color-muted)]">
                <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />
                {p.label}
              </p>
              <p className="tnum text-base font-bold text-[var(--color-ink)]">
                {formatTHB(p.amount)}{' '}
                <span className="text-xs font-medium text-[var(--color-muted)]">{Math.round(p.pct)}%</span>
              </p>
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--color-muted)]">
          {t('Recurring spending comes from your recurring rules, such as rent and subscriptions.')}
        </p>
      </CardBody>
    </Card>
  )
}

export interface AmountListItem {
  key: string
  name: string
  amount: number
  color: string
  /** Shown under the name, e.g. "3 transactions". */
  hint?: string
  /** Where tapping the row goes (the matching transactions). */
  href?: string
}

/** A ranked list with bars, each row optionally linking to its transactions. */
export function AmountListCard({
  title,
  items,
  total,
  note,
}: {
  title: string
  items: AmountListItem[]
  /** Shares are worked out against this. */
  total: number
  note?: string
}) {
  const top = items[0]?.amount ?? 0
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="space-y-3">
        <ul className="space-y-3">
          {items.map((item) => {
            const share = total > 0 ? Math.round((item.amount / total) * 100) : 0
            const body = (
              <>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium text-[var(--color-ink)]">
                    {item.name}
                    {item.hint && (
                      <span className="ml-1.5 text-xs font-normal text-[var(--color-muted)]">
                        {item.hint}
                      </span>
                    )}
                  </span>
                  <span className="tnum shrink-0 text-xs text-[var(--color-muted)]">
                    <span className="font-semibold text-[var(--color-ink)]">{formatTHB(item.amount)}</span>{' '}
                    · {share}%
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--color-canvas)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${top > 0 ? (item.amount / top) * 100 : 0}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </>
            )
            return (
              <li key={item.key}>
                {item.href ? (
                  <Link to={item.href} className="block space-y-1 rounded-lg hover:opacity-80">
                    {body}
                  </Link>
                ) : (
                  <div className="space-y-1">{body}</div>
                )}
              </li>
            )
          })}
        </ul>
        {note && <p className="text-xs text-[var(--color-muted)]">{note}</p>}
      </CardBody>
    </Card>
  )
}
