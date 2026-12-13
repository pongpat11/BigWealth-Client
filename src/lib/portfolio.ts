import { t } from '@/lib/i18n'
// Portfolio API client: investment holdings and dividends. Prices are entered
// by hand, or kept current by the server for SET, US, crypto and gold holdings
// with autoPrice on, and Thai funds (the SEC's daily NAVs) when the server has
// an SEC API key: it lists what it can price in `autoPriceClasses`. The server converts USD to THB with a daily reference rate.
import { apiFetch } from './api'
import { getAccessToken } from './auth'
import type { Currency } from '@/types'

export const ASSET_CLASSES = ['set', 'us', 'fund', 'crypto', 'gold', 'cash'] as const
export type AssetClass = (typeof ASSET_CLASSES)[number]

/** Classes any server can price automatically; it may list more (Thai funds) in `autoPriceClasses`. */
export const AUTO_PRICE_CLASSES: readonly AssetClass[] = ['set', 'us', 'crypto', 'gold']

/** Labels and chart colours (DESIGN_SPEC §3 categorical palette). */
export const ASSET_CLASS_META: Record<AssetClass, { label: string; color: string }> = {
  set: { label: t('Thai Stocks'), color: '#059669' },
  us: { label: t('US Stocks'), color: '#6366f1' },
  fund: { label: t('Funds'), color: '#0ea5e9' },
  crypto: { label: t('Crypto'), color: '#f59e0b' },
  gold: { label: t('Gold'), color: '#fbbf24' },
  cash: { label: t('Cash'), color: '#94a3b8' },
}

/** What one unit of gold is: a Thai baht-weight of 96.5% bar gold, or a troy ounce. */
export const GOLD_UNITS = ['baht', 'oz'] as const
export type GoldUnit = (typeof GOLD_UNITS)[number]

export const GOLD_UNIT_META: Record<GoldUnit, { label: string; short: string }> = {
  baht: { label: t('Baht-weight (96.5%)'), short: t('baht') },
  oz: { label: t('Troy ounce'), short: 'oz' },
}

/** Troy ounces of pure gold in one baht-weight of 96.5% bar gold (15.244 g). */
export const GOLD_OZ_PER_BAHT = (15.244 / 31.1034768) * 0.965

/** The unit the server assumes when none is given: ounces in dollars, baht-weight in baht. */
export function defaultGoldUnit(currency: Currency): GoldUnit {
  return currency === 'USD' ? 'oz' : 'baht'
}

/** The unit a gold holding counts (older rows without one follow the currency); null for other classes. */
export function goldUnitOf(h: Pick<Holding, 'assetClass' | 'goldUnit' | 'currency'>): GoldUnit | null {
  return h.assetClass === 'gold' ? (h.goldUnit ?? defaultGoldUnit(h.currency)) : null
}

/** "5,000" for most holdings; "2 baht" / "1.5 oz" for gold. */
export function holdingQuantityText(h: Pick<Holding, 'assetClass' | 'goldUnit' | 'currency' | 'quantity'>): string {
  const text = h.quantity.toLocaleString('en-US', { maximumFractionDigits: 8 })
  const unit = goldUnitOf(h)
  return unit ? `${text} ${GOLD_UNIT_META[unit].short}` : text
}

export interface Fx {
  /** THB per 1 USD, or null when no rate is available. */
  usdThb: number | null
  date: string | null
}

export interface Holding {
  id: string
  /** Investment account holding it; null when not assigned yet. */
  accountId?: string | null
  symbol: string
  name: string | null
  assetClass: AssetClass
  /** Gold only: what `quantity` counts. */
  goldUnit?: GoldUnit | null
  currency: Currency
  quantity: number
  /** Per unit, in the holding's currency. */
  avgCost: number
  price: number
  priceUpdatedAt: string
  /** true when the server keeps the price current from the market. */
  autoPrice?: boolean
  marketValue: number
  costBasis: number
  /** null when the holding is USD and there is no exchange rate. */
  marketValueTHB: number | null
  costBasisTHB: number | null
  gainPct: number | null
}

export interface HoldingInput {
  symbol: string
  name: string | null
  assetClass: AssetClass
  /** Sent for gold only. */
  goldUnit?: GoldUnit
  currency: Currency
  quantity: number
  avgCost: number
  /** Optional when autoPrice is on: the server looks it up. */
  price?: number
  autoPrice: boolean
  /** Investment account that holds it (the form requires one). */
  accountId?: string
  /** New holdings only: record it as a purchase at `avgCost`, paid from the account's cash. */
  trade?: { date: string; fee?: number }
}

