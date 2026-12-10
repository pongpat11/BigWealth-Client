import { useEffect, useState } from 'react'
import { categoryColor, categoryIconColor, NO_CATEGORY_COLOR } from '@/lib/categoryColor'
import { Link, useSearchParams } from 'react-router-dom'
import { BarChart3, ChevronDown, Download } from 'lucide-react'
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
import { Input } from '@/components/ui/Input'
import {
  AmountListCard,
  BudgetsCard,
  RecurringCard,
  SpendingTrendCard,
} from '@/components/reports/ReportBreakdowns'
import {
  CompositionCard,
  DebtsCard,
  DividendsCard,
  GoalsCard,
} from '@/components/reports/ReportWealth'
import { Change } from '@/components/reports/Change'
import { YearCompare } from '@/components/reports/YearCompare'
import { PageHeader } from '@/components/ui/PageHeader'
import { ApiError } from '@/lib/api'
import { formatDate, formatSignedTHB, formatTHB } from '@/lib/format'
import { dateLocale, t } from '@/lib/i18n'
import {
  daysInPeriod,
  getReport,
  localDateKey,
  percentChange,
  REPORT_RANGES,
  reportCategoryName as categoryName,
  reportToCsv,
  transactionsLink,
  type Report,
  type ReportCategory,
  type ReportPeriod,
  type ReportRange,
} from '@/lib/reports'

const RANGE_LABELS: Record<ReportRange, string> = {
  '1M': t('This month'),
  '3M': t('Last 3 months'),
  YTD: t('Year to date'),
  '1Y': t('Last 12 months'),
}
const RANGE_CHIPS: Record<ReportPeriod, string> = {
  '1M': t('1M'),
  '3M': t('3M'),
  YTD: t('YTD'),
  '1Y': t('1Y'),
  custom: t('Custom'),
}
const PERIODS: ReportPeriod[] = [...REPORT_RANGES, 'custom']

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

/** The longest custom range the server reports on, in calendar months touched. */
const MAX_CUSTOM_MONTHS = 120

/** Wait this long after a date changes, so typing a year doesn't load each digit. */
const DATE_DEBOUNCE_MS = 400

/** Calendar months from `from` to `to` ('YYYY-MM-DD'), both counted. */
function monthsTouched(from: string, to: string): number {
  return (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) + 1
}

/** Why the dates picked can't be reported on yet, or null when they can. */
function customRangeProblem(from: string, to: string): string | null {
  if (!DATE_KEY.test(from) || !DATE_KEY.test(to)) return t('Pick both dates.')
  if (from > to) return t('Pick a start date on or before the end date.')
  if (monthsTouched(from, to) > MAX_CUSTOM_MONTHS) return t('Pick a range of 10 years or less.')
  return null
}

/** "1 Nov – 15 Nov" for a custom range. */
function dateRangeLabel(from: string, to: string): string {
  return `${formatDate(from)} – ${formatDate(to)}`
}

/** Bar colours for accounts, which have no colour of their own. */
const ACCOUNT_COLORS = ['#3b82f6', '#14b8a6', '#8b5cf6', '#f97316', '#ec4899', '#84cc16']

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
  link.download =
    report.range === 'custom'
      ? `bigwealth-report-${report.from}-to-${report.to}.csv`
      : `bigwealth-report-${report.range.toLowerCase()}.csv`
  // Safari needs the link in the document, and fetches the blob after click()
  // returns, so the URL must outlive this call.
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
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

/**
 * Ranked bars of a category breakdown, each with its share and change. A row
 * opens to show its sub-categories and a link to its transactions.
 */
