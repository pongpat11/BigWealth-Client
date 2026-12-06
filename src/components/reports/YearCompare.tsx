// "Year vs year" view of the Reports page: two calendar years (or the same
// stretch of each) side by side — totals, what changed most, month by month,
// and every category with its sub-categories.
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, ChevronDown, Download } from 'lucide-react'
import {
  Bar,
  BarChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { PageHeader } from '@/components/ui/PageHeader'
import { Change } from '@/components/reports/Change'
import { ApiError } from '@/lib/api'
import { categoryColor, categoryIconColor } from '@/lib/categoryColor'
import { formatDate, formatSignedTHB, formatTHB } from '@/lib/format'
import { dateLocale, t } from '@/lib/i18n'
import {
  daysInPeriod,
  getReport,
  localDateKey,
  percentChange,
  transactionsLink,
  type Report,
} from '@/lib/reports'
import {
  byCalendarMonth,
  changeDrivers,
  compareCategories,
  cumulative,
  projectYear,
  sortCategories,
  YEAR_CHOICES,
  yearCompareToCsv,
  yearLabel,
  yearRanges,
  type CategoryDelta,
  type CategorySort,
  type FlowType,
  type YearBasis,
} from '@/lib/yearCompare'

const CURRENT_COLOR: Record<FlowType, string> = { expense: '#e11d48', income: '#10b981' }
const PREVIOUS_COLOR = '#94a3b8'

/** Average days in a month, to turn a daily average into a monthly one. */
const DAYS_PER_MONTH = 365.25 / 12

const selectClass =
  'h-11 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-[15px] text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-brand-500'

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString(dateLocale(), { month: 'short' }),
)

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex gap-1 rounded-xl bg-[var(--color-canvas)] p-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={
            'flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ' +
            (value === o.value
              ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
              : 'text-[var(--color-muted)]')
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Average a month, over the days the report has records for. */
function perMonth(report: Report, total: number): number {
  const days = daysInPeriod(report.dataFrom ?? report.from, report.to)
  return (total / days) * DAYS_PER_MONTH
}

function rangeLabel(r: Pick<Report, 'from' | 'to'>): string {
  return `${formatDate(r.from)} – ${formatDate(r.to)}`
}

function downloadCsv(rows: CategoryDelta[], year: number, vs: number, type: FlowType) {
  const csv = yearCompareToCsv(rows, { current: yearLabel(year), previous: yearLabel(vs) })
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `bigwealth-${type}-${year}-vs-${vs}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function intParam(value: string | null, fallback: number, min: number, max: number): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}

export function YearCompare({ tabs }: { tabs: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const today = localDateKey(new Date())
  const thisYear = +today.slice(0, 4)
  const oldest = thisYear - (YEAR_CHOICES - 1)
  const year = intParam(params.get('y'), thisYear, oldest, thisYear)
  const vs = intParam(params.get('vs'), year === oldest ? year + 1 : year - 1, oldest, thisYear)
  const basis: YearBasis = params.get('basis') === 'full' ? 'full' : 'same'
  const type: FlowType = params.get('type') === 'income' ? 'income' : 'expense'
  const sortParam = params.get('sort')
  const sort: CategorySort = sortParam === 'up' || sortParam === 'down' ? sortParam : 'amount'
  const upIsGood = type === 'income'

  const ranges = yearRanges(year, vs, basis, today)
  const canCut = year === thisYear || vs === thisYear
  const key = `${ranges.current.from}_${ranges.current.to}|${ranges.previous.from}_${ranges.previous.to}`

  const [loaded, setLoaded] = useState<{ key: string; current: Report; previous: Report } | null>(null)
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null)
  const data = loaded && loaded.key === key ? loaded : null
  const error = failed && failed.key === key ? failed.message : null

  useEffect(() => {
    const [a, b] = key.split('|').map((part) => ({ from: part.slice(0, 10), to: part.slice(11) }))
    // The same year twice: nothing to compare, so nothing to load.
    if (a.from === b.from) return
    let active = true
    Promise.all([getReport(a), getReport(b)])
      .then(([current, previous]) => active && setLoaded({ key, current, previous }))
      .catch(
        (err) =>
          active &&
          setFailed({
            key,
            message: err instanceof ApiError ? err.message : t('Could not load the report.'),
          }),
      )
    return () => {
      active = false
    }
  }, [key])

  function update(changes: Record<string, string | null>) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )
  }

  const pick = (r: Report) => ({
    months: r.months,
    rows: type === 'expense' ? r.spendingByCategory : r.incomeByCategory,
  })
  const rows = data ? compareCategories(pick(data.current), pick(data.previous)) : []

  /**
   * Pick the two years. The period switch shows only when one of them is this
   * year; leaving it hidden clears it, so it can't come back set unseen.
   */
  function changeYears(y: number, v: number) {
    update({
      y: String(y),
      vs: String(v),
      ...(y !== thisYear && v !== thisYear ? { basis: null } : {}),
    })
  }

  const years = Array.from({ length: YEAR_CHOICES }, (_, i) => thisYear - i)
  // Jan 1 to today, in the app's date format, whichever basis is picked.
  const sameLabel = `${formatDate(`${thisYear}-01-01`)} – ${formatDate(today)}`

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Reports')}
        subtitle={t('{a} vs {b}', { a: yearLabel(year), b: yearLabel(vs) })}
      />
      {tabs}

      <Card>
        <CardBody className="space-y-3">
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor="yoy-year" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Year')}
              </label>
              <select
                id="yoy-year"
                className={selectClass}
                value={year}
                onChange={(e) => changeYears(+e.target.value, vs)}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {yearLabel(y)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => changeYears(vs, year)}
              aria-label={t('Swap years')}
              title={t('Swap years')}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[var(--color-line)] text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            >
              <ArrowLeftRight size={16} aria-hidden />
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor="yoy-vs" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Compared with')}
              </label>
              <select
                id="yoy-vs"
                className={selectClass}
                value={vs}
                onChange={(e) => changeYears(year, +e.target.value)}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {yearLabel(y)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {canCut && (
            <Segmented
              label={t('Period compared')}
              value={basis}
              onChange={(v) => update({ basis: v === 'same' ? null : v })}
              options={[
                { value: 'same', label: sameLabel },
                { value: 'full', label: t('Full year') },
              ]}
            />
          )}
          <Segmented
            label={t('Compare')}
            value={type}
            onChange={(v) => update({ type: v === 'expense' ? null : v })}
            options={[
              { value: 'expense', label: t('Spending') },
              { value: 'income', label: t('Income') },
            ]}
          />
        </CardBody>
      </Card>

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {error}
            </p>
          </CardBody>
        </Card>
      )}

      {!error && !data && year !== vs && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>
          </CardBody>
        </Card>
      )}

      {year === vs && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Pick two different years to compare.')}</p>
          </CardBody>
        </Card>
      )}

      {data && year !== vs && (
        <>
          <SummaryCard current={data.current} previous={data.previous} year={year} vs={vs} />
          <InsightsCard
            current={data.current}
            previous={data.previous}
            rows={rows}
            year={year}
            vs={vs}
            type={type}
            today={today}
            sameLabel={sameLabel}
            onSameBasis={() => update({ basis: null })}
          />
          <MonthlyCard current={data.current} previous={data.previous} year={year} vs={vs} type={type} />
          {rows.length > 0 && (
            <CategoryCompareCard
              rows={sortCategories(rows, sort)}
              current={data.current}
              previous={data.previous}
              year={year}
              vs={vs}
              type={type}
              sort={sort}
              onSort={(s) => update({ sort: s === 'amount' ? null : s })}
              upIsGood={upIsGood}
            />
          )}
          {rows.length > 0 && (
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => downloadCsv(sortCategories(rows, sort), year, vs, type)}
            >
              <Download size={16} aria-hidden />
              {t('Export CSV')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}

function YearValue({
  label,
  value,
  previous,
  vs,
  change,
  tone,
}: {
  label: string
  value: string
  previous: string
  vs: number
  change: ReactNode
  tone?: 'gain' | 'loss'
}) {
  const color =
    tone === 'gain'
      ? 'text-[var(--color-gain)]'
      : tone === 'loss'
        ? 'text-[var(--color-loss)]'
        : 'text-[var(--color-ink)]'
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">{label}</p>
      <p className={`tnum mt-0.5 truncate text-base font-bold ${color}`}>{value}</p>
      <p className="tnum truncate text-xs text-[var(--color-muted)]">
        {yearLabel(vs)}: {previous} {change}
      </p>
    </div>
  )
}

function SummaryCard({
  current,
  previous,
  year,
  vs,
}: {
  current: Report
  previous: Report
  year: number
  vs: number
}) {
  const against = t('vs {year}', { year: yearLabel(vs) })
  const netA = current.totalIncome - current.totalExpense
  const netB = previous.totalIncome - previous.totalExpense
  const rate = (r: Report) =>
    r.totalIncome > 0 ? ((r.totalIncome - r.totalExpense) / r.totalIncome) * 100 : null
  const rateA = rate(current)
  const rateB = rate(previous)
  const pct = (a: number, b: number, upIsGood: boolean) => {
    const p = percentChange(a, b)
    return p === null ? null : <Change pct={p} upIsGood={upIsGood} against={against} />
  }
  const pts = (a: number | null, b: number | null) => {
    if (a === null || b === null) return null
    // From the rates as shown, so 53% against 53% reads 0.
    const d = Math.round(a) - Math.round(b)
    const cls = d === 0 ? 'text-[var(--color-muted)]' : d > 0 ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]'
    return (
      <span className={`text-xs font-semibold ${cls}`} title={against}>
        {t('{n} pts', { n: `${d > 0 ? '+' : ''}${d}` })}
      </span>
    )
  }
  // A year whose records begin late compares unevenly; say so.
  const lateStart = [
    { r: current, y: year },
    { r: previous, y: vs },
  ].filter(({ r }) => r.dataFrom !== null && r.dataFrom > r.from)
  const empty = [
    { r: current, y: year },
    { r: previous, y: vs },
  ].filter(({ r }) => r.totalIncome === 0 && r.totalExpense === 0)
  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <YearValue
            label={t('Income')}
            value={formatTHB(current.totalIncome)}
            previous={formatTHB(previous.totalIncome)}
            vs={vs}
            tone="gain"
            change={pct(current.totalIncome, previous.totalIncome, true)}
          />
          <YearValue
            label={t('Expense')}
            value={formatTHB(current.totalExpense)}
            previous={formatTHB(previous.totalExpense)}
            vs={vs}
            tone="loss"
            change={pct(current.totalExpense, previous.totalExpense, false)}
          />
          <YearValue
            label={t('Net')}
            value={formatSignedTHB(netA)}
            previous={formatSignedTHB(netB)}
            vs={vs}
            tone={netA >= 0 ? 'gain' : 'loss'}
            change={null}
          />
          <YearValue
            label={t('Savings rate')}
            value={rateA === null ? '—' : `${Math.round(rateA)}%`}
            previous={rateB === null ? '—' : `${Math.round(rateB)}%`}
            vs={vs}
            change={pts(rateA, rateB)}
          />
          <YearValue
            label={t('Spent / month')}
            value={formatTHB(perMonth(current, current.totalExpense))}
            previous={formatTHB(perMonth(previous, previous.totalExpense))}
            vs={vs}
            change={pct(
              perMonth(current, current.totalExpense),
              perMonth(previous, previous.totalExpense),
              false,
            )}
          />
          <YearValue
            label={t('Recurring')}
            value={formatTHB(current.recurringExpense)}
            previous={formatTHB(previous.recurringExpense)}
            vs={vs}
            change={pct(current.recurringExpense, previous.recurringExpense, false)}
          />
        </div>
        <p className="text-xs text-[var(--color-muted)]">
          {t('{a} vs {b}', { a: rangeLabel(current), b: rangeLabel(previous) })}
        </p>
        {empty.map(({ y }) => (
          <p key={y} className="text-xs font-medium text-[var(--color-loss)]">
            {t('No income or spending recorded in {year}.', { year: yearLabel(y) })}
          </p>
        ))}
        {lateStart.map(({ r, y }) => (
          <p key={y} className="text-xs text-[var(--color-muted)]">
            {t('Records for {year} start on {date}, so its totals cover part of the period.', {
              year: yearLabel(y),
              date: formatDate(r.dataFrom!),
            })}
          </p>
        ))}
      </CardBody>
    </Card>
  )
}

function DriverList({
  title,
  rows,
  upIsGood,
}: {
  title: string
  rows: CategoryDelta[]
  upIsGood: boolean
}) {
  if (rows.length === 0) return null
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
        {title}
      </p>
      <ul className="space-y-1.5">
        {rows.map((r) => {
          const good = r.change > 0 === upIsGood
          return (
            <li key={r.key} className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(r) }} />
                <span className="truncate text-[var(--color-ink)]">{r.name}</span>
              </span>
              <span
                className={
                  'tnum shrink-0 font-semibold ' +
                  (good ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]')
                }
              >
                {formatSignedTHB(r.change)}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function InsightsCard({
  current,
  previous,
  rows,
  year,
  vs,
  type,
  today,
  sameLabel,
  onSameBasis,
}: {
  current: Report
  previous: Report
  rows: CategoryDelta[]
  year: number
  vs: number
  type: FlowType
  today: string
  /** "1 Jan – 6 Dec", for the like-for-like switch. */
  sameLabel: string
  /** Switch to comparing both years up to today's date. */
  onSameBasis: () => void
}) {
  const upIsGood = type === 'income'
  const totalA = type === 'expense' ? current.totalExpense : current.totalIncome
  const totalB = type === 'expense' ? previous.totalExpense : previous.totalIncome
  const diff = totalA - totalB
  const pct = percentChange(totalA, totalB)
  const drivers = changeDrivers(rows)
  const projection = projectYear(totalA, current, today)
  // One year still running against a whole one: changes would mostly be the
  // months not yet lived, so say what each comes to instead.
  const runningA = current.to < `${year}-12-31`
  const runningB = previous.to < `${vs}-12-31`
  const uneven = runningA !== runningB
  const a = yearLabel(year)
  const b = yearLabel(vs)

  if (totalA === 0 && totalB === 0) return null

  const running = runningA
    ? { year: yearLabel(year), total: totalA, whole: yearLabel(vs), wholeTotal: totalB }
    : { year: yearLabel(vs), total: totalB, whole: yearLabel(year), wholeTotal: totalA }
  const unevenLine =
    uneven && running.wholeTotal > 0
      ? t('{year} so far: {amount}, {pct} of all of {whole} ({total}).', {
          year: running.year,
          amount: formatTHB(running.total),
          pct: `${Math.round((running.total / running.wholeTotal) * 100)}%`,
          whole: running.whole,
          total: formatTHB(running.wholeTotal),
        })
      : null
  const headline =
    totalB === 0 || uneven
      ? null
      : type === 'expense'
        ? diff >= 0
          ? t('You spent {amount} more ({pct}) in {a} than in {b}.', {
              amount: formatTHB(diff),
              pct: `+${Math.round(pct ?? 0)}%`,
              a,
              b,
            })
          : t('You spent {amount} less ({pct}) in {a} than in {b}.', {
              amount: formatTHB(-diff),
              pct: `${Math.round(pct ?? 0)}%`,
              a,
              b,
            })
        : diff >= 0
          ? t('You earned {amount} more ({pct}) in {a} than in {b}.', {
              amount: formatTHB(diff),
              pct: `+${Math.round(pct ?? 0)}%`,
              a,
              b,
            })
          : t('You earned {amount} less ({pct}) in {a} than in {b}.', {
              amount: formatTHB(-diff),
              pct: `${Math.round(pct ?? 0)}%`,
              a,
              b,
            })
  const good = diff === 0 || diff > 0 === upIsGood

  return (
    <Card>
      <CardHeader title={t('What changed')} />
      <CardBody className="space-y-4">
        {headline && (
          <p className={'text-sm font-semibold ' + (good ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]')}>
            {headline}
          </p>
        )}
        {uneven && (
          <div className="space-y-2">
            {unevenLine && <p className="text-sm font-semibold text-[var(--color-ink)]">{unevenLine}</p>}
            <p className="text-xs text-[var(--color-muted)]">
              {t('Part of a year is set against a whole one, so the changes below are mostly the months still to come.')}{' '}
              <button
                type="button"
                onClick={onSameBasis}
                className="font-medium text-brand-600 hover:text-brand-700"
              >
                {t('Compare {range} instead', { range: sameLabel })}
              </button>
            </p>
          </div>
        )}
        {!uneven && (
          <div className="grid gap-4 sm:grid-cols-2">
            <DriverList title={t('Rose the most')} rows={drivers.up} upIsGood={upIsGood} />
            <DriverList title={t('Fell the most')} rows={drivers.down} upIsGood={upIsGood} />
          </div>
        )}
        {!uneven && drivers.added.length > 0 && (
          <p className="text-xs text-[var(--color-muted)]">
            <span className="font-semibold text-[var(--color-ink)]">{t('New in {year}:', { year: a })}</span>{' '}
            {drivers.added
              .slice(0, 5)
              .map((r) => `${r.name} (${formatTHB(r.current)})`)
              .join(', ')}
          </p>
        )}
        {!uneven && drivers.dropped.length > 0 && (
          <p className="text-xs text-[var(--color-muted)]">
            <span className="font-semibold text-[var(--color-ink)]">{t('Not in {year}:', { year: a })}</span>{' '}
            {drivers.dropped
              .slice(0, 5)
              .map((r) => `${r.name} (${formatTHB(r.previous)})`)
              .join(', ')}
          </p>
        )}
        {projection !== null && (
          <p className="rounded-xl bg-[var(--color-canvas)] p-3 text-sm text-[var(--color-ink)]">
            {type === 'expense'
              ? t('At this pace you will spend about {amount} in {year}.', {
                  amount: formatTHB(projection),
                  year: a,
                })
              : t('At this pace you will earn about {amount} in {year}.', {
                  amount: formatTHB(projection),
                  year: a,
                })}{' '}
            {totalB > 0 && !runningB && (
              <span className="text-[var(--color-muted)]">
                {t('{year} came to {amount}.', { year: b, amount: formatTHB(totalB) })}
              </span>
            )}
          </p>
        )}
      </CardBody>
    </Card>
  )
}

function MonthlyCard({
  current,
  previous,
  year,
  vs,
  type,
}: {
  current: Report
  previous: Report
  year: number
  vs: number
  type: FlowType
}) {
  const [mode, setMode] = useState<'month' | 'running'>('month')
  const pick = (r: Report) => byCalendarMonth(r, r.months.map((m) => m[type]))
  const a = pick(current)
  const b = pick(previous)
  const shownA = mode === 'running' ? cumulative(a) : a
  const shownB = mode === 'running' ? cumulative(b) : b
  // Months neither year reaches are left off the axis.
  const last = Math.max(...[a, b].map((v) => v.findLastIndex((x) => x !== null)))
  const data = MONTHS.slice(0, last + 1).map((label, i) => ({ label, a: shownA[i], b: shownB[i] }))
  const color = CURRENT_COLOR[type]
  const labelA = yearLabel(year)
  const labelB = yearLabel(vs)
  if (last < 0) return null
  return (
    <Card>
      <CardHeader title={type === 'expense' ? t('Spending by month') : t('Income by month')} />
      <CardBody className="space-y-3">
        <Segmented
          label={t('Chart')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'month', label: t('Each month') },
            { value: 'running', label: t('Running total') },
          ]}
        />
        <div className="h-48" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            {mode === 'month' ? (
              <BarChart data={data} barGap={1}>
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis hide />
                <Tooltip
                  formatter={(value) => formatTHB(Number(value))}
                  cursor={{ fill: 'rgba(15,23,42,0.04)' }}
                />
                <Bar dataKey="b" name={labelB} fill={PREVIOUS_COLOR} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="a" name={labelA} fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            ) : (
              <LineChart data={data}>
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis hide />
                <Tooltip formatter={(value) => formatTHB(Number(value))} />
                <Line
                  dataKey="b"
                  name={labelB}
                  stroke={PREVIOUS_COLOR}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="a"
                  name={labelA}
                  stroke={color}
                  strokeWidth={2.5}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
        <ul className="flex gap-4 text-xs text-[var(--color-muted)]" aria-hidden>
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
            {labelA}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: PREVIOUS_COLOR }} />
            {labelB}
          </li>
        </ul>
        <table className="sr-only">
          <caption>{type === 'expense' ? t('Spending by month') : t('Income by month')}</caption>
          <thead>
            <tr>
              <th>{t('Month')}</th>
              <th>{labelA}</th>
              <th>{labelB}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((m) => (
              <tr key={m.label}>
                <td>{m.label}</td>
                <td>{m.a === null ? '—' : formatTHB(m.a)}</td>
                <td>{m.b === null ? '—' : formatTHB(m.b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  )
}

function CategoryCompareCard({
  rows,
  current,
  previous,
  year,
  vs,
  type,
  sort,
  onSort,
  upIsGood,
}: {
  rows: CategoryDelta[]
  current: Report
  previous: Report
  year: number
  vs: number
  type: FlowType
  sort: CategorySort
  onSort: (sort: CategorySort) => void
  upIsGood: boolean
}) {
  const [open, setOpen] = useState<string | null>(null)
  const max = Math.max(...rows.map((r) => Math.max(r.current, r.previous)), 1)
  const total = type === 'expense' ? current.totalExpense : current.totalIncome
  const against = t('vs {year}', { year: yearLabel(vs) })
  return (
    <Card>
      <CardHeader title={type === 'expense' ? t('Spending by category') : t('Income by category')} />
      <CardBody className="space-y-4">
        <Segmented
          label={t('Sort by')}
          value={sort}
          onChange={onSort}
          options={[
            { value: 'amount', label: t('Largest') },
            { value: 'up', label: t('Rose most') },
            { value: 'down', label: t('Fell most') },
          ]}
        />
        <ul className="space-y-4">
          {rows.map((r) => {
            const isOpen = open === r.key
            const share = total > 0 ? Math.round((r.current / total) * 100) : 0
            return (
              <li key={r.key}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : r.key)}
                  className="block w-full space-y-1 text-left"
                >
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate font-medium text-[var(--color-ink)]">{r.name}</span>
                      {r.pct !== null ? (
                        <Change pct={r.pct} upIsGood={upIsGood} against={against} />
                      ) : r.current > 0 ? (
                        <span className="text-xs font-semibold text-[var(--color-muted)]">{t('First time')}</span>
                      ) : null}
                    </span>
                    <span className="tnum flex shrink-0 items-center gap-1 text-xs text-[var(--color-muted)]">
                      <span>
                        <span className="font-semibold text-[var(--color-ink)]">{formatTHB(r.current)}</span> ·{' '}
                        {share}%
                      </span>
                      <ChevronDown
                        size={14}
                        aria-hidden
                        className={'transition-transform ' + (isOpen ? 'rotate-180' : '')}
                      />
                    </span>
                  </div>
                  <div className="space-y-0.5" aria-hidden>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--color-canvas)]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${(r.current / max) * 100}%`, backgroundColor: categoryColor(r) }}
                      />
                    </div>
                    <div className="h-1 overflow-hidden rounded-full bg-[var(--color-canvas)]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${(r.previous / max) * 100}%`, backgroundColor: PREVIOUS_COLOR }}
                      />
                    </div>
                  </div>
                  <p className="tnum text-xs text-[var(--color-muted)]">
                    {yearLabel(vs)}: {formatTHB(r.previous)} ·{' '}
                    <span className={r.change === 0 ? '' : r.change > 0 === upIsGood ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]'}>
                      {formatSignedTHB(r.change)}
                    </span>
                  </p>
                </button>
                {isOpen && (
                  <CategoryDetail
                    row={r}
                    current={current}
                    previous={previous}
                    year={year}
                    vs={vs}
                    type={type}
                    upIsGood={upIsGood}
                  />
                )}
              </li>
            )
          })}
        </ul>
      </CardBody>
    </Card>
  )
}

