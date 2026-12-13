import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownUp, ChevronDown, PieChart as PieIcon, Plus, RefreshCw, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { Skeleton } from '@/components/ui/Skeleton'
import { Sheet } from '@/components/ui/Sheet'
import { DividendForm } from '@/components/portfolio/DividendForm'
import { DividendTable } from '@/components/portfolio/DividendTable'
import { HoldingForm } from '@/components/portfolio/HoldingForm'
import { ConfirmDividendForm, PendingDividends } from '@/components/portfolio/PendingDividends'
import { AssetLogo } from '@/components/portfolio/AssetLogo'
import { FxNote, Message } from '@/components/portfolio/shared'
import {
  accountLabel,
  gainTone,
  native,
  priceAge,
  selectClass,
} from '@/components/portfolio/format'
import { reinsert, useUndoableDelete } from '@/lib/useUndoableDelete'
import { useDeletedHolding } from '@/lib/holdingHandoff'
import { ApiError } from '@/lib/api'
import { clearApiCache } from '@/lib/apiCache'
import { listAccounts, type Account } from '@/lib/accounts'
import type { Currency } from '@/lib/transactions'
import { accountColor } from '@/lib/accountMeta'
import { formatDate, formatPercent, formatSignedTHB, formatTHB } from '@/lib/format'
import { getLanguage, t } from '@/lib/i18n'
import {
  ASSET_CLASSES,
  ASSET_CLASS_META,
  deleteDividend,
  deleteHolding,
  dismissDividend,
  getPortfolio,
  GOLD_UNITS,
  GOLD_UNIT_META,
  goldUnitOf,
  groupByAccount,
  holdingQuantityText,
  isHeld,
  listDividends,
  listPendingDividends,
  NO_ACCOUNT,
  roundPercents,
  sortHoldings,
  syncDividends,
  totalValueTHB,
  type AccountGroup,
  type HoldingGroupBy,
  type HoldingSort,
  type Dividend,
  type DividendList,
  type Holding,
  type Portfolio as PortfolioData,
} from '@/lib/portfolio'

/** A price older than this is shown with its date on the row. */
const STALE_PRICE_MS = 3 * 24 * 60 * 60 * 1000

function isStalePrice(holding: Holding): boolean {
  return Date.now() - new Date(holding.priceUpdatedAt).getTime() > STALE_PRICE_MS
}

/**
 * Keys of the detected dividends waiting to be confirmed: account and symbol,
 * so a stock held in two accounts gets the dot only where the dividend is.
 */
function dividendKey(accountId: string | null | undefined, symbol: string): string {
  return `${accountId ?? ''}:${symbol}`
}

function hasPendingDividend(pending: ReadonlySet<string>, holding: Holding): boolean {
  return pending.has(dividendKey(holding.accountId, holding.symbol))
}

function HoldingRow({
  holding,
  account,
  search,
  pending = false,
}: {
  holding: Holding
  /**
   * Account name to show; null flags a holding with no account; undefined or
   * '' (name not loaded) shows nothing.
   */
  account?: string | null
  /** The page's query string, kept so "back" returns to the same filter. */
  search: string
  /** A detected dividend for this symbol waits to be confirmed. */
  pending?: boolean
}) {
  const arrow = holding.gainPct === null ? '' : holding.gainPct > 0 ? '▲ ' : holding.gainPct < 0 ? '▼ ' : ''
  return (
    <Link
      to={`/portfolio/${holding.id}`}
      state={{ from: `/portfolio${search}` }}
      className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-[var(--color-canvas)]"
    >
      <AssetLogo assetClass={holding.assetClass} symbol={holding.symbol} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--color-ink)]">
          <span className="truncate">{holding.symbol}</span>
          {pending && (
            <span
              role="img"
              aria-label={t('Dividend to confirm')}
              className="size-2 shrink-0 rounded-full bg-brand-500"
            />
          )}
        </p>
        <p className="truncate text-xs text-[var(--color-muted)]">
          {/* A name says what it is; without one, how much and at what price. */}
          <span className={holding.name ? '' : 'tnum'}>
            {holding.name ??
              `${holdingQuantityText(holding)} · ${native(holding.price, holding.currency)}`}
          </span>
          {account ? (
            <>
              <span aria-hidden> · </span>
              <span>{account}</span>
            </>
          ) : (
            account === null && (
              <>
                <span aria-hidden> · </span>
                <span className="font-medium text-amber-600">{t('No account')}</span>
              </>
            )
          )}
          {/* An old price would pass for today's: say when it's from. */}
          {isStalePrice(holding) && (
            <>
              <span aria-hidden> · </span>
              <span className="font-medium text-amber-600">{priceAge(holding.priceUpdatedAt)}</span>
            </>
          )}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="tnum text-sm font-semibold text-[var(--color-ink)]">
          {holding.marketValueTHB !== null
            ? formatTHB(holding.marketValueTHB)
            : native(holding.marketValue, holding.currency)}
        </p>
        <p className={`tnum text-xs font-medium ${gainTone(holding.gainPct)}`}>
          {holding.gainPct === null ? '—' : `${arrow}${formatPercent(holding.gainPct)}`}
        </p>
      </div>
    </Link>
  )
}

/**
 * Holdings grouped for the list: one section per asset class, except gold,
 * which gets a section per unit (baht-weight and troy ounces don't add up).
 */
