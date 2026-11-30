import { useEffect, useState } from 'react'
import { categoryColor, categoryIconColor } from '@/lib/categoryColor'
import { BarChart3, Download } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { PageHeader } from '@/components/ui/PageHeader'
import { ApiError } from '@/lib/api'
import { formatDate, formatSignedTHB, formatTHB } from '@/lib/format'
import { dateLocale, t } from '@/lib/i18n'
import {
  daysInPeriod,
  getReport,
  percentChange,
  REPORT_RANGES,
  reportCategoryName as categoryName,
  reportToCsv,
  type Report,
  type ReportCategory,
  type ReportRange,
} from '@/lib/reports'

const RANGE_LABELS: Record<ReportRange, string> = {
  '1M': t('This month'),
  '3M': t('Last 3 months'),
  YTD: t('Year to date'),
  '1Y': t('Last 12 months'),
}
const RANGE_CHIPS: Record<ReportRange, string> = {
  '1M': t('1M'),
  '3M': t('3M'),
  YTD: t('YTD'),
  '1Y': t('1Y'),
}

/** Percent changes above this are shown as ">+999%". */
const MAX_CHANGE = 999

/** Average days in a month, to turn a daily average into a monthly one. */
const DAYS_PER_MONTH = 365.25 / 12

/** 'YYYY-MM' → 'Jul' (or "Jul '25" when the range spans years). */
function monthLabel(month: string, withYear: boolean): string {
  const [year, m] = month.split('-').map(Number)
  const name = new Date(year, m - 1, 1).toLocaleDateString(dateLocale(), { month: 'short' })
  return withYear ? `${name} '${String(year).slice(2)}` : name
}

