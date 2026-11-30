// Wealth cards for the Reports page: what net worth is made of, debt paid
// down, dividends received and where savings goals stand.

import { Link } from 'react-router-dom'
import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { formatSignedTHB, formatTHB } from '@/lib/format'
import { goalPlanLine } from '@/lib/goals'
import { t } from '@/lib/i18n'
import type { ReportDebt, ReportDividends, ReportGoal, ReportMonth, ReportWealth } from '@/lib/reports'

const ASSETS_COLOR = '#14b8a6'
const INVESTMENTS_COLOR = '#6366f1'
const DEBTS_COLOR = '#e11d48'

/** Symbols listed under the dividend totals. */
const TOP_SYMBOLS = 5

function signedTone(value: number, upIsGood: boolean): string {
  if (Math.round(value) === 0) return 'text-[var(--color-muted)]'
  return value > 0 === upIsGood ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]'
}

/** Assets, investments and debts now, their change over the range, and per month. */
export function CompositionCard({
  months,
  labels,
  opening,
  unconvertedCount,
}: {
  months: ReportMonth[]
  labels: string[]
  opening: ReportWealth
  /** Foreign accounts / holdings left out for want of a rate. */
  unconvertedCount: number
}) {
  const last = months[months.length - 1]
  const parts = [
    { key: 'assets', label: t('Cash & bank'), color: ASSETS_COLOR, upIsGood: true },
    { key: 'investments', label: t('Investments'), color: INVESTMENTS_COLOR, upIsGood: true },
    { key: 'debts', label: t('Debts'), color: DEBTS_COLOR, upIsGood: false },
  ] as const
  // Debts drawn below zero, so each bar's height above minus below is net worth.
  const data = months.map((m, i) => ({
    label: labels[i],
    assets: m.assets,
    investments: m.investments,
    debts: -m.debts,
  }))

  return (
    <Card>
      <CardHeader title={t('Net worth breakdown')} />
      <CardBody className="space-y-3">
        <ul className="space-y-2">
          {parts.map((p) => {
            const change = last[p.key] - opening[p.key]
            return (
              <li key={p.key} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="flex items-center gap-1.5 font-medium text-[var(--color-ink)]">
                  <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />
                  {p.label}
                </span>
                <span className="tnum flex items-baseline gap-2">
                  <span className="font-semibold text-[var(--color-ink)]">{formatTHB(last[p.key])}</span>
                  <span className={`text-xs font-semibold ${signedTone(change, p.upIsGood)}`}>
                    {formatSignedTHB(change)}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
        {months.length > 1 && (
          <div className="h-40" aria-hidden>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} stackOffset="sign">
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                />
                <ReferenceLine y={0} stroke="#94a3b8" />
                <Tooltip
                  formatter={(value) => formatTHB(Math.abs(Number(value)))}
                  cursor={{ fill: 'rgba(15,23,42,0.04)' }}
                />
                {parts.map((p) => (
                  <Bar key={p.key} dataKey={p.key} name={p.label} stackId="wealth" fill={p.color} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        {/* Text alternative to the chart. */}
        <table className="sr-only">
          <caption>{t('Net worth breakdown by month')}</caption>
          <thead>
            <tr>
              <th>{t('Month')}</th>
              {parts.map((p) => (
                <th key={p.key}>{p.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m, i) => (
              <tr key={m.month}>
                <td>{labels[i]}</td>
                {parts.map((p) => (
                  <td key={p.key}>{formatTHB(m[p.key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-[var(--color-muted)]">
          {t('Changes since the start of the period. Investments use today’s prices for every month.')}
        </p>
        {unconvertedCount > 0 && (
          <p className="text-xs text-[var(--color-loss)]">
            {t('{n} foreign accounts or holdings left out: no exchange rate right now.', {
              n: unconvertedCount,
            })}
          </p>
        )}
      </CardBody>
    </Card>
  )
}

/** How much each debt went down (or up) over the range. */
export function DebtsCard({ debts }: { debts: ReportDebt[] }) {
  const paid = debts.reduce((s, d) => s + (d.opening - d.closing), 0)
  return (
    <Card>
      <CardHeader
        title={t('Debt paydown')}
        action={
          <span className={`tnum text-sm font-bold ${signedTone(paid, true)}`}>
            {paid >= 0
              ? t('{amount} paid', { amount: formatTHB(paid) })
              : t('{amount} more owed', { amount: formatTHB(-paid) })}
          </span>
        }
      />
      <CardBody>
        <ul className="space-y-3">
          {debts.map((d) => {
            const change = d.opening - d.closing
            const original = d.originalAmount ?? 0
            return (
              <li key={d.accountId} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium text-[var(--color-ink)]">
                    {d.name}
                    {d.interestRate !== null && (
                      <span className="ml-1.5 text-xs font-normal text-[var(--color-muted)]">
                        {d.interestRate}%
                      </span>
                    )}
                  </span>
                  <span className="tnum flex shrink-0 items-baseline gap-2">
                    <span className="font-semibold text-[var(--color-ink)]">{formatTHB(d.closing)}</span>
                    <span className={`text-xs font-semibold ${signedTone(change, true)}`}>
                      {formatSignedTHB(-change)}
                    </span>
                  </span>
                </div>
                {original > 0 && (
                  <>
                    <ProgressBar value={Math.max(original - d.closing, 0)} max={original} tone="brand" />
                    <p className="tnum text-xs text-[var(--color-muted)]">
                      {t('{pct}% of {amount} paid off', {
                        pct: Math.round((Math.max(original - d.closing, 0) / original) * 100),
                        amount: formatTHB(original),
                      })}
                    </p>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </CardBody>
    </Card>
  )
}

/** Dividends paid in the range, after tax withheld at source. */
export function DividendsCard({ dividends }: { dividends: ReportDividends }) {
  return (
    <Card>
      <CardHeader title={t('Dividends')} />
      <CardBody className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: t('Received'), value: dividends.netTHB, strong: true },
            { label: t('Gross'), value: dividends.grossTHB },
            { label: t('Tax withheld'), value: dividends.taxTHB },
          ].map((s) => (
            <div key={s.label} className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
                {s.label}
              </p>
              <p
                className={
                  'tnum mt-0.5 truncate text-base font-bold ' +
                  (s.strong ? 'text-[var(--color-gain)]' : 'text-[var(--color-ink)]')
                }
              >
                {formatTHB(s.value)}
              </p>
            </div>
          ))}
        </div>
        {dividends.bySymbol.length > 0 && (
          <ul className="space-y-1.5 border-t border-[var(--color-line)] pt-3">
            {dividends.bySymbol.slice(0, TOP_SYMBOLS).map((r) => (
              <li key={r.symbol} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium text-[var(--color-ink)]">
                  {r.symbol}
                  <span className="ml-1.5 text-xs font-normal text-[var(--color-muted)]">
                    {r.count === 1 ? t('1 payment') : t('{n} payments', { n: r.count })}
                  </span>
                </span>
                <span className="tnum font-semibold text-[var(--color-ink)]">
                  {r.netTHB === null ? '—' : formatTHB(r.netTHB)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-[var(--color-muted)]">
          {t('From your Portfolio dividend records. Dividends you also log as income appear in Income too.')}
          {dividends.unconvertedCount > 0
            ? ' ' +
              t('{n} in another currency left out: no exchange rate right now.', {
                n: dividends.unconvertedCount,
              })
            : dividends.fxRate !== null
              ? ' ' + t('USD converted at ฿{rate}.', { rate: dividends.fxRate.toFixed(2) })
              : ''}
        </p>
      </CardBody>
    </Card>
  )
}

/** Savings goals as they stand today. */
export function GoalsCard({ goals }: { goals: ReportGoal[] }) {
  return (
    <Card>
      <CardHeader
        title={t('Goals')}
        action={
          <Link to="/goals" className="text-sm font-medium text-brand-600 hover:text-brand-700">
            {t('View all')}
          </Link>
        }
      />
      <CardBody className="space-y-3">
        <ul className="space-y-3">
          {goals.map((g) => (
            <li key={g.id} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium text-[var(--color-ink)]">{g.name}</span>
                <span className="tnum shrink-0 text-xs text-[var(--color-muted)]">
                  <span className="font-semibold text-[var(--color-ink)]">{formatTHB(g.saved)}</span>
                  {' / '}
                  {formatTHB(g.target)}
                </span>
              </div>
              <ProgressBar value={g.saved} max={g.target} tone="brand" />
              <p className="tnum text-xs text-[var(--color-muted)]">{goalPlanLine(g)}</p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--color-muted)]">
          {t('Goals show where they stand today, whatever the period.')}
        </p>
      </CardBody>
    </Card>
  )
}