export type HoldingEventKind = 'buy' | 'sell' | 'adjust' | 'split'

/** A buy, sale, quantity correction or split recorded on a holding. */
export interface HoldingEvent {
  id: string
  holdingId: string | null
  kind: HoldingEventKind
  symbol: string
  currency: Currency
  date: string // 'YYYY-MM-DD'
  /** Units bought or sold; for an adjustment or split, the change (signed). */
  quantity: number
  /** Splits only: every splitFrom units became splitTo. Absent from older servers. */
  splitFrom?: number | null
  splitTo?: number | null
  /** Buy / sell: per unit. A split: the price it scaled the holding to (0: none). */
  price: number
  fee: number
  quantityBefore: number
  quantityAfter: number
  avgCostBefore: number
  avgCostAfter: number
  /** Sales only, in the holding's currency. */
  realizedGain: number | null
  realizedGainTHB: number | null
  cashAccountId: string | null
  /** Signed, in cashCurrency: negative for a buy, positive for a sale. */
  cashAmount: number
  cashCurrency: Currency
  note: string | null
  createdAt: string
}

export interface HoldingEventInput {
  kind: HoldingEventKind
  date: string
  /** buy / sell: units traded. adjust: the new total held. Not for a split. */
  quantity?: number
  price?: number
  fee?: number
  /** adjust: the new average cost. */
  avgCost?: number
  /** split: every splitFrom units become splitTo (a reverse split: from > to). */
  splitFrom?: number
  splitTo?: number
  /** Where the cash moves: an account, null for none; omitted = the holding's account. */
  cashAccountId?: string | null
  /** The cash moved in that account's currency, when it differs from the holding's. */
  cashAmount?: number
  note?: string
}

export interface Portfolio {
  fx: Fx
  totalValueTHB: number
  totalCostTHB: number
  totalGainTHB: number
  totalGainPct: number | null
  /** Holdings left out of the totals for lack of an exchange rate. */
  unconvertedCount: number
  /** Net dividends received to date (same account filter), in THB. Absent from older servers. */
  totalDividendsTHB?: number
  /** Gains realised by sales recorded in the app, in THB. Absent from older servers. */
  totalRealizedTHB?: number
  /** totalGainTHB + totalDividendsTHB + totalRealizedTHB. */
  totalReturnTHB?: number
  holdings: Holding[]
  allocation: { assetClass: AssetClass; valueTHB: number; pct: number }[]
  /** Classes this server prices automatically. Absent from older servers. */
  autoPriceClasses?: AssetClass[]
}

export interface Dividend {
  id: string
  accountId?: string | null
  symbol: string
  payDate: string // 'YYYY-MM-DD'
  currency: Currency
  gross: number
  withholdingTax: number
  net: number
  netTHB: number | null
  /** Detected dividends start pending; only confirmed ones count in totals. Absent from older servers. */
  status?: DividendStatus
  source?: 'manual' | 'auto'
  /** Detected ones: ex-dividend date, amount per share and units held then. */
  exDate?: string | null
  perShare?: number | null
  quantity?: number | null
  /** The income transaction made when it was confirmed. */
  transactionId?: string | null
}

export type DividendStatus = 'pending' | 'confirmed' | 'dismissed'

/** The figures as paid when confirming a detected dividend. */
export interface ConfirmDividendInput {
  payDate?: string
  gross?: number
  withholdingTax?: number
  /** Record the net as income in its account (default true). */
  createTransaction?: boolean
  /** The net in the account's currency, when it differs from the dividend's. */
  amount?: number
}

export interface DividendInput {
  symbol: string
  payDate: string
  currency: Currency
  gross: number
  withholdingTax: number
  accountId?: string
}

/** One holding with the dividends it paid and its total return. */
export interface HoldingDetail extends Holding {
  fx: Fx
  /** As on Portfolio. */
  autoPriceClasses?: AssetClass[]
  /** Unrealised gain in THB; null when it can't be converted. */
  gainTHB: number | null
  /** Dividends on this symbol into the holding's account, newest first. */
  dividends: Dividend[]
  dividendsNetTHB: number
  /** Dividends left out of dividendsNetTHB for lack of an exchange rate. */
  dividendsUnconverted: number
  /** Buys, sales and adjustments, newest first. Absent from older servers. */
  events?: HoldingEvent[]
  /** Gains realised by its sales, in its currency and in THB. */
  realizedGain?: number
  realizedGainTHB?: number | null
  /** gainTHB + dividends + realised gains, and as a % of the THB cost. */
  totalReturnTHB: number | null
  totalReturnPct: number | null
}