function holdingGroups(holdings: Holding[]) {
  const groups: { key: string; title: string; total?: string; value: string | null; rows: Holding[] }[] = []
  // Baht total of a group; left out for a single row (it would repeat the
  // row's value) and when none of it converts (no exchange rate).
  const value = (rows: Holding[]) =>
    rows.length > 1 && rows.some((h) => h.marketValueTHB !== null)
      ? formatTHB(totalValueTHB(rows))
      : null
  for (const assetClass of ASSET_CLASSES) {
    const rows = holdings.filter((h) => h.assetClass === assetClass)
    if (rows.length === 0) continue
    if (assetClass !== 'gold') {
      groups.push({ key: assetClass, title: ASSET_CLASS_META[assetClass].label, value: value(rows), rows })
      continue
    }
    for (const unit of GOLD_UNITS) {
      const unitRows = rows.filter((h) => goldUnitOf(h) === unit)
      if (unitRows.length === 0) continue
      const quantity = unitRows.reduce((sum, h) => sum + h.quantity, 0)
      groups.push({
        key: `gold-${unit}`,
        title: `${ASSET_CLASS_META.gold.label} · ${GOLD_UNIT_META[unit].label}`,
        total: t('{qty} total', {
          qty: holdingQuantityText({ assetClass: 'gold', goldUnit: unit, currency: 'THB', quantity }),
        }),
        value: value(unitRows),
        rows: unitRows,
      })
    }
  }
  return groups
}

/** Ways the allocation bar can be cut: the list's grouping, or by currency. */
type AllocationLens = HoldingGroupBy | 'currency'

/** Currencies in the order the allocation lists them. */
const CURRENCY_ORDER: Currency[] = ['THB', 'USD']
const CURRENCY_COLOR: Record<Currency, string> = { THB: '#0ea5e9', USD: '#6366f1' }

/** Colour of the "no account" group: a neutral grey, so it never matches an account's colour. */
const NO_ACCOUNT_COLOR = '#94a3b8'

/** Colour of an account group whose account isn't known yet (no guessed colour that would then change). */
const PENDING_ACCOUNT_COLOR = '#cbd5e1'

/**
 * Name and colour of an account group's account (or of the unassigned group).
 * `accountsFailed`: the account list could not load, so its names are unknown.
 */
function groupAccount(group: AccountGroup, accounts: Account[] | null, accountsFailed: boolean) {
  if (group.accountId === null) return { name: t('No account'), institution: null, color: NO_ACCOUNT_COLOR }
  if (accounts === null) {
    return { name: accountsFailed ? t('Account') : t('Loading…'), institution: null, color: PENDING_ACCOUNT_COLOR }
  }
  const account = accounts.find((a) => a.id === group.accountId)
  if (!account) {
    return { name: t('Deleted account'), institution: null, color: accountColor({ id: group.accountId }) }
  }
  return { name: account.name, institution: account.institution, color: accountColor(account) }
}

/** One account's card in the by-account view: a header that folds, then its holdings. */
function AccountSection({
  group,
  accounts,
  accountsFailed,
  pct,
  sortBy,
  open,
  onToggle,
  search,
  pendingSymbols,
}: {
  group: AccountGroup
  accounts: Account[] | null
  accountsFailed: boolean
  /** Whole percent of the portfolio. */
  pct: number
  sortBy: HoldingSort
  open: boolean
  onToggle: () => void
  search: string
  pendingSymbols: ReadonlySet<string>
}) {
  const { name, institution, color } = groupAccount(group, accounts, accountsFailed)
  const bodyId = `portfolio-account-${group.accountId ?? 'none'}`
  const mixPct = roundPercents(group.mix.map((m) => m.valueTHB))
  const mixTotal = group.mix.reduce((sum, m) => sum + m.valueTHB, 0)
  const details = [
    institution,
    group.holdings.length === 1 ? t('1 item') : t('{n} items', { n: group.holdings.length }),
    // Nothing in baht (no exchange rate): no share to speak of.
    group.converted && t('{pct}% of portfolio', { pct }),
  ].filter(Boolean)
  const arrow = group.gainPct === null ? '' : group.gainPct > 0 ? '▲ ' : group.gainPct < 0 ? '▼ ' : ''
  return (
    <section aria-label={name} className="overflow-hidden rounded-2xl bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="flex w-full flex-col gap-2 px-4 pt-3.5 pb-3 text-left transition-colors hover:bg-[var(--color-canvas)] focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        <span className="flex w-full items-start justify-between gap-3">
          <span className="flex min-w-0 items-start gap-2.5">
            <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
            <span className="min-w-0">
              <span
                className={
                  'block truncate text-[15px] font-semibold ' +
                  (group.accountId === null ? 'text-amber-600' : 'text-[var(--color-ink)]')
                }
              >
                {name}
              </span>
              <span className="tnum block text-xs text-[var(--color-muted)]">{details.join(' · ')}</span>
            </span>
          </span>
          <span className="flex shrink-0 items-start gap-2">
            <span className="text-right">
              <span className="tnum block text-[15px] font-bold text-[var(--color-ink)]">
                {group.converted ? formatTHB(group.valueTHB) : '—'}
              </span>
              <span className={`tnum block text-xs font-medium ${gainTone(group.gainPct)}`}>
                {group.gainPct === null ? '—' : `${arrow}${formatPercent(group.gainPct)}`}
              </span>
            </span>
            <ChevronDown
              size={18}
              aria-hidden
              className={'mt-0.5 text-[var(--color-muted)] transition-transform motion-reduce:transition-none ' + (open ? 'rotate-180' : '')}
            />
          </span>
        </span>
        {group.mix.length > 0 && (
          <span
            role="img"
            aria-label={group.mix
              .map((m, i) => `${ASSET_CLASS_META[m.assetClass].label} ${mixPct[i]}%`)
              .join(', ')}
            className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--color-canvas)]"
          >
            {group.mix.map((m) => (
              <span
                key={m.assetClass}
                className="h-full"
                style={{
                  width: `${(m.valueTHB / mixTotal) * 100}%`,
                  background: ASSET_CLASS_META[m.assetClass].color,
                }}
              />
            ))}
          </span>
        )}
      </button>
      {open && (
        <div id={bodyId} className="divide-y divide-[var(--color-line)] border-t border-[var(--color-line)] px-4">
          {sortHoldings(group.holdings, sortBy).map((h) => (
            <HoldingRow key={h.id} holding={h} search={search} pending={hasPendingDividend(pendingSymbols, h)} />
          ))}
          {group.accountId !== null && (
            <Link
              to={`/accounts/${group.accountId}`}
              className="flex min-h-11 items-center justify-end text-xs font-semibold text-brand-700 hover:text-brand-800"
            >
              {t('View account')} →
            </Link>
          )}
        </div>
      )}
    </section>
  )
}