function CategoryBreakdown({
  report,
  type,
  items,
  total,
  upIsGood,
  compare,
}: {
  report: Report
  type: 'income' | 'expense'
  items: ReportCategory[]
  total: number
  upIsGood: boolean
  /** Whether the previous period has data of this kind to compare with. */
  compare: boolean
}) {
  const [open, setOpen] = useState<string | null>(null)
  const top = items[0]?.amount ?? 0
  return (
    <ul className="space-y-3">
      {items.map((c) => {
        const key = c.categoryId ?? 'none'
        const share = total > 0 ? (c.amount / total) * 100 : 0
        const pct = percentChange(c.amount, c.previousAmount)
        // Uncategorized rows can't be filtered for, so they open only to sub-categories.
        const canOpen = c.categoryId !== null || c.subcategories.length > 0
        const isOpen = open === key
        const row = (
          <>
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
              <span className="tnum flex shrink-0 items-center gap-1 text-xs text-[var(--color-muted)]">
                <span>
                  <span className="font-semibold text-[var(--color-ink)]">
                    {formatTHB(c.amount)}
                  </span>{' '}
                  · {Math.round(share)}%
                </span>
                {canOpen && (
                  <ChevronDown
                    size={14}
                    aria-hidden
                    className={'transition-transform ' + (isOpen ? 'rotate-180' : '')}
                  />
                )}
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
          </>
        )
        return (
          <li key={key}>
            {canOpen ? (
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : key)}
                className="block w-full space-y-1 text-left"
              >
                {row}
              </button>
            ) : (
              <div className="space-y-1">{row}</div>
            )}
            {isOpen && (
              <div className="mt-2 space-y-2 rounded-xl bg-[var(--color-canvas)] p-3">
                {c.subcategories.length > 0 && (
                  <ul className="space-y-1.5">
                    {c.subcategories.map((s) => {
                      const label = s.name ?? t('No sub-category')
                      const text = (
                        <>
                          <span className="truncate">{label}</span>
                          <span className="tnum shrink-0 text-xs text-[var(--color-muted)]">
                            <span className="font-semibold text-[var(--color-ink)]">
                              {formatTHB(s.amount)}
                            </span>{' '}
                            · {c.amount > 0 ? Math.round((s.amount / c.amount) * 100) : 0}%
                          </span>
                        </>
                      )
                      const cls = 'flex items-baseline justify-between gap-2 text-sm text-[var(--color-ink)]'
                      return (
                        <li key={s.categoryId ?? 'none'}>
                          {s.categoryId ? (
                            <Link
                              to={transactionsLink(report, { type, category: s.categoryId })}
                              className={cls + ' hover:text-brand-600'}
                            >
                              {text}
                            </Link>
                          ) : (
                            <div className={cls}>{text}</div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
                {c.categoryId && (
                  <Link
                    to={transactionsLink(report, { type, category: c.categoryId })}
                    className="inline-block text-sm font-medium text-brand-600 hover:text-brand-700"
                  >
                    {t('View transactions')}
                  </Link>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** "Overview" | "Year vs year": which report the page shows, kept in the URL. */
function ViewTabs({ view }: { view: 'overview' | 'years' }) {
  const [, setParams] = useSearchParams()
  const tabs = [
    { value: 'overview', label: t('Overview') },
    { value: 'years', label: t('Year vs year') },
  ] as const
  return (
    <div className="flex gap-1 rounded-xl bg-[var(--color-canvas)] p-1" role="group" aria-label={t('Report view')}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-pressed={view === tab.value}
          // Each view keeps its own settings; switching starts the other afresh.
          onClick={() => view !== tab.value && setParams(tab.value === 'years' ? { view: 'years' } : {}, { replace: true })}
          className={
            'flex-1 rounded-lg px-2 py-2 text-sm font-semibold transition-colors ' +
            (view === tab.value
              ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
              : 'text-[var(--color-muted)]')
          }
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function Reports() {
  const [params] = useSearchParams()
  return params.get('view') === 'years' ? (
    <YearCompare tabs={<ViewTabs view="years" />} />
  ) : (
    <ReportOverview />
  )
}

function ReportOverview() {
  // The range lives in the URL, so coming back from a "View transactions" link
  // (or reloading) keeps the dates picked.
  const [params, setParams] = useSearchParams()
  const today = localDateKey(new Date())
  const requested = params.get('range')
  const range: ReportPeriod = PERIODS.includes(requested as ReportPeriod)
    ? (requested as ReportPeriod)
    : '3M'
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const customProblem = range === 'custom' ? customRangeProblem(from, to) : null
  const customValid = range === 'custom' && customProblem === null
  // The earliest start the range limit allows for the end picked.
  const minFrom = DATE_KEY.test(to)
    ? localDateKey(new Date(+to.slice(0, 4), +to.slice(5, 7) - 1 - (MAX_CUSTOM_MONTHS - 1), 1))
    : undefined
  // What to load: a preset, or the dates picked once they make a range.
  const key = range !== 'custom' ? range : customValid ? `${from}_${to}` : null

  // Results are kept with the key they answer, so a change of range shows
  // "Loading…" rather than the previous range's figures.
  const [loaded, setLoaded] = useState<{ key: string; report: Report } | null>(null)
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null)
  const report = loaded && loaded.key === key ? loaded.report : null
  const error = failed && failed.key === key ? failed.message : null

  useEffect(() => {
    if (key === null) return
    let active = true
    const custom = key.includes('_')
    const load = () =>
      getReport(custom ? { from: key.slice(0, 10), to: key.slice(11) } : (key as ReportRange))
        .then((data) => {
          if (!active) return
          setLoaded({ key, report: data })
          setFailed(null)
        })
        .catch(
          (err) =>
            active &&
            setFailed({
              key,
              message: err instanceof ApiError ? err.message : t('Could not load the report.'),
            }),
        )
    // Dates change on every digit typed into a year; presets load at once.
    const timer = custom ? window.setTimeout(load, DATE_DEBOUNCE_MS) : undefined
    if (!custom) load()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [key])

  function changeRange(next: ReportPeriod) {
    if (next === range) return
    // A failure belongs to the range it came from; don't show it on the next.
    setFailed(null)
    if (next === 'custom') {
      // Start from the dates on screen, or this month so far.
      setParams(
        {
          range: 'custom',
          from: report?.from ?? `${today.slice(0, 8)}01`,
          to: report?.to ?? today,
        },
        { replace: true },
      )
    } else {
      setParams(next === '3M' ? {} : { range: next }, { replace: true })
    }
  }

  function changeDate(field: 'from' | 'to', value: string) {
    setFailed(null)
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set(field, value)
        return next
      },
      { replace: true },
    )
  }

  const months = report?.months ?? []
  const spansYears = new Set(months.map((m) => m.month.slice(0, 4))).size > 1
  const chartData = months.map((m) => ({ ...m, label: monthLabel(m.month, spansYears) }))
  const net = report ? report.totalIncome - report.totalExpense : 0
  // Since the start of the range; an older server only has month-ends.
  const netWorthChange = report?.opening
    ? (months[months.length - 1]?.netWorth ?? 0) - report.opening.netWorth
    : months.length > 1
      ? months[months.length - 1].netWorth - months[0].netWorth
      : null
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
  // Worth a chart only across months, and once rows carry per-month amounts.
  const hasTrend =
    months.length > 1 &&
    report !== null &&
    report.spendingByCategory.some((c) => c.monthly.some((v) => v > 0))

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Reports')}
        subtitle={
          range !== 'custom'
            ? RANGE_LABELS[range]
            : report
              ? dateRangeLabel(report.from, report.to)
              : customValid
                ? dateRangeLabel(from, to > today ? today : to)
                : t('Custom range')
        }
      />

      <ViewTabs view="overview" />

      <div className="flex gap-2" role="group" aria-label={t('Report range')}>
        {PERIODS.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={range === r}
            aria-label={r === 'custom' ? t('Custom range') : RANGE_LABELS[r]}
            onClick={() => changeRange(r)}
            className={
              'flex-1 whitespace-nowrap rounded-xl px-1 py-2 text-sm font-semibold transition-colors ' +
              (range === r
                ? 'bg-brand-600 text-white'
                : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
            }
          >
            {RANGE_CHIPS[r]}
          </button>
        ))}
      </div>

      {range === 'custom' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="report-from"
              type="date"
              placeholder={t('Pick a date')}
              label={t('From')}
              value={from}
              min={minFrom}
              max={to && to < today ? to : today}
              onChange={(e) => changeDate('from', e.target.value)}
            />
            <Input
              id="report-to"
              type="date"
              placeholder={t('Pick a date')}
              label={t('To')}
              value={to}
              min={from || undefined}
              max={today}
              onChange={(e) => changeDate('to', e.target.value)}
            />
          </div>
          {customProblem && (
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {customProblem}
            </p>
          )}
        </div>
      )}

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {error}
            </p>
          </CardBody>
        </Card>
      )}

      {!error && report === null && key !== null && (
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

          {report.opening && (
            <CompositionCard
              months={months}
              labels={chartData.map((m) => m.label)}
              opening={report.opening}
              unconvertedCount={report.unconvertedCount}
            />
          )}

          {report.debts.length > 0 && <DebtsCard debts={report.debts} />}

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
                  report={report}
                  type="expense"
                  items={report.spendingByCategory}
                  total={report.totalExpense}
                  upIsGood={false}
                  compare={report.previous.totalExpense > 0}
                />
              </CardBody>
            </Card>
          )}

          {hasTrend && (
            <SpendingTrendCard
              categories={report.spendingByCategory}
              labels={chartData.map((m) => m.label)}
            />
          )}

          {report.budgets.length > 0 && (
            <BudgetsCard
              budgets={report.budgets}
              months={months.length}
              custom={report.range === 'custom'}
            />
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

          {report.recurringExpense > 0 && (
            <RecurringCard recurring={report.recurringExpense} total={report.totalExpense} />
          )}

          {report.spendingByAccount.some((a) => a.accountId !== null) && (
            <AmountListCard
              title={t('Spending by account')}
              total={report.totalExpense}
              items={report.spendingByAccount.map((a, i) => ({
                key: a.accountId ?? 'none',
                name: a.name ?? t('No account'),
                amount: a.amount,
                color: a.accountId ? ACCOUNT_COLORS[i % ACCOUNT_COLORS.length] : NO_CATEGORY_COLOR,
                href: a.accountId
                  ? transactionsLink(report, { type: 'expense', account: a.accountId })
                  : undefined,
              }))}
            />
          )}

          {report.spendingByLabel.length > 0 && (
            <AmountListCard
              title={t('Spending by label')}
              total={report.totalExpense}
              items={report.spendingByLabel.map((l) => ({
                key: l.labelId,
                name: l.name,
                hint: l.count === 1 ? t('1 item') : t('{n} items', { n: l.count }),
                amount: l.amount,
                color: l.color ?? NO_CATEGORY_COLOR,
                href: transactionsLink(report, { type: 'expense', label: l.labelId }),
              }))}
              note={t('A transaction can carry several labels, so these can add up to more than your spending.')}
            />
          )}

          {report.incomeByCategory.length > 0 && (
            <Card>
              <CardHeader title={t('Income by category')} />
              <CardBody>
                <CategoryBreakdown
                  report={report}
                  type="income"
                  items={report.incomeByCategory}
                  total={report.totalIncome}
                  upIsGood
                  compare={report.previous.totalIncome > 0}
                />
              </CardBody>
            </Card>
          )}

          {report.dividends.count > 0 && <DividendsCard dividends={report.dividends} />}

          {report.goals.length > 0 && <GoalsCard goals={report.goals} />}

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
