import { useEffect, useState } from 'react'
import { categoryColor, categoryIconColor, NO_CATEGORY_COLOR } from '@/lib/categoryColor'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { BarChart3, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { ChartFrame, ChartTooltip } from '@/components/ui/ChartFrame'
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
import { accountColor } from '@/lib/accountMeta'
import { formatDate, formatMonth, formatSignedTHB, formatTHB, shiftMonth } from '@/lib/format'
import { dateLocale, t } from '@/lib/i18n'
import {
  daysInPeriod,
  getReport,
  localDateKey,
  percentChange,
  reportCategoryName as categoryName,
  reportToCsv,
  transactionsLink,
  type Report,
  type ReportCategory,
  type ReportRange,
} from '@/lib/reports'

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

type View = 'flow' | 'categories' | 'wealth'
const VIEWS: { value: View; label: string }[] = [
  { value: 'flow', label: t('Cash flow') },
  { value: 'categories', label: t('Categories & budgets') },
  { value: 'wealth', label: t('Wealth') },
]

/** Which report the page shows, kept in the URL. Year vs year (from "More reports") presses none. */
function ViewTabs({ view }: { view: View | 'years' }) {
  const [, setParams] = useSearchParams()
  return (
    <div className="flex gap-1 rounded-xl bg-[var(--color-canvas)] p-1" role="group" aria-label={t('Report view')}>
      {VIEWS.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-pressed={view === tab.value}
          onClick={() =>
            view !== tab.value &&
            setParams(
              (prev) => {
                // The period carries across the three views; year vs year has its own settings.
                const p = view === 'years' ? new URLSearchParams() : new URLSearchParams(prev)
                if (tab.value === 'flow') p.delete('view')
                else p.set('view', tab.value)
                return p
              },
              { replace: true },
            )
          }
          className={
            'flex-1 rounded-lg px-1.5 py-2 text-[13px] font-semibold leading-tight transition-colors ' +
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
  const view = params.get('view')
  if (view === 'years') return <YearCompare tabs={<ViewTabs view="years" />} />
  return <ReportOverview view={view === 'categories' || view === 'wealth' ? view : 'flow'} />
}

/** How the period is picked: a month or a year to step through, or dates. */
type Granularity = 'month' | 'year' | 'custom'

const MONTH_KEY = /^\d{4}-\d{2}$/
const YEAR_KEY = /^\d{4}$/

/** 'YYYY-MM' → its last day, 'YYYY-MM-DD'. */
function lastDayOf(month: string): string {
  const [year, m] = month.split('-').map(Number)
  return `${month}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`
}

/**
 * What to ask the server for. The current month or year goes by its preset, so
 * it is compared with the same days of the one before; a past one by its dates.
 * 'c:' marks dates being typed (loaded after a pause), 'r:' dates stepped to.
 */
function periodKey(granularity: 'month' | 'year', at: string, today: string): string {
  if (granularity === 'month') return at === today.slice(0, 7) ? '1M' : `r:${at}-01_${lastDayOf(at)}`
  return at === today.slice(0, 4) ? 'YTD' : `r:${at}-01-01_${at}-12-31`
}

/** A report loaded for `key` (see periodKey); null loads nothing. */
function useReport(key: string | null) {
  // Results are kept with the key they answer, so a change of period shows
  // "Loading…" rather than the previous period's figures.
  const [loaded, setLoaded] = useState<{ key: string; report: Report } | null>(null)
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null)
  // Bumped by retry() to load the same key again.
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (key === null) return
    let active = true
    const typed = key.startsWith('c:')
    const range = key.includes(':') ? { from: key.slice(2, 12), to: key.slice(13) } : (key as ReportRange)
    const load = () =>
      getReport(range)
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
    // Dates change on every digit typed into a year; the rest load at once.
    const timer = typed ? window.setTimeout(load, DATE_DEBOUNCE_MS) : undefined
    if (!typed) load()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [key, attempt])
  return {
    report: loaded && loaded.key === key ? loaded.report : null,
    error: failed && failed.key === key ? failed.message : null,
    // A failure belongs to the period it came from; don't show it on the next.
    clearError: () => setFailed(null),
    retry: () => {
      setFailed(null)
      setAttempt((n) => n + 1)
    },
  }
}

/** Ids of the sections in the categories view that "More reports" links to. */
const SECTION = {
  largest: 'largest-expenses',
  recurring: 'recurring',
  accounts: 'by-account',
  labels: 'by-label',
} as const

function ReportOverview({ view }: { view: View }) {
  // The period lives in the URL, so coming back from a "View transactions" link
  // (or reloading) keeps it.
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const today = localDateKey(new Date())
  const thisMonth = today.slice(0, 7)
  const thisYear = today.slice(0, 4)
  const periodParam = params.get('period')
  const granularity: Granularity =
    periodParam === 'year' || periodParam === 'custom'
      ? periodParam
      : // Links from before months and years kept their dates as range=custom.
        params.get('range') === 'custom'
        ? 'custom'
        : 'month'
  const atParam = params.get('at') ?? ''
  const at =
    granularity === 'month'
      ? MONTH_KEY.test(atParam) && atParam <= thisMonth
        ? atParam
        : thisMonth
      : YEAR_KEY.test(atParam) && atParam <= thisYear
        ? atParam
        : thisYear
  const isCurrent = at === (granularity === 'month' ? thisMonth : thisYear)
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const customProblem = granularity === 'custom' ? customRangeProblem(from, to) : null
  const customValid = granularity === 'custom' && customProblem === null
  // The earliest start the range limit allows for the end picked.
  const minFrom = DATE_KEY.test(to)
    ? localDateKey(new Date(+to.slice(0, 4), +to.slice(5, 7) - 1 - (MAX_CUSTOM_MONTHS - 1), 1))
    : undefined
  const key =
    granularity === 'custom' ? (customValid ? `c:${from}_${to}` : null) : periodKey(granularity, at, today)
  // Month by month, the charts show the six months to the one picked.
  const trendKey =
    granularity === 'month'
      ? `r:${shiftMonth(at, -5)}-01_${isCurrent ? today : lastDayOf(at)}`
      : null
  const main = useReport(key)
  const trend = useReport(trendKey)
  const { report, error } = main

  // "More reports" opens a section of the categories view.
  useEffect(() => {
    if (!report || !hash) return
    document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [report, hash])

  function update(change: (p: URLSearchParams) => void) {
    main.clearError()
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        p.delete('range')
        change(p)
        return p
      },
      { replace: true },
    )
  }

  function setAt(p: URLSearchParams, next: string, current: string) {
    if (next === current) p.delete('at')
    else p.set('at', next)
  }

  function pickGranularity(next: Granularity) {
    if (next === granularity) return
    update((p) => {
      if (next === 'custom') {
        // Start from the dates on screen, or this month so far.
        p.set('period', 'custom')
        p.set('from', report?.from ?? `${thisMonth}-01`)
        p.set('to', report?.to ?? today)
        p.delete('at')
        return
      }
      p.delete('from')
      p.delete('to')
      if (next === 'year') {
        p.set('period', 'year')
        // A month opens its year.
        setAt(p, granularity === 'month' ? at.slice(0, 4) : thisYear, thisYear)
      } else {
        p.delete('period')
        // A past year opens its December.
        setAt(p, granularity === 'year' && !isCurrent ? `${at}-12` : thisMonth, thisMonth)
      }
    })
  }

  function step(delta: number) {
    update((p) =>
      granularity === 'month'
        ? setAt(p, shiftMonth(at, delta), thisMonth)
        : setAt(p, String(+at + delta), thisYear),
    )
  }

  function goToMonth(month: string) {
    if (month === at) return
    update((p) => setAt(p, month, thisMonth))
  }

  function changeDate(field: 'from' | 'to', value: string) {
    update((p) => p.set(field, value))
  }

  /** This page in another view, keeping the period; `section` scrolls to a card. */
  function viewLink(next: View, section?: string) {
    const p = new URLSearchParams(params)
    if (next === 'flow') p.delete('view')
    else p.set('view', next)
    const search = p.toString()
    return { search: search ? `?${search}` : '', hash: section ? `#${section}` : '' }
  }

  const months = report?.months ?? []
  // The charts' months: six to the month picked, else the report's own.
  const chartMonths = granularity === 'month' ? (trend.report?.months ?? null) : months
  const spansYears = (list: { month: string }[]): boolean => new Set(list.map((m) => m.month.slice(0, 4))).size > 1
  const label = <M extends { month: string }>(list: M[]) => {
    const withYear = spansYears(list)
    return list.map((m) => ({ ...m, label: monthLabel(m.month, withYear) }))
  }
  const chartData = label(months)
  const trendData = chartMonths ? label(chartMonths) : []
  const net = report ? report.totalIncome - report.totalExpense : 0
  // Since the start of the period; an older server only has month-ends.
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
  const netChange = hasPrevious ? net - (previous.totalIncome - previous.totalExpense) : null
  const savingsRate = report && report.totalIncome > 0 ? (net / report.totalIncome) * 100 : null
  // Averages run from when records begin, not from before the first entry.
  const days = report ? daysInPeriod(report.dataFrom ?? report.from, report.to) : 1
  const perDay = report ? report.totalExpense / days : 0
  // Worth a chart only across months, and once rows carry per-month amounts.
  // The per-category trend: month by month over the six months to the one
  // picked, else over the report's own months.
  const trendSource = granularity === 'month' ? trend.report : report
  const trendLabels = granularity === 'month' ? trendData.map((m) => m.label) : chartData.map((m) => m.label)
  const hasTrend =
    trendSource !== null &&
    trendSource.months.length > 1 &&
    trendSource.spendingByCategory.some((c) => c.monthly.some((v) => v > 0))
  // The six months failed to load: say so where their charts would be.
  const trendError = granularity === 'month' && trend.error && (
    <Card>
      <CardBody className="flex items-center justify-between gap-3">
        <p role="alert" className="text-sm text-[var(--color-loss)]">
          {t('Could not load the last 6 months.')}
        </p>
        <Button size="sm" variant="secondary" onClick={trend.retry}>
          {t('Try again')}
        </Button>
      </CardBody>
    </Card>
  )
  const trendHasActivity = trendData.some((m) => m.income > 0 || m.expense > 0)

  const periodTitle =
    granularity === 'month'
      ? formatMonth(at)
      : granularity === 'year'
        ? new Date(+at, 0, 1).toLocaleDateString(dateLocale(), { year: 'numeric' })
        : report
          ? dateRangeLabel(report.from, report.to)
          : customValid
            ? dateRangeLabel(from, to > today ? today : to)
            : t('Custom range')

  const emptyCard = (
    <Card>
      <CardBody className="flex flex-col items-center gap-3 py-10 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-[var(--color-canvas)] text-[var(--color-muted)]">
          <BarChart3 size={22} aria-hidden />
        </span>
        <p className="text-sm text-[var(--color-muted)]">{t('No income or spending recorded in this period.')}</p>
      </CardBody>
    </Card>
  )

  const moreReports = report
    ? [
        report.topExpenses.length > 0 && { label: t('Largest expenses'), to: viewLink('categories', SECTION.largest) },
        report.spendingByAccount.some((a) => a.accountId !== null) && {
          label: t('Spending by account'),
          to: viewLink('categories', SECTION.accounts),
        },
        report.spendingByLabel.length > 0 && { label: t('Spending by label'), to: viewLink('categories', SECTION.labels) },
        report.recurringExpense > 0 && { label: t('Recurring vs one-off'), to: viewLink('categories', SECTION.recurring) },
        { label: t('Year vs year'), to: { search: '?view=years', hash: '' } },
      ].filter((x) => x !== false)
    : []

  return (
    <div className="space-y-4">
      <PageHeader title={t('Reports')} />

      <ViewTabs view={view} />

      <div className="flex items-center gap-2">
        {granularity !== 'custom' ? (
          <div className="flex min-w-0 flex-1 items-center">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label={granularity === 'month' ? t('Previous month') : t('Previous year')}
              className="flex size-10 shrink-0 items-center justify-center rounded-full text-[var(--color-ink)] hover:bg-[var(--color-canvas)]"
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <h2 aria-live="polite" className="min-w-0 flex-1 truncate text-center text-base font-bold text-[var(--color-ink)]">
              {periodTitle}
            </h2>
            <button
              type="button"
              onClick={() => step(1)}
              disabled={isCurrent}
              aria-label={granularity === 'month' ? t('Next month') : t('Next year')}
              className="flex size-10 shrink-0 items-center justify-center rounded-full text-[var(--color-ink)] hover:bg-[var(--color-canvas)] disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </div>
        ) : (
          <h2 aria-live="polite" className="min-w-0 flex-1 truncate text-base font-bold text-[var(--color-ink)]">
            {periodTitle}
          </h2>
        )}
        <div
          className="flex shrink-0 items-center gap-0.5 rounded-xl bg-[var(--color-line)] p-[3px]"
          role="group"
          aria-label={t('Report period')}
        >
          {(
            [
              ['month', t('Month')],
              ['year', t('Year')],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={granularity === value}
              onClick={() => pickGranularity(value)}
              className={
                'min-h-8 rounded-[9px] px-3 text-xs font-semibold transition-colors ' +
                (granularity === value
                  ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                  : 'text-[var(--color-muted)]')
              }
            >
              {text}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={granularity === 'custom'}
            aria-label={t('Custom range')}
            onClick={() => pickGranularity('custom')}
            className={
              'flex min-h-8 items-center rounded-[9px] px-2.5 transition-colors ' +
              (granularity === 'custom'
                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                : 'text-[var(--color-muted)]')
            }
          >
            <CalendarRange size={15} aria-hidden />
          </button>
        </div>
      </div>

      {granularity === 'custom' && (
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

      {report !== null && view === 'flow' && (
        <>
          <Card>
            <CardBody className="space-y-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
                  {t('Left over')}
                </p>
                <p
                  className={
                    'tnum mt-0.5 text-[30px] font-bold leading-tight ' +
                    (net >= 0 ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]')
                  }
                >
                  {formatSignedTHB(net)}
                </p>
                {netChange !== null && netChange !== 0 && (
                  <p className="tnum mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <span
                      className={
                        'rounded-full px-2 py-0.5 font-semibold ' +
                        (netChange > 0
                          ? 'bg-emerald-500/10 text-[var(--color-gain)]'
                          : 'bg-rose-500/10 text-[var(--color-loss)]')
                      }
                    >
                      {netChange > 0 ? '▲' : '▼'} {formatTHB(Math.abs(netChange))}
                    </span>
                    <span className="text-[var(--color-muted)]">{t('vs previous period')}</span>
                  </p>
                )}
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-[var(--color-line)] pt-4">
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
                  label={t('Savings rate')}
                  value={savingsRate === null ? '—' : `${Math.round(savingsRate)}%`}
                  tone={savingsRate === null ? undefined : savingsRate >= 0 ? 'gain' : 'loss'}
                />
              </div>
              {hasActivity && (
                <p className="tnum text-xs text-[var(--color-muted)]">
                  {/* A month's own spending is already its monthly figure. */}
                  {granularity === 'month'
                    ? t('Spent about {day} a day.', { day: formatTHB(perDay) })
                    : t('Spent about {day} a day, {month} a month.', {
                        day: formatTHB(perDay),
                        month: formatTHB(perDay * DAYS_PER_MONTH),
                      })}
                </p>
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

          {!hasActivity && emptyCard}

          {trendError}

          {/* Income vs expense per month */}
          {trendHasActivity && (
            <Card>
              <CardHeader title={granularity === 'month' ? t('Last 6 months') : t('Income vs expense')} />
              <CardBody className="space-y-2">
                <ChartFrame className="h-44">
                  <BarChart data={trendData} barGap={2}>
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <ChartTooltip />
                    {(
                      [
                        ['income', t('Income'), '#10b981'],
                        ['expense', t('Expense'), '#e11d48'],
                      ] as const
                    ).map(([dataKey, name, fill]) => (
                      <Bar
                        key={dataKey}
                        dataKey={dataKey}
                        name={name}
                        fill={fill}
                        radius={[4, 4, 0, 0]}
                        className={granularity === 'month' ? 'cursor-pointer' : undefined}
                        onClick={(bar: { payload?: { month?: string } }) => {
                          const month = bar.payload?.month
                          if (granularity === 'month' && month) goToMonth(month)
                        }}
                      >
                        {trendData.map((m) => (
                          <Cell
                            key={m.month}
                            fill={fill}
                            fillOpacity={granularity !== 'month' || m.month === at ? 1 : 0.35}
                          />
                        ))}
                      </Bar>
                    ))}
                  </BarChart>
                </ChartFrame>
                {granularity === 'month' && (
                  <p className="text-xs text-[var(--color-muted)]">{t('Tap a bar to see that month.')}</p>
                )}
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
                    {trendData.map((m) => (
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

          {report.spendingByCategory.length > 0 && (
            <Card>
              <CardHeader
                title={t('Top spending')}
                action={
                  <Link
                    to={viewLink('categories')}
                    className="text-sm font-medium text-brand-600 hover:text-brand-700"
                  >
                    {t('All categories')} ›
                  </Link>
                }
              />
              <CardBody>
                <CategoryBreakdown
                  report={report}
                  type="expense"
                  items={report.spendingByCategory.slice(0, 5)}
                  total={report.totalExpense}
                  upIsGood={false}
                  compare={report.previous.totalExpense > 0}
                />
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title={t('More reports')} />
            <CardBody className="py-0">
              <ul className="divide-y divide-[var(--color-line)]">
                {moreReports.map((item) => (
                  <li key={item.label}>
                    <Link
                      to={item.to}
                      className="flex min-h-12 items-center justify-between gap-3 text-sm font-medium text-[var(--color-ink)] hover:text-brand-600"
                    >
                      {item.label}
                      <ChevronRight size={16} aria-hidden className="text-[var(--color-muted)]" />
                    </Link>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={() => downloadCsv(report)}
                    className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm font-medium text-[var(--color-ink)] hover:text-brand-600"
                  >
                    {t('Export CSV')}
                    <Download size={16} aria-hidden className="text-[var(--color-muted)]" />
                  </button>
                </li>
              </ul>
            </CardBody>
          </Card>
        </>
      )}

      {report !== null && view === 'categories' && (
        <>
          {!hasActivity && emptyCard}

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

          {hasTrend && <SpendingTrendCard categories={trendSource.spendingByCategory} labels={trendLabels} />}
          {trendError}

          {report.budgets.length > 0 && (
            <BudgetsCard
              budgets={report.budgets}
              months={months.length}
              custom={report.range === 'custom'}
            />
          )}

          {report.topExpenses.length > 0 && (
            <Card id={SECTION.largest} className="scroll-mt-4">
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
            <div id={SECTION.recurring} className="scroll-mt-4">
              <RecurringCard recurring={report.recurringExpense} total={report.totalExpense} />
            </div>
          )}

          {report.spendingByAccount.some((a) => a.accountId !== null) && (
            <div id={SECTION.accounts} className="scroll-mt-4">
              <AmountListCard
                title={t('Spending by account')}
                total={report.totalExpense}
                items={report.spendingByAccount.map((a) => ({
                  key: a.accountId ?? 'none',
                  name: a.name ?? t('No account'),
                  amount: a.amount,
                  color: a.accountId ? accountColor({ id: a.accountId, color: a.color }) : NO_CATEGORY_COLOR,
                  href: a.accountId
                    ? transactionsLink(report, { type: 'expense', account: a.accountId })
                    : undefined,
                }))}
              />
            </div>
          )}

          {report.spendingByLabel.length > 0 && (
            <div id={SECTION.labels} className="scroll-mt-4">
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
            </div>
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
        </>
      )}

      {report !== null && view === 'wealth' && (
        <>
          {trendError}

          {/* Net worth trend */}
          <Card>
            <CardHeader
              title={t('Net worth')}
              action={
                netWorthChange !== null && (
                  <span
                    className={
                      'tnum text-sm font-bold ' +
                      (netWorthChange >= 0 ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]')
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
              {trendData.length > 1 && (
                <ChartFrame className="h-40">
                  <AreaChart data={trendData}>
                    <defs>
                      <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    {/* Fit the axis to the data so small changes stay visible. */}
                    <YAxis hide domain={['auto', 'auto']} />
                    <ChartTooltip barCursor={false} showNames={false} />
                    <Area
                      type="monotone"
                      dataKey="netWorth"
                      name={t('Net worth')}
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#netWorthFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ChartFrame>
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

          {report.dividends.count > 0 && <DividendsCard dividends={report.dividends} />}

          {report.goals.length > 0 && <GoalsCard goals={report.goals} />}
        </>
      )}
    </div>
  )
}