export interface DividendList {
  fx: Fx
  totalGrossTHB: number
  totalTaxTHB: number
  totalNetTHB: number
  unconvertedCount: number
  items: Dividend[]
}

function auth() {
  return { token: getAccessToken() ?? undefined }
}

/** Account filter: an account id, or `none` for holdings without one. */
export const NO_ACCOUNT = 'none'

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Holdings and totals; pass `accountId` (or NO_ACCOUNT) to narrow to one account. */
export async function getPortfolio(accountId?: string): Promise<Portfolio> {
  return apiFetch<Portfolio>(`/portfolio${query({ accountId })}`, auth())
}

/** A symbol found by the add-holding lookup. */
export interface SymbolMatch {
  symbol: string
  name: string | null
  assetClass: Exclude<AssetClass, 'gold' | 'cash'>
  currency: Currency
  exchange: string | null
}

export async function searchSymbols(q: string, signal?: AbortSignal): Promise<SymbolMatch[]> {
  const res = await apiFetch<{ results: SymbolMatch[] }>(`/portfolio/symbols${query({ q })}`, { ...auth(), signal })
  return res.results
}

export async function getHolding(id: string): Promise<HoldingDetail> {
  return apiFetch<HoldingDetail>(`/holdings/${id}`, auth())
}

export async function createHolding(input: HoldingInput): Promise<Holding> {
  return apiFetch<Holding>('/holdings', { method: 'POST', body: input, ...auth() })
}

export async function updateHolding(id: string, input: Partial<HoldingInput>): Promise<Holding> {
  return apiFetch<Holding>(`/holdings/${id}`, { method: 'PATCH', body: input, ...auth() })
}

export async function deleteHolding(id: string): Promise<void> {
  await apiFetch<void>(`/holdings/${id}`, { method: 'DELETE', ...auth() })
}

/** Buy, sell, adjust or split a holding; returns the updated holding and the new entry. */
export async function createHoldingEvent(
  holdingId: string,
  input: HoldingEventInput,
): Promise<{ holding: Holding; event: HoldingEvent }> {
  return apiFetch(`/holdings/${holdingId}/events`, { method: 'POST', body: input, ...auth() })
}

/** Undo a holding's latest buy, sale, adjustment or split (the cash moves back). */
export async function deleteHoldingEvent(id: string): Promise<void> {
  await apiFetch<void>(`/holding-events/${id}`, { method: 'DELETE', ...auth() })
}

/** The entry applied last: the only one that can be undone. */
export function latestEvent(events: HoldingEvent[]): HoldingEvent | undefined {
  return events.reduce<HoldingEvent | undefined>(
    (latest, e) => (!latest || e.createdAt > latest.createdAt ? e : latest),
    undefined,
  )
}

/**
 * What a split of every `from` units into `to` would do, as the server works
 * it out: units × to / from, average cost × from / to. null for a ratio that
 * isn't two different numbers above 0.
 */
export function previewSplit(
  held: { quantity: number; avgCost: number },
  from: number,
  to: number,
): { quantityAfter: number; avgCostAfter: number } | null {
  if (!(from > 0) || !(to > 0) || from === to || !Number.isFinite(from) || !Number.isFinite(to)) {
    return null
  }
  return {
    quantityAfter: Math.round(((held.quantity * to) / from) * 1e8) / 1e8,
    avgCostAfter: Math.round(((held.avgCost * from) / to) * 1e6) / 1e6,
  }
}

/**
 * The price a split dated `date` scales the holding to, as the server does:
 * only a price from before that day (one from the split day or later is
 * taken to be in the new units already). null when it isn't scaled.
 */
export function splitScaledPrice(
  holding: { price: number; priceUpdatedAt: string },
  date: string,
  from: number,
  to: number,
): number | null {
  if (!(holding.price > 0) || !(from > 0) || !(to > 0)) return null
  if (holding.priceUpdatedAt.slice(0, 10) >= date) return null
  return Math.round(((holding.price * from) / to) * 1e6) / 1e6
}

/** A reverse split: fewer units after than before (by its ratio when known). */
export function isReverseSplit(
  e: Pick<HoldingEvent, 'kind' | 'quantity' | 'splitFrom' | 'splitTo'>,
): boolean {
  if (e.kind !== 'split') return false
  return e.splitFrom != null && e.splitTo != null ? e.splitFrom > e.splitTo : e.quantity < 0
}