function HoldingsTab({
  portfolio,
  accountNames,
  accounts,
  accountsFailed,
  sortBy,
  onSortChange,
  groupBy,
  onGroupByChange,
  search,
  pendingSymbols,
  showSold,
  onShowSoldChange,
}: {
  portfolio: PortfolioData
  /** Account id -> name for row chips; undefined hides them. */
  accountNames?: Map<string, string>
  /** Investment accounts, for the by-account view (null while loading). */
  accounts: Account[] | null
  /** The account list could not load (names unknown). */
  accountsFailed: boolean
  sortBy: HoldingSort
  onSortChange: (s: HoldingSort) => void
  groupBy: HoldingGroupBy
  /** Undefined hides the grouping switch (the page is narrowed to one account). */
  onGroupByChange?: (g: HoldingGroupBy) => void
  search: string
  /** Symbols with a detected dividend waiting to be confirmed (a dot on the row). */
  pendingSymbols: ReadonlySet<string>
  /** Whether the sold-out holdings (0 units left) are unfolded at the bottom. */
  showSold: boolean
  onShowSoldChange: (show: boolean) => void
}) {
  // Sold-out holdings (0 units, kept for their trade history) stay out of the
  // groups and the allocation; they sit folded in their own section at the end.
  const held = useMemo(() => portfolio.holdings.filter(isHeld), [portfolio.holdings])
  const soldOut = useMemo(
    () => portfolio.holdings.filter((h) => !isHeld(h)).sort((a, b) => a.symbol.localeCompare(b.symbol)),
    [portfolio.holdings],
  )
  // Text in the holdings search box; non-empty shows one flat list of matches.
  const [query, setQuery] = useState('')
  // The box shows from 4 holdings; with fewer (a narrower filter, a delete)
  // a leftover query must not hide the list with no way to clear it.
  const searchable = portfolio.holdings.length > 3
  const needle = searchable ? query.trim().toLowerCase() : ''
  const matches = useMemo(() => {
    if (!needle) return []
    return sortHoldings(
      portfolio.holdings.filter((h) =>
        [h.symbol, h.name, h.accountId ? accountNames?.get(h.accountId) : null].some((v) =>
          v?.toLowerCase().includes(needle),
        ),
      ),
      sortBy,
    )
  }, [needle, portfolio.holdings, accountNames, sortBy])
  // Account cards folded shut (by account id, 'none' for unassigned).
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const byAccount = groupBy === 'account'
  const accountGroups = useMemo(
    () => (byAccount ? groupByAccount(held) : []),
    [byAccount, held],
  )
  // The allocation can also be seen by currency; that view leaves the list as it is.
  const [byCurrency, setByCurrency] = useState(false)
  const currencies = useMemo(
    () => CURRENCY_ORDER.filter((c) => held.some((h) => h.currency === c && h.marketValueTHB !== null)),
    [held],
  )
  const lens: AllocationLens = byCurrency && currencies.length > 1 ? 'currency' : groupBy
  // The bar and its legend follow the grouping.
  const slices = lens === 'currency'
    ? currencies.map((c) => ({
        key: c,
        label: c,
        color: CURRENCY_COLOR[c],
        valueTHB: totalValueTHB(held.filter((h) => h.currency === c)),
      }))
    : byAccount
    ? accountGroups
        .filter((g) => g.valueTHB > 0)
        .map((g) => {
          const { name, color } = groupAccount(g, accounts, accountsFailed)
          return { key: g.accountId ?? 'none', label: name, color, valueTHB: g.valueTHB }
        })
    : portfolio.allocation.map((s) => ({
        key: s.assetClass,
        label: ASSET_CLASS_META[s.assetClass].label,
        color: ASSET_CLASS_META[s.assetClass].color,
        valueTHB: s.valueTHB,
      }))
  // Whole percentages that add up to 100.
  const allocationPct = roundPercents(slices.map((s) => s.valueTHB))
  const sliceTotal = slices.reduce((sum, s) => sum + s.valueTHB, 0)
  // The ways the allocation can be cut: by account only across accounts, by
  // currency only when there is more than one.
  const lenses: [AllocationLens, string][] = [
    ['class', t('By asset class')],
    ...(onGroupByChange ? [['account', t('By account')] as [AllocationLens, string]] : []),
    ...(currencies.length > 1 ? [['currency', t('By currency')] as [AllocationLens, string]] : []),
  ]
  function pickLens(next: AllocationLens) {
    setByCurrency(next === 'currency')
    if (next !== 'currency' && next !== groupBy) onGroupByChange?.(next)
  }
  const sortable = held.length > 1
  const groupPct = roundPercents(accountGroups.map((g) => g.valueTHB))
  function toggleFold(key: string) {
    setFolded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  if (portfolio.holdings.length === 0) {
    return (
      <Card>
        <CardBody className="flex flex-col items-center gap-3 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-[var(--color-canvas)] text-[var(--color-muted)]">
            <PieIcon size={22} aria-hidden />
          </span>
          <p className="text-sm text-[var(--color-muted)]">
            {t('No holdings yet. Add a stock, fund, crypto or gold position to see your portfolio.')}
          </p>
        </CardBody>
      </Card>
    )
  }

  return (
    <>
      {/* Nothing worth anything yet (say, prices still to fill in): no shares to draw. */}
      {slices.length > 0 && sliceTotal > 0 && (
        <Card>
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--color-ink)]">
                {lens === 'account'
                  ? t('Allocation by account')
                  : lens === 'currency'
                    ? t('Allocation by currency')
                    : t('Allocation')}
              </h2>
              {lenses.length > 1 && (
                <div
                  className="flex items-center gap-0.5 rounded-xl bg-[var(--color-line)] p-[3px]"
                  role="group"
                  aria-label={t('Group holdings by')}
                >
                  {lenses.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={lens === value}
                      onClick={() => pickLens(value)}
                      className={
                        'min-h-8 rounded-[9px] px-3 text-xs font-semibold transition-colors ' +
                        (lens === value
                          ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                          : 'text-[var(--color-muted)]')
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div
              role="img"
              aria-label={slices.map((slice, i) => `${slice.label} ${allocationPct[i]}%`).join(', ')}
              className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--color-canvas)]"
            >
              {slices.map((slice) => (
                <span
                  key={slice.key}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                  style={{ width: `${(slice.valueTHB / sliceTotal) * 100}%`, background: slice.color }}
                />
              ))}
            </div>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {slices.map((slice, i) => (
                <li key={slice.key} className="flex min-w-0 items-start gap-1.5 text-xs">
                  <span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: slice.color }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-1.5">
                      <span className="truncate text-[var(--color-muted)]">{slice.label}</span>
                      <span className="tnum shrink-0 font-semibold text-[var(--color-ink)]">{allocationPct[i]}%</span>
                    </span>
                    <span className="tnum block text-[11px] text-[var(--color-muted)] opacity-80">
                      {formatTHB(slice.valueTHB)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      {(searchable || sortable) && (
        <div className="flex items-center gap-2">
          {searchable && (
            <div className="relative min-w-0 flex-1">
              <Search
                size={16}
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-muted)]"
              />
              <input
                type="search"
                aria-label={t('Search holdings')}
                placeholder={t('Search holdings')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('')
                }}
                autoComplete="off"
                spellCheck={false}
                className="h-11 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] pr-10 pl-10 text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-muted)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-500 [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t('Clear search')}
                  className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--color-muted)] hover:bg-[var(--color-canvas)]"
                >
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
          )}
          {sortable && (
            <div className={'relative shrink-0 ' + (searchable ? '' : 'ml-auto')}>
              <ArrowDownUp
                size={14}
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-muted)]"
              />
              <select
                aria-label={t('Sort holdings')}
                value={sortBy}
                onChange={(e) => onSortChange(e.target.value as HoldingSort)}
                className="h-11 appearance-none rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] pr-8 pl-8 text-sm font-medium text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-500"
              >
                <option value="value">{t('Value')}</option>
                <option value="gain">{t('Gain')}</option>
                <option value="symbol">{t('A–Z')}</option>
              </select>
              <ChevronDown
                size={14}
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[var(--color-muted)]"
              />
            </div>
          )}
        </div>
      )}
      {needle && (
        <section aria-label={t('Search results')} className="space-y-1.5">
          <h2 role="status" className="px-1 text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
            {matches.length === 0
              ? t('No holdings match "{query}"', { query: query.trim() })
              : t('{count} matching', { count: matches.length })}
          </h2>
          {matches.length > 0 && (
            <Card>
              <CardBody className="divide-y divide-[var(--color-line)] py-0">
                {matches.map((h) => (
                  <HoldingRow
                    key={h.id}
                    holding={h}
                    account={accountNames && (h.accountId ? (accountNames.get(h.accountId) ?? '') : null)}
                    search={search}
                    pending={hasPendingDividend(pendingSymbols, h)}
                  />
                ))}
              </CardBody>
            </Card>
          )}
        </section>
      )}
      {!needle && byAccount &&
        accountGroups.map((group, i) => {
          const key = group.accountId ?? 'none'
          return (
            <AccountSection
              key={key}
              group={group}
              accounts={accounts}
              accountsFailed={accountsFailed}
              pct={groupPct[i]}
              sortBy={sortBy}
              open={!folded.has(key)}
              onToggle={() => toggleFold(key)}
              search={search}
              pendingSymbols={pendingSymbols}
            />
          )
        })}
      {!needle && held.length === 0 && (
        <Card>
          <CardBody className="py-8 text-center text-sm text-[var(--color-muted)]">
            {t('Nothing held right now: every holding here has been sold.')}
          </CardBody>
        </Card>
      )}
      {!needle && !byAccount && holdingGroups(held).map(({ key, title, total, value, rows: groupRows }) => {
        const rows = sortHoldings(groupRows, sortBy)
        return (
          <section key={key} aria-label={title} className="space-y-1.5">
            <h2 className="flex items-baseline justify-between gap-2 px-1 text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
              <span className="min-w-0 truncate">{title}</span>
              <span className="tnum flex shrink-0 items-baseline gap-1.5 normal-case tracking-normal">
                {total && <span>{total}</span>}
                {total && value && <span aria-hidden>·</span>}
                {value && <span className="text-[var(--color-ink)]">{value}</span>}
              </span>
            </h2>
            <Card>
              <CardBody className="divide-y divide-[var(--color-line)] py-0">
                {rows.map((h) => (
                  <HoldingRow
                    key={h.id}
                    holding={h}
                    account={accountNames && (h.accountId ? (accountNames.get(h.accountId) ?? '') : null)}
                    search={search}
                    pending={hasPendingDividend(pendingSymbols, h)}
                  />
                ))}
              </CardBody>
            </Card>
          </section>
        )
      })}
      {!needle && soldOut.length > 0 && (
        <section aria-label={t('Sold out')} className="overflow-hidden rounded-2xl bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
          <button
            type="button"
            aria-expanded={showSold}
            aria-controls="portfolio-sold-out"
            onClick={() => onShowSoldChange(!showSold)}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--color-canvas)] focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[var(--color-ink)]">
                {t('Sold out')} <span className="tnum font-normal text-[var(--color-muted)]">({soldOut.length})</span>
              </span>
              {!showSold && (
                <span className="block truncate text-xs text-[var(--color-muted)]">
                  {soldOut.map((h) => h.symbol).join(', ')}
                </span>
              )}
            </span>
            <ChevronDown
              size={18}
              aria-hidden
              className={'shrink-0 text-[var(--color-muted)] transition-transform motion-reduce:transition-none ' + (showSold ? 'rotate-180' : '')}
            />
          </button>
          {showSold && (
            <div id="portfolio-sold-out" className="divide-y divide-[var(--color-line)] border-t border-[var(--color-line)] px-4">
              {soldOut.map((h) => (
                <HoldingRow
                  key={h.id}
                  holding={h}
                  account={accountNames && (h.accountId ? (accountNames.get(h.accountId) ?? '') : null)}
                  search={search}
                  pending={hasPendingDividend(pendingSymbols, h)}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  )
}

function DividendsTab({
  accountId,
  reloadKey,
  onChanged,
  accounts,
  accountsFailed,
  holdings,
  pending,
  onPendingChanged,
  onSkip,
}: {
  accountId?: string
  reloadKey: number
  onChanged: () => void
  /** Detected dividends waiting for the user (skipped ones already left out). */
  pending: Dividend[]
  /** Reload the pending list from the server. */
  onPendingChanged: () => void
  /** Hide a pending dividend while its skip can still be undone (false: show it again). */
  onSkip: (id: string, skipped: boolean) => void
  /** For the edit form. */
  accounts: Account[] | null
  accountsFailed: boolean
  holdings: Holding[]
}) {
  const thisYear = new Date().getFullYear()
  const [allYears, setAllYears] = useState(false)
  const [data, setData] = useState<DividendList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Dividend | null>(null)
  const [confirming, setConfirming] = useState<Dividend | null>(null)

  useEffect(() => {
    let active = true
    listDividends(allYears ? undefined : thisYear, accountId)
      .then((list) => {
        if (!active) return
        setData(list)
        setError(null)
      })
      .catch(
        (err) =>
          active && setError(err instanceof ApiError ? err.message : t('Could not load dividends.')),
      )
    return () => {
      active = false
    }
  }, [allYears, thisYear, accountId, reloadKey])

  const undoable = useUndoableDelete()

  function handleDelete(dividend: Dividend) {
    const index = (data?.items ?? []).findIndex((d) => d.id === dividend.id)
    const setItems = (fn: (items: Dividend[]) => Dividend[]) =>
      setData((list) => (list ? { ...list, items: fn(list.items) } : list))
    undoable.remove({
      message: t('Deleted {name} dividend', { name: dividend.symbol }),
      hide: () => setItems((items) => items.filter((d) => d.id !== dividend.id)),
      restore: () => setItems((items) => reinsert(items, dividend, index)),
      commit: () => deleteDividend(dividend.id),
      // Totals come from the server.
      onCommitted: onChanged,
    })
  }

  function handleDismiss(dividend: Dividend) {
    // Hidden by id rather than removed, so a reload during the undo window
    // (after confirming another, say) can't bring it back or duplicate it.
    undoable.remove({
      message: t('Skipped {name} dividend', { name: dividend.symbol }),
      hide: () => onSkip(dividend.id, true),
      restore: () => onSkip(dividend.id, false),
      commit: () => dismissDividend(dividend.id).then(() => undefined),
      onCommitted: onPendingChanged,
    })
  }

  return (
    <>
      {undoable.toast}
      <PendingDividends items={pending} onConfirm={setConfirming} onDismiss={handleDismiss} />
      <div className="flex gap-2" role="group" aria-label={t('Dividend period')}>
        {[
          { all: false, label: String(thisYear) },
          { all: true, label: t('All years') },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={allYears === option.all}
            onClick={() => {
              if (allYears === option.all) return
              setData(null)
              setAllYears(option.all)
            }}
            className={
              'flex-1 rounded-xl py-2 text-sm font-semibold transition-colors ' +
              (allYears === option.all
                ? 'bg-brand-600 text-white'
                : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
            }
          >
            {option.label}
          </button>
        ))}
      </div>

      {error && <Message>{error}</Message>}

      {!error && data === null && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>
          </CardBody>
        </Card>
      )}

      {data !== null && (
        <>
          <Card>
            <CardBody className="grid grid-cols-3 gap-3">
              {[
                { label: t('Gross'), value: formatTHB(data.totalGrossTHB), tone: 'text-[var(--color-ink)]' },
                { label: t('Tax withheld'), value: formatTHB(data.totalTaxTHB), tone: 'text-[var(--color-loss)]' },
                { label: t('Net received'), value: formatTHB(data.totalNetTHB), tone: 'text-[var(--color-gain)]' },
              ].map((stat) => (
                <div key={stat.label} className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
                    {stat.label}
                  </p>
                  <p className={`tnum mt-0.5 truncate text-base font-bold ${stat.tone}`}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </CardBody>
          </Card>
          <FxNote fx={data.fx} unconverted={data.unconvertedCount} />

          {data.items.length === 0 ? (
            <Card>
              <CardBody>
                <p className="text-sm text-[var(--color-muted)]">
                  {allYears
                    ? t('No dividends recorded yet.')
                    : t('No dividends recorded in {year}.', { year: thisYear })}
                </p>
              </CardBody>
            </Card>
          ) : (
            <DividendTable items={data.items} onEdit={setEditing} onDelete={handleDelete} />
          )}
        </>
      )}

      {confirming && (
        <Sheet label={t('Confirm dividend')} onClose={() => setConfirming(null)}>
          <ConfirmDividendForm
            key={confirming.id}
            dividend={confirming}
            accounts={accounts}
            onDone={() => {
              setConfirming(null)
              onPendingChanged()
              onChanged()
            }}
            onClose={() => setConfirming(null)}
          />
        </Sheet>
      )}

      {editing && (
        <Sheet label={t('Edit dividend')} onClose={() => setEditing(null)}>
          <DividendForm
            key={editing.id}
            initial={editing}
            accounts={accounts}
            accountsFailed={accountsFailed}
            holdings={holdings}
            onDone={() => {
              setEditing(null)
              onChanged()
            }}
            onDelete={() => {
              setEditing(null)
              handleDelete(editing)
            }}
            onClose={() => setEditing(null)}
          />
        </Sheet>
      )}
    </>
  )
}

type Tab = 'holdings' | 'dividends'
const TABS: { value: Tab; label: string }[] = [
  { value: 'holdings', label: t('Holdings') },
  { value: 'dividends', label: t('Dividends') },
]

/** Placeholder for the total card and the list while the portfolio loads. */
function PortfolioSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <p className="sr-only">{t('Loading…')}</p>
      <div className="space-y-3 rounded-2xl bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-32" />
      </div>
      <Card>
        <CardBody className="space-y-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-40" />
              </div>
              <div className="flex flex-col items-end space-y-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-14" />
              </div>
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  )
}

function isTab(value: string | null): value is Tab {
  return TABS.some((t) => t.value === value)
}

/** Where the last grouping choice is kept, so the page opens the same way next time. */
const GROUP_KEY = 'bw.portfolioGroup'

function isGroupBy(value: string | null): value is HoldingGroupBy {
  return value === 'class' || value === 'account'
}

function storedGroupBy(): HoldingGroupBy {
  try {
    const value = localStorage.getItem(GROUP_KEY)
    return isGroupBy(value) ? value : 'class'
  } catch {
    return 'class'
  }
}

export function Portfolio() {
  // `?account=<id>` (or `none`) narrows the page to one account; `?tab=` keeps
  // the open tab across reloads and shared links.
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = isTab(tabParam) ? tabParam : 'holdings'
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  // Lives here so the choice survives switching to Dividends and back.
  const [sortBy, setSortBy] = useState<HoldingSort>('value')
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null)
  // Whether a reload is under way (the figures stay on screen meanwhile).
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The add form (editing a holding happens on its own page).
  const [form, setForm] = useState<'closed' | 'new'>('closed')
  const [reloadKey, setReloadKey] = useState(0)
  const accountFilter = params.get('account') ?? ''
  // `?group=` wins over the remembered choice; narrowed to one account there
  // is nothing to group, so the list goes by asset class.
  const groupParam = params.get('group')
  // The remembered choice, read once per visit.
  const [savedGroupBy, setSavedGroupBy] = useState<HoldingGroupBy>(storedGroupBy)
  const groupBy: HoldingGroupBy = accountFilter
    ? 'class'
    : isGroupBy(groupParam)
      ? groupParam
      : savedGroupBy
  // `?sold=1` keeps the sold-out section open, so coming back from one of
  // its holdings finds it as it was.
  const showSold = params.get('sold') === '1'
  const search = params.toString() ? `?${params.toString()}` : ''
  // Holdings deleted but still inside their undo window.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  // Investment accounts; null until loaded (or when loading failed).
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [accountsFailed, setAccountsFailed] = useState(false)
  // Whether some holdings have no account yet.
  const [hasUnassigned, setHasUnassigned] = useState(false)
  // Detected dividends waiting to be confirmed (badge on the Dividends tab).
  const [pending, setPending] = useState<Dividend[]>([])
  const [pendingKey, setPendingKey] = useState(0)
  // Whether the server was asked to look for new dividends (once per visit).
  const [synced, setSynced] = useState(false)

  // Ask the server to look for new dividends, then show what's waiting. A
  // server without the feature (or offline) just shows nothing.
  useEffect(() => {
    let active = true
    syncDividends()
      .catch(() => {})
      .finally(() => active && setSynced(true))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!synced) return
    let active = true
    listPendingDividends(accountFilter || undefined)
      // Strictly `pending`: a server without detection ignores ?status= and
      // answers with confirmed dividends, which carry no status.
      .then((list) => active && setPending(list.items.filter((d) => d.status === 'pending')))
      .catch(() => active && setPending([]))
    return () => {
      active = false
    }
  }, [synced, pendingKey, reloadKey, accountFilter])

  // Pending dividends skipped but still inside their undo window.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const shownPending = useMemo(() => pending.filter((d) => !skipped.has(d.id)), [pending, skipped])
  const pendingSymbols = useMemo(
    () => new Set(shownPending.map((d) => dividendKey(d.accountId, d.symbol))),
    [shownPending],
  )

  function skipPending(id: string, skip: boolean) {
    setSkipped((prev) => {
      const next = new Set(prev)
      if (skip) next.add(id)
      else next.delete(id)
      return next
    })
  }

  useEffect(() => {
    let active = true
    listAccounts()
      .then((rows) => {
        if (!active) return
        setAccounts(rows.filter((a) => a.type === 'investment'))
        setAccountsFailed(false)
      })
      .catch(() => active && setAccountsFailed(true))
    return () => {
      active = false
    }
  }, [reloadKey])

  useEffect(() => {
    let active = true
    getPortfolio(accountFilter || undefined)
      .then((data) => {
        if (!active) return
        setPortfolio(data)
        if (!accountFilter || accountFilter === NO_ACCOUNT) {
          setHasUnassigned(data.holdings.some((h) => !h.accountId))
        }
        setError(null)
      })
      .catch(
        (err) =>
          active &&
          setError(err instanceof ApiError ? err.message : t('Could not load your portfolio.')),
      )
      .finally(() => active && setRefreshing(false))
    return () => {
      active = false
    }
  }, [reloadKey, accountFilter])

  // Filtered to one account, the main load can't tell whether others have no
  // account, so ask for the unassigned ones on their own.
  useEffect(() => {
    if (!accountFilter || accountFilter === NO_ACCOUNT) return
    let active = true
    getPortfolio(NO_ACCOUNT)
      .then((data) => active && setHasUnassigned(data.holdings.length > 0))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [reloadKey, accountFilter])

  const accountNames = useMemo(
    () => new Map((accounts ?? []).map((a) => [a.id, accountLabel(a)])),
    [accounts],
  )
  const filteredAccount = accountFilter && accountFilter !== NO_ACCOUNT ? accountFilter : undefined
  // A filter for an account that no longer exists (e.g. an old bookmark).
  const unknownFilter =
    filteredAccount !== undefined && accounts !== null && !accounts.some((a) => a.id === filteredAccount)

  function changeFilter(next: string) {
    setForm('closed')
    setPortfolio(null)
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next) p.set('account', next)
        else p.delete('account')
        return p
      },
      { replace: true },
    )
  }

  // Totals are computed by the server, so refetch after any change.
  function handleChanged() {
    setForm('closed')
    setReloadKey((k) => k + 1)
  }

  const undoable = useUndoableDelete()

  // A holding deleted on its own page: hidden here with the undo toast. Hiding
  // by id works before the list has loaded (or if loading fails), so the
  // delete is never dropped.
  useDeletedHolding((holding) => {
    undoable.remove({
      message: t('Deleted {name}', { name: holding.symbol }),
      hide: () => setHidden((s) => new Set(s).add(holding.id)),
      restore: () =>
        setHidden((s) => {
          const next = new Set(s)
          next.delete(holding.id)
          return next
        }),
      commit: () => deleteHolding(holding.id),
      onCommitted: () => setReloadKey((k) => k + 1),
    })
  })
  // When the newest market price was quoted (not when the page loaded: a slow
  // feed answers with older prices). Shown as a time today, else a date.
  const pricesAsOf = useMemo(() => {
    const times = (portfolio?.holdings ?? [])
      .filter((h) => h.autoPrice)
      .map((h) => new Date(h.priceUpdatedAt).getTime())
    if (times.length === 0) return null
    const latest = new Date(Math.max(...times))
    return latest.toDateString() === new Date().toDateString()
      ? latest.toLocaleTimeString(getLanguage() === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit' })
      : formatDate(latest.toISOString())
  }, [portfolio])
  // The portfolio without the holdings inside their undo window.
  const shown = useMemo(
    () =>
      portfolio && hidden.size > 0
        ? { ...portfolio, holdings: portfolio.holdings.filter((h) => !hidden.has(h.id)) }
        : portfolio,
    [portfolio, hidden],
  )

  function switchTab(next: Tab) {
    setForm('closed')
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next === 'holdings') p.delete('tab')
        else p.set('tab', next)
        return p
      },
      { replace: true },
    )
  }

  // Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern).
  function onTabKey(e: KeyboardEvent<HTMLButtonElement>) {
    const i = TABS.findIndex((x) => x.value === tab)
    const next =
      e.key === 'ArrowRight'
        ? TABS[(i + 1) % TABS.length]
        : e.key === 'ArrowLeft'
          ? TABS[(i - 1 + TABS.length) % TABS.length]
          : e.key === 'Home'
            ? TABS[0]
            : e.key === 'End'
              ? TABS[TABS.length - 1]
              : null
    if (!next) return
    e.preventDefault()
    switchTab(next.value)
    tabRefs.current[next.value]?.focus()
  }

  function changeGroupBy(next: HoldingGroupBy) {
    setSavedGroupBy(next)
    try {
      localStorage.setItem(GROUP_KEY, next)
    } catch {
      // Private mode: the URL still keeps it.
    }
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        p.set('group', next)
        return p
      },
      { replace: true },
    )
  }

  function changeShowSold(show: boolean) {
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (show) p.set('sold', '1')
        else p.delete('sold')
        return p
      },
      { replace: true },
    )
  }

  function refresh() {
    // Asked for fresh prices: nothing may come from the read cache.
    clearApiCache()
    setRefreshing(true)
    setReloadKey((k) => k + 1)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Portfolio')}
        action={
          <Button
            size="sm"
            aria-label={tab === 'holdings' ? t('New holding') : t('New dividend')}
            onClick={() => setForm(form === 'new' ? 'closed' : 'new')}
          >
            <Plus size={16} aria-hidden />
            {tab === 'holdings' ? t('Holding') : t('Dividend')}
          </Button>
        }
      />

      {accountsFailed && accounts === null && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-[var(--color-loss)]"
        >
          {t('Could not load accounts.')}
          <Button size="sm" variant="secondary" onClick={() => setReloadKey((k) => k + 1)}>
            {t('Try again')}
          </Button>
        </div>
      )}

      {((accounts?.length ?? 0) > 0 || hasUnassigned || accountFilter) && (
        <div>
          <label htmlFor="portfolio-account" className="sr-only">
            {t('Filter by account')}
          </label>
          <select
            id="portfolio-account"
            value={accountFilter}
            onChange={(e) => changeFilter(e.target.value)}
            className={selectClass}
          >
            <option value="">{t('All accounts')}</option>
            {/* Keeps the select honest while accounts load or for a deleted account. */}
            {filteredAccount !== undefined && (accounts === null || unknownFilter) && (
              <option value={filteredAccount}>
                {unknownFilter ? t('Deleted account') : t('Loading…')}
              </option>
            )}
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {accountLabel(a)}
              </option>
            ))}
            {(hasUnassigned || accountFilter === NO_ACCOUNT) && (
              <option value={NO_ACCOUNT}>{t('No account')}</option>
            )}
          </select>
        </div>
      )}

      {error && <Message>{error}</Message>}

      {!error && portfolio === null && <PortfolioSkeleton />}

      {portfolio !== null && (
        <section
          aria-label={t('Total value')}
          className="rounded-2xl bg-brand-600 p-5 text-white shadow-[var(--shadow-card)]"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-brand-100">
              {t('Total value')}
            </p>
            <div className="-m-2 flex items-center gap-0.5 text-[11px] text-brand-100">
              {/* Announced to screen readers when it changes. */}
              <span className="tnum" aria-live="polite">
                {refreshing
                  ? t('Updating…')
                  : pricesAsOf && t('Prices as of {when}', { when: pricesAsOf })}
              </span>
              <button
                type="button"
                onClick={refresh}
                disabled={refreshing}
                aria-label={t('Refresh prices')}
                className="rounded-full p-2 transition-colors hover:text-white disabled:opacity-70"
              >
                <RefreshCw
                  size={14}
                  aria-hidden
                  className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''}
                />
              </button>
            </div>
          </div>
          <p className="tnum mt-1 text-[34px] font-bold leading-tight">
            {formatTHB(portfolio.totalValueTHB)}
          </p>
          {/* With dividends or sales on record the headline is the total
              return; how it adds up sits one tap away. Older servers send
              neither, and the gain vs cost stands alone. */}
          {(() => {
            const dividends = portfolio.totalDividendsTHB ?? 0
            const realized = portfolio.totalRealizedTHB ?? 0
            const total = portfolio.totalReturnTHB
            const withExtras = total !== undefined && (dividends !== 0 || realized !== 0)
            const headline = withExtras ? total : portfolio.totalGainTHB
            return (
              <>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="tnum rounded-full bg-white/20 px-2 py-0.5 text-xs font-medium">
                    {headline >= 0 ? '▲' : '▼'} {formatSignedTHB(headline)}
                    {!withExtras && portfolio.totalGainPct !== null && ` (${formatPercent(portfolio.totalGainPct)})`}
                  </span>
                  <span className="text-xs text-brand-100">{withExtras ? t('Total return') : t('vs cost')}</span>
                </div>
                {withExtras && (
                  <details className="group mt-3 text-xs text-brand-100">
                    <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-medium hover:text-white [&::-webkit-details-marker]:hidden">
                      {t('How it adds up')}
                      <ChevronDown size={14} aria-hidden className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <dl className="tnum mt-2 space-y-1 rounded-xl bg-white/10 px-3 py-2">
                      {(
                        [
                          [t('Price vs cost'), portfolio.totalGainTHB],
                          [t('Dividends'), dividends],
                          ...(realized !== 0 ? [[t('From sales'), realized] as const] : []),
                        ] as const
                      ).map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-3">
                          <dt>{label}</dt>
                          <dd className="font-medium text-white">{formatSignedTHB(value)}</dd>
                        </div>
                      ))}
                      <div className="flex justify-between gap-3 border-t border-white/20 pt-1">
                        <dt>{t('Total return')}</dt>
                        <dd className="font-semibold text-white">{formatSignedTHB(total)}</dd>
                      </div>
                    </dl>
                  </details>
                )}
              </>
            )
          })()}
        </section>
      )}

      <div className="flex gap-2" role="tablist" aria-label={t('Portfolio sections')}>
        {TABS.map(({ value, label }) => (
          <button
            key={value}
            ref={(el) => {
              tabRefs.current[value] = el
            }}
            id={`portfolio-tab-${value}`}
            type="button"
            role="tab"
            aria-selected={tab === value}
            // Only the open tab's panel is rendered, so only it points at one.
            aria-controls={tab === value ? `portfolio-panel-${value}` : undefined}
            tabIndex={tab === value ? 0 : -1}
            onKeyDown={onTabKey}
            onClick={() => switchTab(value)}
            className={
              'flex-1 rounded-xl py-2 text-sm font-semibold transition-colors ' +
              (tab === value
                ? 'bg-[var(--color-ink)] text-[var(--color-surface)]'
                : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
            }
          >
            {label}
            {value === 'dividends' && shownPending.length > 0 && (
              <span
                className="tnum ml-1.5 rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                aria-label={t('{n} to confirm', { n: shownPending.length })}
              >
                {shownPending.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {form === 'new' && tab === 'holdings' && (
        <Sheet label={t('New holding')} onClose={() => setForm('closed')}>
          <HoldingForm
            accounts={accounts}
            accountsFailed={accountsFailed}
            defaultAccountId={filteredAccount}
            autoPriceClasses={portfolio?.autoPriceClasses}
            onDone={handleChanged}
            onClose={() => setForm('closed')}
          />
        </Sheet>
      )}
      {form === 'new' && tab === 'dividends' && (
        <Sheet label={t('New dividend')} onClose={() => setForm('closed')}>
          <DividendForm
            accounts={accounts}
            accountsFailed={accountsFailed}
            holdings={shown?.holdings ?? []}
            defaultAccountId={filteredAccount}
            onDone={handleChanged}
            onClose={() => setForm('closed')}
          />
        </Sheet>
      )}
      {undoable.toast}

      <div
        id={`portfolio-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`portfolio-tab-${tab}`}
        className="space-y-4"
      >
        {tab === 'holdings' && shown !== null && (
          <>
            {/* A missing rate changes the totals, so it warns up top; the
                rate used is a footnote. */}
            {shown.fx.usdThb === null && <FxNote fx={shown.fx} unconverted={shown.unconvertedCount} />}
            {shownPending.length > 0 && (
              <button
                type="button"
                onClick={() => switchTab('dividends')}
                className="flex w-full items-center gap-3 rounded-2xl bg-brand-500/10 px-4 py-3 text-left text-sm transition-colors hover:bg-brand-500/15"
              >
                <span className="size-2 shrink-0 rounded-full bg-brand-500" aria-hidden />
                <span className="min-w-0 flex-1 font-medium text-[var(--color-ink)]">
                  {shownPending.length === 1
                    ? t('1 dividend to confirm')
                    : t('{n} dividends to confirm', { n: shownPending.length })}
                </span>
                <span className="shrink-0 font-semibold text-brand-700">{t('Review')} →</span>
              </button>
            )}
            <HoldingsTab
              portfolio={shown}
              accountNames={accountFilter ? undefined : accountNames}
              accounts={accounts}
              accountsFailed={accountsFailed}
              sortBy={sortBy}
              onSortChange={setSortBy}
              groupBy={groupBy}
              onGroupByChange={accountFilter ? undefined : changeGroupBy}
              search={search}
              pendingSymbols={pendingSymbols}
              showSold={showSold}
              onShowSoldChange={changeShowSold}
            />
            {shown.fx.usdThb !== null && <FxNote fx={shown.fx} unconverted={shown.unconvertedCount} />}
          </>
        )}
        {tab === 'dividends' && (
          <DividendsTab
            accountId={accountFilter || undefined}
            reloadKey={reloadKey}
            onChanged={handleChanged}
            accounts={accounts}
            accountsFailed={accountsFailed}
            holdings={shown?.holdings ?? []}
            pending={shownPending}
            onPendingChanged={() => setPendingKey((k) => k + 1)}
            onSkip={skipPending}
          />
        )}
      </div>
    </div>
  )
}