function CategoryDetail({
  row,
  current,
  previous,
  year,
  vs,
  type,
  upIsGood,
}: {
  row: CategoryDelta
  current: Report
  previous: Report
  year: number
  vs: number
  type: FlowType
  upIsGood: boolean
}) {
  const last = Math.max(
    row.monthlyCurrent.findLastIndex((x) => x !== null),
    row.monthlyPrevious.findLastIndex((x) => x !== null),
  )
  const data = MONTHS.slice(0, last + 1).map((label, i) => ({
    label,
    a: row.monthlyCurrent[i],
    b: row.monthlyPrevious[i],
  }))
  const against = t('vs {year}', { year: yearLabel(vs) })
  const avgA = perMonth(current, row.current)
  const avgB = perMonth(previous, row.previous)
  return (
    <div className="mt-2 space-y-3 rounded-xl bg-[var(--color-canvas)] p-3">
      <div className="flex items-center gap-2">
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-full"
          style={{ backgroundColor: categoryColor(row) + '20', color: categoryIconColor(row) }}
        >
          <Icon name={row.icon ?? 'Circle'} size={14} aria-hidden />
        </span>
        <p className="tnum text-xs text-[var(--color-muted)]">
          {t('Per month')}:{' '}
          <span className="font-semibold text-[var(--color-ink)]">{formatTHB(avgA)}</span> ·{' '}
          {yearLabel(vs)} {formatTHB(avgB)}
        </p>
      </div>
      {last >= 0 && (
        <div className="h-24" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} barGap={0}>
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} interval={0} />
              <Tooltip formatter={(value) => formatTHB(Number(value))} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
              <Bar dataKey="b" name={yearLabel(vs)} fill={PREVIOUS_COLOR} radius={[2, 2, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="a" name={yearLabel(year)} fill={categoryColor(row)} radius={[2, 2, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {row.subcategories.length > 0 && (
        <ul className="space-y-1.5">
          {row.subcategories.map((s) => {
            const pct = percentChange(s.current, s.previous)
            return (
              <li key={s.key} className="flex items-baseline justify-between gap-2 text-sm text-[var(--color-ink)]">
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate">{s.name ?? t('No sub-category')}</span>
                  {pct !== null && <Change pct={pct} upIsGood={upIsGood} against={against} />}
                </span>
                <span className="tnum shrink-0 text-xs text-[var(--color-muted)]">
                  <span className="font-semibold text-[var(--color-ink)]">{formatTHB(s.current)}</span> ·{' '}
                  {yearLabel(vs)} {formatTHB(s.previous)}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {row.categoryId && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Link
            to={transactionsLink(current, { type, category: row.categoryId })}
            className="text-sm font-medium text-brand-600 hover:text-brand-700"
          >
            {t('View {year} transactions', { year: yearLabel(year) })}
          </Link>
          <Link
            to={transactionsLink(previous, { type, category: row.categoryId })}
            className="text-sm font-medium text-brand-600 hover:text-brand-700"
          >
            {t('View {year} transactions', { year: yearLabel(vs) })}
          </Link>
        </div>
      )}
    </div>
  )
}