/**
 * Whether any of a holding is still held. A fully sold holding stays, at 0,
 * for its history; so does dust a sale leaves (quantities keep 8 decimals),
 * which counts as sold once it is worth less than 0.005 in its own currency
 * (0.00 on screen). An unpriced holding with units still counts as held.
 */
export function isHeld(h: Pick<Holding, 'quantity' | 'price'>): boolean {
  if (!(h.quantity > 0)) return false
  return !(h.price > 0) || h.quantity * h.price >= 0.005
}

/** Whether a holding can be split: shares or units held, not gold. */
export function canSplit(h: { assetClass: string; quantity: number }): boolean {
  return h.assetClass !== 'gold' && h.quantity > 0
}

/** "1 : 10", with the numbers as entered (no grouping for small ones). */
export function splitRatioText(from: number, to: number): string {
  const n = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 8 })
  return `${n(from)} : ${n(to)}`
}

/**
 * What a buy or sale would do, as the server works it out: the new quantity
 * and average cost, the cash it moves in the holding's currency (− out,
 * + in) and, for a sale, the gain realised. null while the input is incomplete.
 */
export function previewTrade(
  held: { quantity: number; avgCost: number },
  kind: 'buy' | 'sell',
  quantity: number,
  price: number,
  fee: number,
): { quantityAfter: number; avgCostAfter: number; cash: number; realizedGain: number | null } | null {
  if (!(quantity > 0) || !(price >= 0) || !(fee >= 0)) return null
  const gross = quantity * price
  const round2 = (n: number) => Math.round(n * 100) / 100
  if (kind === 'buy') {
    const quantityAfter = held.quantity + quantity
    return {
      quantityAfter,
      avgCostAfter: (held.quantity * held.avgCost + gross + fee) / quantityAfter,
      cash: round2(-(gross + fee)),
      realizedGain: null,
    }
  }
  return {
    quantityAfter: Math.max(0, held.quantity - quantity),
    avgCostAfter: held.avgCost,
    cash: round2(gross - fee),
    realizedGain: round2((price - held.avgCost) * quantity - fee),
  }
}

/** Dividends, newest first. Omit `year` for all of them, `accountId` for every account. */
export async function listDividends(year?: number, accountId?: string): Promise<DividendList> {
  return apiFetch<DividendList>(`/dividends${query({ year: year || undefined, accountId })}`, auth())
}

export async function createDividend(input: DividendInput): Promise<Dividend> {
  return apiFetch<Dividend>('/dividends', { method: 'POST', body: input, ...auth() })
}

export async function updateDividend(id: string, input: Partial<DividendInput>): Promise<Dividend> {
  return apiFetch<Dividend>(`/dividends/${id}`, { method: 'PATCH', body: input, ...auth() })
}

export async function deleteDividend(id: string): Promise<void> {
  await apiFetch<void>(`/dividends/${id}`, { method: 'DELETE', ...auth() })
}

/** Detected dividends waiting to be confirmed or skipped, newest first. */
export async function listPendingDividends(accountId?: string): Promise<DividendList> {
  return apiFetch<DividendList>(`/dividends${query({ status: 'pending', accountId })}`, auth())
}

/** Ask the server to look for new dividends on SET and US holdings. */
export async function syncDividends(): Promise<{ created: number }> {
  return apiFetch<{ created: number }>('/dividends/sync', { method: 'POST', body: {}, ...auth() })
}

/** Confirm a detected dividend; by default its net is recorded as income in its account. */
export async function confirmDividend(id: string, input: ConfirmDividendInput = {}): Promise<Dividend> {
  return apiFetch<Dividend>(`/dividends/${id}/confirm`, { method: 'POST', body: input, ...auth() })
}

/** Skip a detected dividend: it won't be detected again. */
export async function dismissDividend(id: string): Promise<Dividend> {
  return apiFetch<Dividend>(`/dividends/${id}/dismiss`, { method: 'POST', body: {}, ...auth() })
}

/**
 * Unrealised gain of a holding: in baht when it can be converted, otherwise
 * in the holding's own currency.
 */
export function holdingGain(h: Pick<Holding, 'marketValue' | 'costBasis' | 'marketValueTHB' | 'costBasisTHB' | 'currency'>): {
  amount: number
  currency: Currency
} {
  if (h.marketValueTHB !== null && h.costBasisTHB !== null) {
    return { amount: Math.round((h.marketValueTHB - h.costBasisTHB) * 100) / 100, currency: 'THB' }
  }
  return { amount: Math.round((h.marketValue - h.costBasis) * 100) / 100, currency: h.currency }
}