function downloadCsv(report: Report) {
  // The BOM makes Excel read the file as UTF-8, so Thai headers aren't garbled.
  const blob = new Blob(['﻿' + reportToCsv(report)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `bigwealth-report-${report.range.toLowerCase()}.csv`
  // Safari needs the link in the document, and fetches the blob after click()
  // returns, so the URL must outlive this call.
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * "+12%" against the previous period, green when the move is good (income up,
 * spending down) and red when it is not.
 */
function Change({ pct, upIsGood }: { pct: number; upIsGood: boolean }) {
  const rounded = Math.round(pct)
  const color =
    rounded === 0
      ? 'text-[var(--color-muted)]'
      : rounded > 0 === upIsGood
        ? 'text-[var(--color-gain)]'
        : 'text-[var(--color-loss)]'
  // Against a tiny previous amount the figure means little; cap the text.
  const text = rounded > MAX_CHANGE ? `>+${MAX_CHANGE}%` : `${rounded > 0 ? '+' : ''}${rounded}%`
  return (
    <span className={`tnum text-xs font-semibold ${color}`} title={t('vs previous period')}>
      {text}
      <span className="sr-only"> {t('vs previous period')}</span>
    </span>
  )
}

function Stat({
  label,
  value,
  tone,
  change,
}: {
  label: string
  value: string
  tone?: 'gain' | 'loss'
  change?: React.ReactNode
}) {
  const color =
    tone === 'gain'
      ? 'text-[var(--color-gain)]'
      : tone === 'loss'
        ? 'text-[var(--color-loss)]'
        : 'text-[var(--color-ink)]'
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
        {label}
      </p>
      <p className={`tnum mt-0.5 truncate text-base font-bold ${color}`}>{value}</p>
      {change}
    </div>
  )
}

/** Ranked bars of a category breakdown, each with its share and change. */
function CategoryBreakdown({
  items,
  total,
  upIsGood,
  compare,
}: {
  items: ReportCategory[]
  total: number
  upIsGood: boolean
  /** Whether the previous period has data of this kind to compare with. */
  compare: boolean
}) {
  const top = items[0]?.amount ?? 0
  return (
    <ul className="space-y-3">
      {items.map((c) => {
        const share = total > 0 ? (c.amount / total) * 100 : 0
        const pct = percentChange(c.amount, c.previousAmount)
        return (
          <li key={c.categoryId ?? 'none'} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate font-medium text-[var(--color-ink)]">
                  {categoryName(c)}
                </span>
                {compare &&
                  (pct !== null ? (
                    <Change pct={pct} upIsGood={upIsGood} />
                  ) : (
                    <span className="text-xs font-semibold text-[var(--color-muted)]">
                      {t('First time')}
                    </span>
                  ))}
              </span>
              <span className="tnum shrink-0 text-xs text-[var(--color-muted)]">
                <span className="font-semibold text-[var(--color-ink)]">
                  {formatTHB(c.amount)}
                </span>{' '}
                · {Math.round(share)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--color-canvas)]">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${top > 0 ? (c.amount / top) * 100 : 0}%`,
                  backgroundColor: categoryColor(c),
                }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function Reports() {
  const [range, setRange] = useState<ReportRange>('3M')
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getReport(range)
      .then((data) => {
        if (!active) return
        setReport(data)
        setError(null)
      })
      .catch(
        (err) =>
          active && setError(err instanceof ApiError ? err.message : t('Could not load the report.')),
      )
    return () => {
      active = false
    }
  }, [range])

  function changeRange(next: ReportRange) {
    if (next === range) return
    setReport(null)
    setRange(next)
  }

  const months = report?.months ?? []
  const spansYears = new Set(months.map((m) => m.month.slice(0, 4))).size > 1
  const chartData = months.map((m) => ({ ...m, label: monthLabel(m.month, spansYears) }))
  const net = report ? report.totalIncome - report.totalExpense : 0
  const netWorthChange =
    months.length > 1 ? months[months.length - 1].netWorth - months[0].netWorth : null
  const hasActivity = report !== null && (report.totalIncome > 0 || report.totalExpense > 0)

  const previous = report?.previous
  const hasPrevious = !!previous && (previous.totalIncome > 0 || previous.totalExpense > 0)
  const incomeChange = report && previous ? percentChange(report.totalIncome, previous.totalIncome) : null
  const expenseChange =
    report && previous ? percentChange(report.totalExpense, previous.totalExpense) : null
  const savingsRate = report && report.totalIncome > 0 ? (net / report.totalIncome) * 100 : null
  // Averages run from when records begin, not from before the first entry.
  const days = report ? daysInPeriod(report.dataFrom ?? report.from, report.to) : 1
  const perDay = report ? report.totalExpense / days : 0

  return (
    <div className="space-y-4">
      <PageHeader title={t('Reports')} subtitle={RANGE_LABELS[range]} />

      <div className="flex gap-2" role="group" aria-label={t('Report range')}>
        {REPORT_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={range === r}
            aria-label={RANGE_LABELS[r]}
            onClick={() => changeRange(r)}
            className={
              'flex-1 rounded-xl py-2 text-sm font-semibold transition-colors ' +
              (range === r
                ? 'bg-brand-600 text-white'
                : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
            }
          >
            {RANGE_CHIPS[r]}
          </button>
        ))}
      </div>

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {error}
            </p>
          </CardBody>
        </Card>
      )}

      {!error && report === null && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>
          </CardBody>
        </Card>
      )}

      {report !== null && (
        <>
          <Card>
            <CardBody className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <Stat
                  label={t('Income')}
                  value={formatTHB(report.totalIncome)}
                  tone="gain"
                  change={incomeChange !== null && <Change pct={incomeChange} upIsGood />}
                />
                <Stat
                  label={t('Expense')}
                  value={formatTHB(report.totalExpense)}
                  tone="loss"
                  change={expenseChange !== null && <Change pct={expenseChange} upIsGood={false} />}
                />
                <Stat
                  label={t('Net')}
                  value={formatSignedTHB(net)}
                  tone={net >= 0 ? 'gain' : 'loss'}
                />
              </div>
              {hasActivity && (
                <div className="grid grid-cols-3 gap-3 border-t border-[var(--color-line)] pt-4">
                  <Stat
                    label={t('Savings rate')}
                    value={savingsRate === null ? '—' : `${Math.round(savingsRate)}%`}
                    tone={savingsRate === null ? undefined : savingsRate >= 0 ? 'gain' : 'loss'}
                  />
                  <Stat label={t('Spent / day')} value={formatTHB(perDay)} />
                  <Stat label={t('Spent / month')} value={formatTHB(perDay * DAYS_PER_MONTH)} />
                </div>
              )}
              {hasPrevious && (
                <p className="text-xs text-[var(--color-muted)]">
                  {t('Changes are against {from} – {to}.', {
                    from: formatDate(report.previous.from),
                    to: formatDate(report.previous.to),
                  })}
                </p>
              )}
            </CardBody>
          </Card>

          {/* Net worth trend */}
          <Card>
            <CardHeader
              title={t('Net worth')}
              action={
                netWorthChange !== null && (
                  <span
                    className={
                      'tnum text-sm font-bold ' +
                      (netWorthChange >= 0
                        ? 'text-[var(--color-gain)]'
                        : 'text-[var(--color-loss)]')
                    }
                  >
                    {formatSignedTHB(netWorthChange)}
                  </span>
                )
              }
            />
            <CardBody className="space-y-2">
              <p className="tnum text-[22px] font-bold text-[var(--color-ink)]">
                {formatTHB(months[months.length - 1]?.netWorth ?? 0)}
              </p>
              {months.length > 1 && (
                <div className="h-40" aria-hidden>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.25} />
                          <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      {/* Fit the axis to the data so small changes stay visible. */}
                      <YAxis hide domain={['auto', 'auto']} />
                      <Tooltip formatter={(value) => formatTHB(Number(value))} />
                      <Area
                        type="monotone"
                        dataKey="netWorth"
                        name="Net worth"
                        stroke="#10b981"
                        strokeWidth={2}
                        fill="url(#netWorthFill)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
              <p className="text-xs text-[var(--color-muted)]">
                {t("Month-end figures, worked back from today's balances using your recorded transactions.")}
              </p>
            </CardBody>
          </Card>

          {!hasActivity && (
            <Card>
              <CardBody className="flex flex-col items-center gap-3 py-10 text-center">
                <span className="flex size-12 items-center justify-center rounded-full bg-[var(--color-canvas)] text-[var(--color-muted)]">
                  <BarChart3 size={22} aria-hidden />
                </span>
                <p className="text-sm text-[var(--color-muted)]">
                  {t('No income or spending recorded in this period.')}
                </p>
              </CardBody>
            </Card>
          )}

          {report.spendingByCategory.length > 0 && (
            <Card>
              <CardHeader title={t('Spending by category')} />
              <CardBody>
                <CategoryBreakdown
                  items={report.spendingByCategory}
                  total={report.totalExpense}
                  upIsGood={false}
                  compare={report.previous.totalExpense > 0}
                />
              </CardBody>
            </Card>
          )}

          {report.topExpenses.length > 0 && (
            <Card>
              <CardHeader title={t('Largest expenses')} />
              <CardBody>
                <ul className="divide-y divide-[var(--color-line)]">
                  {report.topExpenses.map((e) => {
                    const name = categoryName({ categoryId: e.categoryId, name: e.categoryName })
                    return (
                      <li key={e.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                        <span
                          className="flex size-9 shrink-0 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: categoryColor(e) + '20',
                            color: categoryIconColor(e),
                          }}
                        >
                          <Icon name={e.icon ?? 'Circle'} size={16} aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--color-ink)]">
                            {e.note || name}
                          </p>
                          <p className="truncate text-xs text-[var(--color-muted)]">
                            {name}
                            {e.accountName ? ` · ${e.accountName}` : ''} · {formatDate(e.date)}
                          </p>
                        </div>
                        <span className="tnum shrink-0 text-sm font-semibold text-[var(--color-ink)]">
                          {formatTHB(e.amount)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </CardBody>
            </Card>
          )}

          {report.incomeByCategory.length > 0 && (
            <Card>
              <CardHeader title={t('Income by category')} />
              <CardBody>
                <CategoryBreakdown
                  items={report.incomeByCategory}
                  total={report.totalIncome}
                  upIsGood
                  compare={report.previous.totalIncome > 0}
                />
              </CardBody>
            </Card>
          )}

          {/* Income vs expense per month */}
          {hasActivity && (
            <Card>
              <CardHeader title={t('Income vs expense')} />
              <CardBody>
                <div className="h-44" aria-hidden>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} barGap={2}>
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
                      <Bar dataKey="income" name="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expense" name="Expense" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {/* Text alternative to the chart. */}
                <table className="sr-only">
                  <caption>{t('Income and expense by month')}</caption>
                  <thead>
                    <tr>
                      <th>{t('Month')}</th>
                      <th>{t('Income')}</th>
                      <th>{t('Expense')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chartData.map((m) => (
                      <tr key={m.month}>
                        <td>{m.label}</td>
                        <td>{formatTHB(m.income)}</td>
                        <td>{formatTHB(m.expense)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardBody>
            </Card>
          )}

          <Button variant="secondary" className="w-full" onClick={() => downloadCsv(report)}>
            <Download size={16} aria-hidden />
            {t('Export CSV')}
          </Button>
        </>
      )}
    </div>
  )
}