/** Baht value of the holdings that can be converted (the rest are left out). */
export function totalValueTHB(rows: Pick<Holding, 'marketValueTHB'>[]): number {
  return rows.reduce((sum, h) => sum + (h.marketValueTHB ?? 0), 0)
}

/** How the Holdings tab groups its rows. */
export type HoldingGroupBy = 'class' | 'account'

export interface AccountGroup {
  /** null: holdings not in any account yet. */
  accountId: string | null
  holdings: Holding[]
  valueTHB: number
  /** Whether any of its holdings has a baht value (false: all USD and no exchange rate). */
  converted: boolean
  /** Gain vs cost of the holdings that convert to baht; null when none do or cost is 0. */
  gainPct: number | null
  /** Baht value per asset class, largest first (for the mix bar). */
  mix: { assetClass: AssetClass; valueTHB: number }[]
}

/**
 * Holdings by account, largest baht value first; the unassigned ones come
 * last whatever their value, so they read as something to sort out.
 */
export function groupByAccount(holdings: Holding[]): AccountGroup[] {
  const byId = new Map<string | null, Holding[]>()
  for (const h of holdings) {
    const id = h.accountId ?? null
    byId.set(id, [...(byId.get(id) ?? []), h])
  }
  const groups = [...byId].map(([accountId, rows]): AccountGroup => {
    const priced = rows.filter((h) => h.marketValueTHB !== null && h.costBasisTHB !== null)
    const cost = priced.reduce((sum, h) => sum + (h.costBasisTHB ?? 0), 0)
    const gain = priced.reduce((sum, h) => sum + (h.marketValueTHB ?? 0) - (h.costBasisTHB ?? 0), 0)
    const mix = new Map<AssetClass, number>()
    for (const h of rows) mix.set(h.assetClass, (mix.get(h.assetClass) ?? 0) + (h.marketValueTHB ?? 0))
    return {
      accountId,
      holdings: rows,
      valueTHB: totalValueTHB(rows),
      converted: rows.some((h) => h.marketValueTHB !== null),
      gainPct: cost > 0 ? (gain / cost) * 100 : null,
      mix: [...mix]
        .filter(([, valueTHB]) => valueTHB > 0)
        .map(([assetClass, valueTHB]) => ({ assetClass, valueTHB }))
        .sort((a, b) => b.valueTHB - a.valueTHB),
    }
  })
  return groups.sort(
    (a, b) => Number(a.accountId === null) - Number(b.accountId === null) || b.valueTHB - a.valueTHB,
  )
}

/**
 * Whole-number percentages that add up to exactly 100 (largest remainder),
 * so an allocation legend never reads 99% or 101%. All zeros stay zero.
 */
export function roundPercents(values: number[]): number[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0)
  if (total <= 0) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(0, v) / total) * 100)
  const floors = exact.map(Math.floor)
  let left = 100 - floors.reduce((a, b) => a + b, 0)
  const order = exact
    .map((v, i) => ({ i, rest: v - floors[i] }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    floors[i] += 1
    left -= 1
  }
  return floors
}

/** Withholding rate usually applied to dividends of this class, in percent. */
export function usualWithholdingPct(assetClass: AssetClass | undefined): number | null {
  if (assetClass === 'set') return 10
  if (assetClass === 'us') return 15
  return null
}

export type HoldingSort = 'value' | 'gain' | 'symbol'

/** Larger value first. Compares in THB when both have it, otherwise in the
 * holdings' own currency when they share one (no exchange rate available). */
function compareValue(a: Holding, b: Holding): number {
  if (a.marketValueTHB !== null && b.marketValueTHB !== null) {
    return b.marketValueTHB - a.marketValueTHB
  }
  if (a.currency === b.currency) return b.marketValue - a.marketValue
  // Mixed currencies without a rate can't be compared: known THB values first.
  return Number(a.marketValueTHB === null) - Number(b.marketValueTHB === null)
}

/**
 * Holdings in display order: largest value first, best return first, or by
 * symbol. Holdings without a return go last when sorting by gain.
 */
export function sortHoldings(rows: Holding[], by: HoldingSort): Holding[] {
  return [...rows].sort((a, b) => {
    if (by === 'symbol') return a.symbol.localeCompare(b.symbol)
    if (by === 'value') return compareValue(a, b) || a.symbol.localeCompare(b.symbol)
    const last = Number.NEGATIVE_INFINITY
    const diff = (b.gainPct ?? last) - (a.gainPct ?? last)
    return (Number.isNaN(diff) ? 0 : diff) || a.symbol.localeCompare(b.symbol)
  })
}
