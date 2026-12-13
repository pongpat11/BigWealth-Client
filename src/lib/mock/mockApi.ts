// Dev-only in-memory API mock. Enabled when VITE_MOCK is set (see lib/api.ts).
// Lets the frontend run standalone — no backend / Postgres required. State lives
// in module memory: create/edit/delete persist until the page is reloaded.
import { ApiError } from '../api'
import type { Account } from '../accounts'
import type { Budget, BudgetOverview } from '../budgets'
import type { Category } from '../categories'
import type { DashboardSummary, MonthCashFlow } from '../dashboard'
import type { Goal } from '../goals'
import type { Label } from '../labels'
import { nextOccurrenceOnOrAfter, todayKey, type RecurringRule } from '../recurring'
import {
  goldUnitOf,
  previewSplit,
  previewTrade,
  splitScaledPrice,
  type AssetClass,
  type Dividend,
  type DividendList,
  type Holding,
  type HoldingDetail,
  type HoldingEvent,
  type HoldingEventInput,
  type Portfolio,
} from '../portfolio'
import type { Report, ReportRange } from '../reports'
import type { Transaction, TransactionAccount, TransactionCategory } from '../transactions'

// The mock server has an SEC key, so it prices Thai funds too.
const MOCK_AUTO_PRICE_CLASSES: AssetClass[] = ['set', 'us', 'fund', 'crypto', 'gold']

const now = () => new Date().toISOString()
const id = () => Math.random().toString(36).slice(2, 10)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

// --- Seed data (API DTO shapes) --------------------------------------------

let categories: Category[] = [
  { id: 'salary', name: 'Salary', kind: 'income', parentId: null, icon: 'Wallet', color: '#059669', isDefault: true },
  { id: 'dividend', name: 'Dividend', kind: 'income', parentId: null, icon: 'TrendingUp', color: '#0ea5e9', isDefault: true },
  { id: 'food', name: 'Food & Dining', kind: 'expense', parentId: null, icon: 'UtensilsCrossed', color: '#f59e0b', isDefault: true },
  { id: 'food-restaurants', name: 'Restaurants', kind: 'expense', parentId: 'food', icon: null, color: null, isDefault: true },
  { id: 'transport', name: 'Transport', kind: 'expense', parentId: null, icon: 'Car', color: '#6366f1', isDefault: true },
  { id: 'bills', name: 'Bills & Utilities', kind: 'expense', parentId: null, icon: 'ReceiptText', color: '#ef4444', isDefault: true },
  { id: 'home', name: 'Home / Rent', kind: 'expense', parentId: null, icon: 'Home', color: '#8b5cf6', isDefault: true },
  { id: 'side-hustle', name: 'Side Hustle', kind: 'income', parentId: null, icon: null, color: null, isDefault: false },
  { id: 'health', name: 'Health', kind: 'expense', parentId: null, icon: 'HeartPulse', color: '#14b8a6', isDefault: true },
  { id: 'health-gym', name: 'Gym', kind: 'expense', parentId: 'health', icon: null, color: null, isDefault: true },
  { id: 'travel', name: 'Travel', kind: 'expense', parentId: null, icon: 'Plane', color: '#0284c7', isDefault: false },
]

let labels: Label[] = [
  { id: 'recurring', name: 'Recurring', color: '#6366f1', isDefault: true },
  { id: 'tax', name: 'Tax-deductible', color: '#059669', isDefault: true },
  { id: 'reimburse', name: 'Reimbursable', color: '#f59e0b', isDefault: false },
]

// Stored form holds the starting balance; cash, holdings and currentBalance are derived on read.
type StoredAccount = Omit<Account, 'currentBalance' | 'cashBalance' | 'holdingsValue'>

let accounts: StoredAccount[] = [
  { id: 'kbank', name: 'KBank Savings', institution: 'Kasikornbank', type: 'bank', currency: 'THB', balance: 285_400, color: '#10b981', createdAt: daysAgo(120) },
  { id: 'scb', name: 'SCB Current', institution: 'Siam Commercial', type: 'bank', currency: 'THB', balance: 64_200, createdAt: daysAgo(118) },
  { id: 'cash', name: 'Cash Wallet', institution: null, type: 'cash', currency: 'THB', balance: 5_800, createdAt: daysAgo(110) },
  // Investment balances are uninvested cash; linked holdings add to the value.
  { id: 'settrade', name: 'SET Brokerage', institution: 'Settrade', type: 'investment', currency: 'THB', balance: 48_500, createdAt: daysAgo(90) },
  { id: 'ibkr', name: 'IBKR (US)', institution: 'Interactive Brokers', type: 'investment', currency: 'USD', balance: 8_900, createdAt: daysAgo(60) },
  { id: 'binance', name: 'Binance', institution: null, type: 'investment', currency: 'USD', balance: 150, createdAt: daysAgo(58) },
  // Debt balance is stored positive (amount owed); the UI renders it negative.
  // Due two days from now, so the Home "Heads up" card shows the reminder.
  { id: 'card', name: 'KBank Credit Card', institution: 'Kasikornbank', type: 'debt', currency: 'THB', balance: 32_500, interestRate: 16, minPayment: 3_250, originalAmount: null, debtKind: 'credit_card', creditLimit: 80_000, statementDay: 25, dueDay: new Date(Date.now() + 2 * 86_400_000).getDate(), createdAt: daysAgo(100) },
  { id: 'car', name: 'Car Loan', institution: 'TTB', type: 'debt', currency: 'THB', balance: 285_000, interestRate: 3.2, minPayment: 8_900, originalAmount: 480_000, createdAt: daysAgo(95) },
  { id: 'student', name: 'Student Loan (กยศ.)', institution: null, type: 'debt', currency: 'THB', balance: 84_000, interestRate: 1, minPayment: 1_500, originalAmount: 120_000, createdAt: daysAgo(94) },
]

const TYPE_ORDER: Account['type'][] = ['cash', 'bank', 'investment', 'debt']

/** Like the server: by type, then sortOrder, then createdAt. */
function sortedAccounts(): StoredAccount[] {
  return [...accounts].sort(
    (a, b) =>
      TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt),
  )
}

/** One past the highest sortOrder among accounts of a type. */
function nextSortOrder(type: Account['type']): number {
  const orders = accounts.filter((a) => a.type === type).map((a) => a.sortOrder ?? 0)
  return orders.length ? Math.max(...orders) + 1 : 0
}

function txCategory(catId: string | null): TransactionCategory | null {
  const c = categories.find((x) => x.id === catId)
  return c ? { id: c.id, name: c.name, kind: c.kind, icon: c.icon, color: c.color } : null
}

function txAccount(accId: string | null): TransactionAccount | null {
  const a = accounts.find((x) => x.id === accId)
  return a ? { id: a.id, name: a.name, type: a.type } : null
}

/** Derive currentBalance = starting balance ± this account's transactions. */
/** Linked holdings' market value in the account's currency (mock rate). */
function holdingsValueOf(a: StoredAccount): number {
  let total = 0
  for (const h of holdings) {
    if (h.accountId !== a.id) continue
    const value = h.quantity * h.price
    total += h.currency === a.currency ? value : h.currency === 'USD' ? value * MOCK_USD_THB : value / MOCK_USD_THB
  }
  return Math.round(total * 100) / 100
}

/** 400 unless `accountId` is one of the investment accounts, like the server. */
function assertInvestmentAccount(accountId: unknown): void {
  if (accountId === undefined) return
  const a = accounts.find((x) => x.id === accountId)
  if (!a || a.type !== 'investment') throw new ApiError(400, 'Invalid account')
}

function withCurrentBalance(a: StoredAccount): Account {
  let income = 0
  let expense = 0
  // Debts: latest payment in (any currency), like the server's lastPaymentAt.
  let lastPaymentAt: string | null = null
  for (const t of transactions) {
    const paysIn =
      (t.type === 'transfer' && t.toAccountId === a.id) || (t.type === 'income' && t.accountId === a.id)
    if (a.type === 'debt' && paysIn && (!lastPaymentAt || t.date > lastPaymentAt)) lastPaymentAt = t.date
    if (t.currency !== a.currency) continue
    // A transfer is an outflow from `accountId` and an inflow to `toAccountId`.
    if (t.type === 'transfer' && t.toAccountId === a.id) income += t.amount
    if (t.accountId !== a.id) continue
    if (t.type === 'income') income += t.amount
    else expense += t.amount
  }
  // Cash moved by buying and selling holdings (signed: − out, + in).
  for (const e of holdingEvents) {
    if (e.cashAccountId === a.id && e.cashCurrency === a.currency) income += e.cashAmount
  }
  const delta = a.type === 'debt' ? expense - income : income - expense
  const cashBalance = a.balance + delta
  const holdingsValue = holdingsValueOf(a)
  return { ...a, cashBalance, holdingsValue, currentBalance: cashBalance + holdingsValue, lastPaymentAt }
}

interface TxSeed {
  id: string
  type: Transaction['type']
  amount: number
  categoryId: string | null
  accountId: string
  toAccountId?: string
  note: string
  date: string
  labelIds?: string[]
  recurringRuleId?: string
}
const txSeeds: TxSeed[] = [
  { id: 't1', type: 'expense', amount: 185, categoryId: 'food', accountId: 'cash', note: 'Lunch — som tam', date: daysAgo(0) },
  { id: 't2', type: 'expense', amount: 1_290, categoryId: 'food-restaurants', accountId: 'card', note: 'Dinner — Japanese', date: daysAgo(1) },
  { id: 't3', type: 'expense', amount: 60, categoryId: 'transport', accountId: 'cash', note: 'BTS', date: daysAgo(1) },
  { id: 't4', type: 'income', amount: 2_400, categoryId: 'dividend', accountId: 'settrade', note: 'PTT dividend', date: daysAgo(2), labelIds: ['tax'] },
  { id: 't5', type: 'expense', amount: 3_200, categoryId: 'bills', accountId: 'kbank', note: 'Electricity', date: daysAgo(3), labelIds: ['recurring'] },
  { id: 't6', type: 'income', amount: 65_000, categoryId: 'salary', accountId: 'kbank', note: 'Monthly salary', date: daysAgo(5), labelIds: ['recurring'] },
  { id: 't7', type: 'expense', amount: 15_000, categoryId: 'home', accountId: 'kbank', note: 'Condo rent', date: daysAgo(6), labelIds: ['recurring'] },
  { id: 't8', type: 'transfer', amount: 2_000, categoryId: null, accountId: 'kbank', toAccountId: 'cash', note: 'ATM withdrawal', date: daysAgo(4) },
]

/**
 * About two years of everyday history (from Jan 1 last year to a week ago), so
 * month and year comparisons have something to show. Deterministic; fixed
 * bills carry a rule id so they stay out of quick-add's frequent entries, and
 * variable amounts carry satang so they rarely repeat exactly.
 */
function historySeeds(): TxSeed[] {
  let seed = 42
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const between = (lo: number, hi: number) => Math.round((lo + rand() * (hi - lo)) * 100) / 100
  const today = new Date()
  const thisYear = today.getFullYear()
  const cutoff = Date.now() - 8 * 86_400_000
  const out: TxSeed[] = []
  const add = (y: number, m: number, d: number, s: Omit<TxSeed, 'id' | 'date'>) => {
    const date = new Date(y, m, d, 12)
    if (date.getTime() > cutoff) return
    out.push({ ...s, id: `h${out.length}`, date: date.toISOString() })
  }
  for (let y = thisYear - 1; y <= thisYear; y++) {
    const current = y === thisYear
    for (let m = 0; m < 12; m++) {
      add(y, m, 25, { type: 'income', amount: current ? 65_000 : 58_000, categoryId: 'salary', accountId: 'kbank', note: 'Monthly salary', recurringRuleId: 'history' })
      add(y, m, 1, { type: 'expense', amount: current ? 15_000 : 14_000, categoryId: 'home', accountId: 'kbank', note: 'Condo rent', recurringRuleId: 'history' })
      add(y, m, 10, { type: 'expense', amount: between(2_400, m >= 2 && m <= 5 ? 4_600 : 3_200), categoryId: 'bills', accountId: 'kbank', note: 'Electricity' })
      if (!current) add(y, m, 3, { type: 'expense', amount: 1_500, categoryId: 'health-gym', accountId: 'scb', note: 'Gym membership', recurringRuleId: 'history' })
      for (let i = 0; i < 8; i++) {
        add(y, m, 1 + Math.floor(rand() * 28), { type: 'expense', amount: between(120, current ? 950 : 750), categoryId: 'food', accountId: 'cash', note: ['Lunch', 'Groceries', 'Coffee', 'Street food'][i % 4] })
      }
      for (let i = 0; i < (current ? 4 : 2); i++) {
        add(y, m, 1 + Math.floor(rand() * 28), { type: 'expense', amount: between(600, 2_200), categoryId: 'food-restaurants', accountId: 'scb', note: 'Dinner out' })
      }
      for (let i = 0; i < 6; i++) {
        add(y, m, 1 + Math.floor(rand() * 28), { type: 'expense', amount: between(45, current ? 280 : 380), categoryId: 'transport', accountId: 'cash', note: ['BTS', 'Grab', 'Fuel'][i % 3] })
      }
      if (m === 4 || m === 10) add(y, m, 15, { type: 'income', amount: between(1_800, 4_200), categoryId: 'dividend', accountId: 'settrade', note: 'Dividend' })
      if (current && (m === 3 || m === 9)) add(y, m, 12, { type: 'expense', amount: between(18_000, 26_000), categoryId: 'travel', accountId: 'scb', note: 'Trip' })
      if (current && m % 3 === 1) add(y, m, 20, { type: 'income', amount: between(3_000, 8_000), categoryId: 'side-hustle', accountId: 'scb', note: 'Freelance' })
    }
  }
  return out
}

let transactions: Transaction[] = [...txSeeds, ...historySeeds()].map((s) => ({
  id: s.id,
  type: s.type,
  amount: s.amount,
  currency: 'THB',
  categoryId: s.categoryId,
  subCategoryId: null,
  category: txCategory(s.categoryId),
  subCategory: null,
  accountId: s.accountId,
  account: txAccount(s.accountId),
  toAccountId: s.toAccountId ?? null,
  toAccount: txAccount(s.toAccountId ?? null),
  note: s.note,
  date: s.date,
  ...(s.recurringRuleId ? { recurringRuleId: s.recurringRuleId } : {}),
  timezone: 'Asia/Bangkok',
  createdAt: s.date,
  labels: (s.labelIds ?? []).map((lid) => {
    const l = labels.find((x) => x.id === lid)!
    return { id: l.id, name: l.name, color: l.color }
  }),
}))

// Budgets store only the limit; `spent` is derived from transactions on read.
let budgets: { id: string; categoryId: string; limit: number }[] = [
  { id: 'b-food', categoryId: 'food', limit: 12_000 },
  { id: 'b-transport', categoryId: 'transport', limit: 3_000 },
  { id: 'b-bills', categoryId: 'bills', limit: 3_000 },
]

/** Top-level category a transaction counts against (sub-categories roll up). */
function rootCategoryId(catId: string | null): string | null {
  const c = categories.find((x) => x.id === catId)
  return c ? (c.parentId ?? c.id) : null
}

function withSpent(b: (typeof budgets)[number], month: string): Budget {
  const c = categories.find((x) => x.id === b.categoryId)
  const spent = transactions
    .filter(
      (t) =>
        t.type === 'expense' &&
        t.currency === 'THB' &&
        rootCategoryId(t.categoryId) === b.categoryId &&
        t.date.slice(0, 7) === month,
    )
    .reduce((s, t) => s + t.amount, 0)
  return {
    id: b.id,
    categoryId: b.categoryId,
    category: {
      id: b.categoryId,
      name: c?.name ?? 'Unknown',
      icon: c?.icon ?? null,
      color: c?.color ?? null,
    },
    limit: b.limit,
    spent,
  }
}

const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

let goals: Goal[] = [
  { id: 'g-macbook', name: 'New MacBook', target: 75_000, saved: 71_000, deadline: dateIn(60), createdAt: daysAgo(200) },
  { id: 'g-emergency', name: 'Emergency Fund', target: 300_000, saved: 210_000, deadline: null, createdAt: daysAgo(400) },
  { id: 'g-japan', name: 'Japan Trip', target: 60_000, saved: 60_000, deadline: dateIn(-20), createdAt: daysAgo(300) },
]

// Portfolio: stored rows hold only what the user enters; values are derived.
const MOCK_USD_THB = 34
type StoredHolding = Pick<
  Holding,
  'id' | 'accountId' | 'symbol' | 'name' | 'assetClass' | 'goldUnit' | 'currency' | 'quantity' | 'avgCost' | 'price' | 'priceUpdatedAt' | 'autoPrice'
>
let holdings: StoredHolding[] = [
  { id: 'h-ptt', accountId: 'settrade', symbol: 'PTT', name: 'PTT PCL', assetClass: 'set', currency: 'THB', quantity: 5000, avgCost: 34.5, price: 38.25, priceUpdatedAt: daysAgo(2), autoPrice: true },
  { id: 'h-cpall', accountId: 'settrade', symbol: 'CPALL', name: 'CP All', assetClass: 'set', currency: 'THB', quantity: 4000, avgCost: 62, price: 58.5, priceUpdatedAt: daysAgo(2) },
  { id: 'h-voo', accountId: 'ibkr', symbol: 'VOO', name: 'Vanguard S&P 500', assetClass: 'us', currency: 'USD', quantity: 12, avgCost: 412, price: 498, priceUpdatedAt: daysAgo(1), autoPrice: true },
  { id: 'h-kfsdiv', accountId: 'settrade', symbol: 'KFSDIV', name: 'Krungsri Dividend', assetClass: 'fund', currency: 'THB', quantity: 8200, avgCost: 18.2, price: 19.05, priceUpdatedAt: daysAgo(1), autoPrice: true },
  { id: 'h-btc', accountId: 'binance', symbol: 'BTC', name: 'Bitcoin', assetClass: 'crypto', currency: 'USD', quantity: 0.045, avgCost: 61000, price: 68500, priceUpdatedAt: daysAgo(1), autoPrice: true },
  { id: 'h-gold', accountId: null, symbol: 'GOLD', name: 'Gold bar 96.5%', assetClass: 'gold', goldUnit: 'baht', currency: 'THB', quantity: 2, avgCost: 41000, price: 44200, priceUpdatedAt: daysAgo(3) },
  { id: 'h-aot', accountId: 'settrade', symbol: 'AOT', name: 'Airports of Thailand', assetClass: 'set', currency: 'THB', quantity: 0, avgCost: 0, price: 61.25, priceUpdatedAt: daysAgo(2), autoPrice: true },
  { id: 'h-gold-oz', accountId: 'ibkr', symbol: 'XAU', name: 'Gold spot', assetClass: 'gold', goldUnit: 'oz', currency: 'USD', quantity: 1.5, avgCost: 2950, price: 3480, priceUpdatedAt: daysAgo(1), autoPrice: true },
]
// The price each split replaced (event id → price), so undo can put it back.
const splitPriceBefore = new Map<string, number>()
// Buys, sales, adjustments and splits, applied to `holdings` as they are recorded.
let holdingEvents: HoldingEvent[] = [
  {
    id: 'e-ptt-1', holdingId: 'h-ptt', kind: 'buy', symbol: 'PTT', currency: 'THB', date: dateIn(-20),
    quantity: 1000, price: 36, fee: 79.18, quantityBefore: 4000, quantityAfter: 5000,
    avgCostBefore: 34.10, avgCostAfter: 34.5, realizedGain: null, realizedGainTHB: null,
    cashAccountId: 'settrade', cashAmount: -36079.18, cashCurrency: 'THB', note: null, createdAt: daysAgo(20),
  },
  {
    id: 'e-cpall-1', holdingId: 'h-cpall', kind: 'sell', symbol: 'CPALL', currency: 'THB', date: dateIn(-12),
    quantity: 500, price: 64, fee: 70.4, quantityBefore: 4500, quantityAfter: 4000,
    avgCostBefore: 62, avgCostAfter: 62, realizedGain: 929.6, realizedGainTHB: 929.6,
    cashAccountId: 'settrade', cashAmount: 31929.6, cashCurrency: 'THB', note: null, createdAt: daysAgo(12),
  },
]
type StoredDividend = Omit<Dividend, 'net' | 'netTHB'>
let dividendRows: StoredDividend[] = [
  { id: 'd-ptt', accountId: 'settrade', symbol: 'PTT', payDate: dateIn(-40), currency: 'THB', gross: 2400, withholdingTax: 240 },
  { id: 'd-voo', accountId: 'ibkr', symbol: 'VOO', payDate: dateIn(-75), currency: 'USD', gross: 20.4, withholdingTax: 3.06 },
  { id: 'd-cpall', accountId: 'settrade', symbol: 'CPALL', payDate: dateIn(-190), currency: 'THB', gross: 4000, withholdingTax: 400 },
]
// Detected dividends waiting for the user (kept apart from the confirmed rows).
let pendingDividendRows: StoredDividend[] = [
  {
    id: 'd-voo-auto', accountId: 'ibkr', symbol: 'VOO', payDate: dateIn(-3), currency: 'USD',
    gross: 22.8, withholdingTax: 3.42, status: 'pending', source: 'auto', exDate: dateIn(-3),
    perShare: 1.9, quantity: 12, transactionId: null,
  },
]
const thbFactor = (currency: string) => (currency === 'USD' ? MOCK_USD_THB : 1)
function valued(h: StoredHolding): Holding {
  const marketValue = h.quantity * h.price
  const costBasis = h.quantity * h.avgCost
  return {
    ...h,
    goldUnit: goldUnitOf(h),
    marketValue,
    costBasis,
    marketValueTHB: marketValue * thbFactor(h.currency),
    costBasisTHB: costBasis * thbFactor(h.currency),
    gainPct: costBasis > 0 ? ((marketValue - costBasis) / costBasis) * 100 : null,
  }
}
function withNet(d: StoredDividend): Dividend {
  const net = d.gross - d.withholdingTax
  return { ...d, net, netTHB: net * thbFactor(d.currency) }
}

// Stored without derived fields; nextDate / category / account are added on read.
type StoredRule = Omit<RecurringRule, 'nextDate' | 'category' | 'subCategory' | 'account'>
const monthDay = (day: number) => {
  const d = new Date()
  return `${d.getFullYear() - 1}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
let recurringRules: StoredRule[] = [
  { id: 'r-salary', type: 'income', amount: 65_000, currency: 'THB', categoryId: 'salary', subCategoryId: null, accountId: 'kbank', note: 'Monthly salary', labelIds: ['recurring'], frequency: 'monthly', interval: 1, startDate: monthDay(25), endDate: null, timezone: 'Asia/Bangkok', active: true, createdAt: daysAgo(300) },
  { id: 'r-rent', type: 'expense', amount: 15_000, currency: 'THB', categoryId: 'home', subCategoryId: null, accountId: 'kbank', note: 'Condo rent', labelIds: ['recurring'], frequency: 'monthly', interval: 1, startDate: monthDay(1), endDate: null, timezone: 'Asia/Bangkok', active: true, createdAt: daysAgo(300) },
  { id: 'r-netflix', type: 'expense', amount: 419, currency: 'THB', categoryId: 'bills', subCategoryId: null, accountId: 'card', note: 'Netflix', labelIds: [], frequency: 'monthly', interval: 1, startDate: monthDay(12), endDate: null, timezone: 'Asia/Bangkok', active: true, createdAt: daysAgo(200) },
  { id: 'r-insurance', type: 'expense', amount: 18_500, currency: 'THB', categoryId: 'bills', subCategoryId: null, accountId: 'kbank', note: 'Car insurance', labelIds: [], frequency: 'yearly', interval: 1, startDate: monthDay(5), endDate: null, timezone: 'Asia/Bangkok', active: false, createdAt: daysAgo(200) },
]

function withNext(r: StoredRule): RecurringRule {
  let nextDate: string | null = r.active ? nextOccurrenceOnOrAfter(r, todayKey()) : null
  if (nextDate && r.endDate && nextDate > r.endDate) nextDate = null
  return {
    ...r,
    category: txCategory(r.categoryId),
    subCategory: txCategory(r.subCategoryId),
    account: txAccount(r.accountId),
    nextDate,
  }
}

let mockUserName: string | null = 'Demo'

// --- Request helpers --------------------------------------------------------

type Body = Record<string, unknown> | undefined
const tokens = () => ({ accessToken: `mock.${id()}`, refreshToken: `mock.${id()}` })

function notFound(what: string): never {
  throw new ApiError(404, `${what} not found`)
}

// --- Router -----------------------------------------------------------------

export async function mockFetch<T>(path: string, method: string, body: Body): Promise<T> {
  await new Promise((r) => setTimeout(r, 120)) // feel like a real request
  const p = path.split('?')[0]
  const seg = p.split('/').filter(Boolean) // e.g. ['accounts','abc']
  const [resource, param] = seg

  // Auth --------------------------------------------------------------------
  if (resource === 'auth') {
    if (param === 'login')
      return {
        ...tokens(),
        user: { id: 'demo-user', email: String(body?.email ?? 'demo@bigwealth.app'), name: 'Demo', createdAt: now() },
      } as T
    if (param === 'refresh') return tokens() as T
    if (param === 'logout') return undefined as T
    if (param === 'me') {
      if (method === 'PATCH') mockUserName = (body?.name as string | null) ?? null
      return {
        user: { id: 'demo-user', email: 'demo@bigwealth.app', name: mockUserName, createdAt: now() },
      } as T
    }
    if (param === 'change-password') return tokens() as T
    notFound('Endpoint')
  }

  // Push (payment reminders) ----------------------------------------------
  // Mock mode has no service worker, so the Settings card shows "unsupported";
  // these keep the calls from failing.
  if (resource === 'push') {
    if (method === 'GET') return { enabled: true, publicKey: 'mock-public-key' } as T
    if (param === 'test') return { delivered: 1 } as T
    return undefined as T
  }

  // Accounts ----------------------------------------------------------------
  if (resource === 'accounts') {
    if (method === 'GET') return { items: sortedAccounts().map(withCurrentBalance) } as T
    if (method === 'PUT' && param === 'order') {
      const ids = (body?.ids as string[] | undefined) ?? []
      if (!ids.length || ids.some((x) => !accounts.some((a) => a.id === x))) {
        throw new ApiError(400, 'Invalid account')
      }
      accounts = accounts.map((a) => (ids.includes(a.id) ? { ...a, sortOrder: ids.indexOf(a.id) } : a))
      return { items: sortedAccounts().map(withCurrentBalance) } as T
    }
    if (method === 'POST') {
      const a: StoredAccount = {
        id: id(),
        name: String(body?.name ?? ''),
        institution: (body?.institution as string)?.trim() ? String(body?.institution) : null,
        type: body?.type as Account['type'],
        currency: (body?.currency as Account['currency']) ?? 'THB',
        balance: Number(body?.balance ?? 0),
        interestRate: (body?.interestRate as number | null) ?? null,
        minPayment: (body?.minPayment as number | null) ?? null,
        originalAmount: (body?.originalAmount as number | null) ?? null,
        debtKind: (body?.debtKind as Account['debtKind']) ?? null,
        creditLimit: (body?.creditLimit as number | null) ?? null,
        statementDay: (body?.statementDay as number | null) ?? null,
        dueDay: (body?.dueDay as number | null) ?? null,
        color: (body?.color as string | null) ?? null,
        sortOrder: nextSortOrder(body?.type as Account['type']),
        createdAt: now(),
      }
      accounts = [...accounts, a]
      return withCurrentBalance(a) as T
    }
    const acc = accounts.find((x) => x.id === param)
    if (!acc) notFound('Account')
    if (method === 'PATCH') {
      if (
        body?.type !== undefined &&
        body.type !== 'investment' &&
        acc.type === 'investment' &&
        holdings.some((h) => h.accountId === acc.id)
      ) {
        throw new ApiError(400, 'Move or delete the holdings in this account before changing its type')
      }
      const updated: StoredAccount = {
        ...acc,
        ...(body?.name !== undefined && { name: String(body.name) }),
        ...(body?.institution !== undefined && {
          institution: String(body.institution).trim() ? String(body.institution) : null,
        }),
        ...(body?.type !== undefined &&
          body.type !== acc.type && {
            type: body.type as Account['type'],
            sortOrder: nextSortOrder(body.type as Account['type']),
          }),
        ...(body?.color !== undefined && { color: body.color as string | null }),
        ...(body?.currency !== undefined && { currency: body.currency as Account['currency'] }),
        ...(body?.balance !== undefined && { balance: Number(body.balance) }),
        ...(body?.interestRate !== undefined && { interestRate: body.interestRate as number | null }),
        ...(body?.minPayment !== undefined && { minPayment: body.minPayment as number | null }),
        ...(body?.originalAmount !== undefined && {
          originalAmount: body.originalAmount as number | null,
        }),
        ...(body?.debtKind !== undefined && { debtKind: body.debtKind as Account['debtKind'] }),
        ...(body?.creditLimit !== undefined && { creditLimit: body.creditLimit as number | null }),
        ...(body?.statementDay !== undefined && { statementDay: body.statementDay as number | null }),
        ...(body?.dueDay !== undefined && { dueDay: body.dueDay as number | null }),
      }
      accounts = accounts.map((x) => (x.id === param ? updated : x))
      return withCurrentBalance(updated) as T
    }
    if (method === 'DELETE') {
      accounts = accounts.filter((x) => x.id !== param)
      // As on the server: a transfer left with no account at all goes too; other
      // transactions just lose the account.
      transactions = transactions
        .filter(
          (t) =>
            !(
              t.type === 'transfer' &&
              ((t.accountId === param && !t.toAccountId) ||
                (t.toAccountId === param && !t.accountId))
            ),
        )
        .map((t) => ({
          ...t,
          ...(t.accountId === param && { accountId: null, account: null }),
          ...(t.toAccountId === param && { toAccountId: null, toAccount: null }),
        }))
      // ON DELETE SET NULL, as on the server.
      holdings = holdings.map((h) => (h.accountId === param ? { ...h, accountId: null } : h))
      dividendRows = dividendRows.map((d) => (d.accountId === param ? { ...d, accountId: null } : d))
      return undefined as T
    }
  }

  // Dashboard ----------------------------------------------------------------
  if (resource === 'dashboard' && param === 'summary' && method === 'GET') {
    let totalAssets = 0
    let totalDebt = 0
    for (const a of accounts.map(withCurrentBalance)) {
      if (a.type === 'debt') totalDebt += a.currentBalance
      else totalAssets += a.currentBalance
    }
    // Last 6 calendar months (UTC), oldest first, zero-filled — mirrors the server.
    const months = 6
    const start = (back: number) => {
      const d = new Date()
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1))
    }
    const cashFlow: MonthCashFlow[] = Array.from({ length: months }, (_, i) => ({
      month: start(months - 1 - i).toISOString().slice(0, 7),
      income: 0,
      expense: 0,
    }))
    const byMonth = new Map(cashFlow.map((m) => [m.month, m]))
    for (const t of transactions) {
      const bucket = byMonth.get(t.date.slice(0, 7))
      if (!bucket || t.type === 'transfer') continue
      if (t.type === 'income') bucket.income += t.amount
      else bucket.expense += t.amount
    }
    const current = cashFlow[cashFlow.length - 1]
    const summary: DashboardSummary = {
      netWorth: totalAssets - totalDebt,
      totalAssets,
      totalDebt,
      monthDelta: current.income - current.expense,
      cashFlow,
    }
    // The home screen's extras, as the server sends them.
    const extras = new URLSearchParams(path.split('?')[1] ?? '')
    if (extras.get('accounts') === 'true') {
      summary.accounts = sortedAccounts().map(withCurrentBalance)
    }
    const recent = Number(extras.get('recent') ?? 0)
    if (recent > 0) {
      const page = await mockFetch<{ items: Transaction[] }>(`/transactions?limit=${recent}`, 'GET', undefined)
      summary.recentTransactions = page.items.slice(0, recent)
    }
    return summary as T
  }

  // Budgets -----------------------------------------------------------------
  if (resource === 'budgets') {
    const month =
      new URLSearchParams(path.split('?')[1] ?? '').get('month') ?? now().slice(0, 7)
    if (method === 'GET') {
      const items = budgets.map((b) => withSpent(b, month))
      const overview: BudgetOverview = {
        month,
        totalLimit: items.reduce((s, b) => s + b.limit, 0),
        totalSpent: items.reduce((s, b) => s + b.spent, 0),
        items,
      }
      return overview as T
    }
    if (method === 'POST') {
      const categoryId = String(body?.categoryId ?? '')
      if (budgets.some((b) => b.categoryId === categoryId))
        throw new ApiError(409, 'This category already has a budget')
      const b = { id: id(), categoryId, limit: Number(body?.limit ?? 0) }
      budgets = [...budgets, b]
      return withSpent(b, month) as T
    }
    const existing = budgets.find((x) => x.id === param)
    if (!existing) notFound('Budget')
    if (method === 'PATCH') {
      const updated = { ...existing, limit: Number(body?.limit ?? existing.limit) }
      budgets = budgets.map((x) => (x.id === param ? updated : x))
      return withSpent(updated, month) as T
    }
    if (method === 'DELETE') {
      budgets = budgets.filter((x) => x.id !== param)
      return undefined as T
    }
  }

  // Portfolio ---------------------------------------------------------------
  const mockFx = { usdThb: MOCK_USD_THB, date: now().slice(0, 10) }
  // `?accountId=<id>` keeps one account's rows; `none` keeps unassigned ones.
  const accountQuery = new URLSearchParams(path.split('?')[1] ?? '').get('accountId')
  const inAccount = (row: { accountId?: string | null }) =>
    accountQuery === null || (row.accountId ?? null) === (accountQuery === 'none' ? null : accountQuery)
  if (resource === 'portfolio' && param === 'symbols') {
    const q = new URLSearchParams(path.split('?')[1] ?? '').get('q')?.trim().toLowerCase() ?? ''
    const listed = [
      { symbol: 'PTT', name: 'PTT Public Company Limited', assetClass: 'set', currency: 'THB', exchange: 'SET' },
      { symbol: 'PTTEP', name: 'PTT Exploration and Production', assetClass: 'set', currency: 'THB', exchange: 'SET' },
      { symbol: 'CPALL', name: 'CP ALL Public Company Limited', assetClass: 'set', currency: 'THB', exchange: 'SET' },
      { symbol: 'AAPL', name: 'Apple Inc.', assetClass: 'us', currency: 'USD', exchange: 'NASDAQ' },
      { symbol: 'APLE', name: 'Apple Hospitality REIT, Inc.', assetClass: 'us', currency: 'USD', exchange: 'NYSE' },
      { symbol: 'VOO', name: 'Vanguard S&P 500 ETF', assetClass: 'us', currency: 'USD', exchange: 'NYSEArca' },
      { symbol: 'BTC', name: 'Bitcoin', assetClass: 'crypto', currency: 'USD', exchange: null },
      { symbol: 'K-USA-A(A)', name: null, assetClass: 'fund', currency: 'THB', exchange: null },
    ]
    const results = listed.filter((m) => m.symbol.toLowerCase().includes(q) || m.name?.toLowerCase().includes(q))
    return { results } as T
  }

  if (resource === 'portfolio' && method === 'GET') {
    const rows = holdings.filter(inAccount).map(valued)
    const totalValueTHB = rows.reduce((s, h) => s + (h.marketValueTHB ?? 0), 0)
    const totalCostTHB = rows.reduce((s, h) => s + (h.costBasisTHB ?? 0), 0)
    const totalDividendsTHB = dividendRows
      .filter(inAccount)
      .reduce((s, d) => s + (d.gross - d.withholdingTax) * thbFactor(d.currency), 0)
    const totalRealizedTHB = holdingEvents
      .filter((e) => inAccount({ accountId: holdings.find((h) => h.id === e.holdingId)?.accountId ?? null }))
      .reduce((s, e) => s + (e.realizedGain ?? 0) * thbFactor(e.currency), 0)
    const byClass = new Map<Holding['assetClass'], number>()
    for (const h of rows) {
      byClass.set(h.assetClass, (byClass.get(h.assetClass) ?? 0) + (h.marketValueTHB ?? 0))
    }
    const portfolio: Portfolio = {
      fx: mockFx,
      totalValueTHB,
      totalCostTHB,
      totalGainTHB: totalValueTHB - totalCostTHB,
      totalGainPct: totalCostTHB > 0 ? ((totalValueTHB - totalCostTHB) / totalCostTHB) * 100 : null,
      unconvertedCount: 0,
      totalDividendsTHB,
      totalRealizedTHB,
      totalReturnTHB: totalValueTHB - totalCostTHB + totalDividendsTHB + totalRealizedTHB,
      holdings: rows,
      allocation: [...byClass.entries()]
        .map(([assetClass, valueTHB]) => ({
          assetClass,
          valueTHB,
          pct: totalValueTHB > 0 ? (valueTHB / totalValueTHB) * 100 : 0,
        }))
        .sort((a, b) => b.valueTHB - a.valueTHB),
      autoPriceClasses: MOCK_AUTO_PRICE_CLASSES,
    }
    return portfolio as T
  }
  if (resource === 'holdings') {
    if (method === 'POST' && !param) {
      const { trade, ...input } = body as unknown as Omit<StoredHolding, 'id' | 'priceUpdatedAt' | 'price'> & {
        price?: number
        trade?: { date: string; fee?: number }
      }
      assertInvestmentAccount(input.accountId)
      // No market feed in the mock: an auto-priced holding without a price gets its cost.
      const h = { ...input, accountId: input.accountId ?? null, price: input.price ?? input.avgCost, id: id(), priceUpdatedAt: now() }
      if (trade) {
        const t = previewTrade({ quantity: 0, avgCost: 0 }, 'buy', h.quantity, h.avgCost, trade.fee ?? 0)!
        holdingEvents = [
          ...holdingEvents,
          {
            id: id(), holdingId: h.id, kind: 'buy', symbol: h.symbol, currency: h.currency, date: trade.date,
            quantity: h.quantity, price: h.avgCost, fee: trade.fee ?? 0, quantityBefore: 0, quantityAfter: h.quantity,
            avgCostBefore: 0, avgCostAfter: t.avgCostAfter, realizedGain: null, realizedGainTHB: null,
            cashAccountId: h.accountId, cashAmount: h.accountId ? t.cash : 0, cashCurrency: h.currency, note: null,
            createdAt: now(),
          },
        ]
        h.avgCost = t.avgCostAfter
      }
      holdings = [...holdings, h]
      return valued(h) as T
    }
    const existing = holdings.find((x) => x.id === param)
    if (!existing) notFound('Holding')
    if (seg[2] === 'events' && method === 'POST') {
      const input = body as unknown as HoldingEventInput
      const before = { quantity: existing.quantity, avgCost: existing.avgCost }
      let after: { quantity: number; avgCost: number }
      let cash = 0
      let realizedGain: number | null = null
      const movesNoCash = input.kind === 'adjust' || input.kind === 'split'
      let scaledPrice: number | undefined
      if (input.kind === 'split') {
        if (!(existing.quantity > 0)) throw new ApiError(400, 'Nothing to split: you hold no units')
        const s = previewSplit(before, input.splitFrom ?? 0, input.splitTo ?? 0)
        if (!s) throw new ApiError(400, 'Enter the split ratio: how many units became how many')
        if (!(s.quantityAfter > 0)) throw new ApiError(400, 'That split would leave less than 0.00000001 units')
        after = { quantity: s.quantityAfter, avgCost: s.avgCostAfter }
        const scaled = splitScaledPrice(existing, input.date, input.splitFrom!, input.splitTo!)
        if (scaled !== null) scaledPrice = scaled
      }
      else if (input.kind === 'adjust') {
        after = { quantity: input.quantity ?? 0, avgCost: input.avgCost ?? existing.avgCost }
      } else {
        const quantity = input.quantity ?? 0
        if (input.kind === 'sell' && quantity > existing.quantity) {
          throw new ApiError(400, `You hold ${existing.quantity} units: you can't sell more than that`)
        }
        const t = previewTrade(before, input.kind, quantity, input.price ?? 0, input.fee ?? 0)
        if (!t) throw new ApiError(400, 'Enter how many units')
        after = { quantity: t.quantityAfter, avgCost: t.avgCostAfter }
        cash = t.cash
        realizedGain = t.realizedGain
      }
      const cashAccountId =
        movesNoCash ? null : input.cashAccountId === undefined ? existing.accountId ?? null : input.cashAccountId
      const cashAccount = accounts.find((a) => a.id === cashAccountId)
      const factor = cashAccount && cashAccount.currency !== existing.currency
        ? (existing.currency === 'USD' ? MOCK_USD_THB : 1 / MOCK_USD_THB)
        : 1
      const cashAmount = !cashAccount
        ? 0
        : input.cashAmount !== undefined
          ? Math.sign(cash) * input.cashAmount
          : Math.round(cash * factor * 100) / 100
      const event: HoldingEvent = {
        id: id(), holdingId: existing.id, kind: input.kind, symbol: existing.symbol, currency: existing.currency,
        date: input.date, quantity: movesNoCash ? after.quantity - before.quantity : input.quantity ?? 0,
        splitFrom: input.splitFrom ?? null, splitTo: input.splitTo ?? null,
        price: input.kind === 'split' ? scaledPrice ?? 0 : input.price ?? 0, fee: input.fee ?? 0, quantityBefore: before.quantity, quantityAfter: after.quantity,
        avgCostBefore: before.avgCost, avgCostAfter: after.avgCost, realizedGain,
        realizedGainTHB: realizedGain === null ? null : realizedGain * thbFactor(existing.currency),
        cashAccountId: cashAccount ? cashAccount.id : null, cashAmount,
        cashCurrency: cashAccount ? cashAccount.currency : existing.currency, note: input.note ?? null, createdAt: now(),
      }
      holdingEvents = [...holdingEvents, event]
      if (scaledPrice !== undefined) splitPriceBefore.set(event.id, existing.price)
      const updated = { ...existing, ...after, ...(scaledPrice !== undefined && { price: scaledPrice }) }
      holdings = holdings.map((x) => (x.id === param ? updated : x))
      return { holding: valued(updated), event } as T
    }
    if (method === 'GET') {
      const h = valued(existing)
      const dividends = dividendRows
        .filter((d) => d.symbol === h.symbol && (d.accountId ?? null) === (h.accountId ?? null))
        .sort((a, b) => b.payDate.localeCompare(a.payDate))
        .map(withNet)
      const dividendsNetTHB = dividends.reduce((s, d) => s + d.net * thbFactor(d.currency), 0)
      const gainTHB = h.marketValueTHB !== null && h.costBasisTHB !== null ? h.marketValueTHB - h.costBasisTHB : null
      const events = holdingEvents
        .filter((e) => e.holdingId === h.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      const realizedGain = events.reduce((s, e) => s + (e.realizedGain ?? 0), 0)
      const realizedGainTHB = realizedGain * thbFactor(h.currency)
      const totalReturnTHB = gainTHB === null ? null : gainTHB + dividendsNetTHB + realizedGainTHB
      const detail: HoldingDetail = {
        ...h,
        fx: mockFx,
        autoPriceClasses: MOCK_AUTO_PRICE_CLASSES,
        gainTHB,
        dividends,
        dividendsNetTHB,
        dividendsUnconverted: 0,
        events,
        realizedGain,
        realizedGainTHB,
        totalReturnTHB,
        totalReturnPct: totalReturnTHB !== null && h.costBasisTHB ? (totalReturnTHB / h.costBasisTHB) * 100 : null,
      }
      return detail as T
    }
    if (method === 'PATCH') {
      assertInvestmentAccount(body?.accountId)
      const patch = body as Partial<StoredHolding>
      // Like the server: a gold edit without a unit keeps the one it counts now.
      const updated = { ...existing, goldUnit: goldUnitOf(existing), ...patch, priceUpdatedAt: now() }
      holdings = holdings.map((x) => (x.id === param ? updated : x))
      return valued(updated) as T
    }
    if (method === 'DELETE') {
      holdings = holdings.filter((x) => x.id !== param)
      holdingEvents = holdingEvents.map((e) => (e.holdingId === param ? { ...e, holdingId: null } : e))
      return undefined as T
    }
  }
  if (resource === 'holding-events' && method === 'DELETE') {
    const event = holdingEvents.find((e) => e.id === param)
    if (!event) notFound('Entry')
    const h = holdings.find((x) => x.id === event.holdingId)
    if (h) {
      const latest = holdingEvents
        .filter((e) => e.holdingId === h.id)
        .reduce((a, b) => (b.createdAt > a.createdAt ? b : a))
      if (latest.id !== event.id) {
        throw new ApiError(409, 'Only the latest entry can be undone. Undo the newer ones first.')
      }
      // Like the server: put back the price a split scaled, unless it has changed since.
      const priceBefore = splitPriceBefore.get(event.id)
      const restorePrice = priceBefore !== undefined && h.price === event.price
      holdings = holdings.map((x) =>
        x.id === h.id
          ? {
              ...x,
              quantity: event.quantityBefore,
              avgCost: event.avgCostBefore,
              ...(restorePrice && { price: priceBefore }),
            }
          : x,
      )
    }
    splitPriceBefore.delete(event.id)
    holdingEvents = holdingEvents.filter((e) => e.id !== param)
    return undefined as T
  }
  if (resource === 'dividends') {
    if (method === 'POST' && param === 'sync') return { created: 0 } as T
    const action = seg[2]
    if (method === 'POST' && (action === 'confirm' || action === 'dismiss')) {
      const pending = pendingDividendRows.find((x) => x.id === param)
      if (!pending) notFound('Dividend')
      pendingDividendRows = pendingDividendRows.filter((x) => x.id !== param)
      if (action === 'dismiss') return withNet({ ...pending, status: 'dismissed' }) as T
      const input = (body ?? {}) as { payDate?: string; gross?: number; withholdingTax?: number; createTransaction?: boolean; amount?: number }
      const confirmed: StoredDividend = {
        ...pending,
        status: 'confirmed',
        payDate: input.payDate ?? pending.payDate,
        gross: input.gross ?? pending.gross,
        withholdingTax: input.withholdingTax ?? pending.withholdingTax,
        transactionId: null,
      }
      if (confirmed.withholdingTax > confirmed.gross) {
        throw new ApiError(400, 'Withholding tax cannot exceed the gross amount')
      }
      if (input.createTransaction !== false) {
        const account = accounts.find((a) => a.id === confirmed.accountId)
        const net = confirmed.gross - confirmed.withholdingTax
        const currency = account?.currency ?? confirmed.currency
        const amount =
          currency === confirmed.currency
            ? net
            : (input.amount ?? Math.round(net * thbFactor(confirmed.currency) * 100) / 100)
        const txId = id()
        transactions = [
          {
            id: txId, type: 'income', amount, currency, categoryId: 'dividend', subCategoryId: null,
            category: txCategory('dividend'), subCategory: null, accountId: account?.id ?? null,
            account: txAccount(account?.id ?? null), toAccountId: null, toAccount: null,
            note: `Dividend ${confirmed.symbol}`, date: `${confirmed.payDate}T12:00:00.000Z`,
            timezone: 'Asia/Bangkok', createdAt: now(), labels: [],
          } as Transaction,
          ...transactions,
        ]
        confirmed.transactionId = txId
      }
      dividendRows = [...dividendRows, confirmed]
      return withNet(confirmed) as T
    }
    if (method === 'GET' && new URLSearchParams(path.split('?')[1] ?? '').get('status') === 'pending') {
      const items = pendingDividendRows.filter(inAccount).map(withNet)
      const totalGrossTHB = items.reduce((s, d) => s + d.gross * thbFactor(d.currency), 0)
      const totalTaxTHB = items.reduce((s, d) => s + d.withholdingTax * thbFactor(d.currency), 0)
      const list: DividendList = {
        fx: mockFx,
        totalGrossTHB,
        totalTaxTHB,
        totalNetTHB: totalGrossTHB - totalTaxTHB,
        unconvertedCount: 0,
        items,
      }
      return list as T
    }
    if (method === 'GET') {
      const year = new URLSearchParams(path.split('?')[1] ?? '').get('year')
      const items = dividendRows
        .filter((d) => (!year || d.payDate.startsWith(year)) && inAccount(d))
        .sort((a, b) => b.payDate.localeCompare(a.payDate))
        .map(withNet)
      const totalGrossTHB = items.reduce((s, d) => s + d.gross * thbFactor(d.currency), 0)
      const totalTaxTHB = items.reduce((s, d) => s + d.withholdingTax * thbFactor(d.currency), 0)
      const list: DividendList = {
        fx: mockFx,
        totalGrossTHB,
        totalTaxTHB,
        totalNetTHB: totalGrossTHB - totalTaxTHB,
        unconvertedCount: 0,
        items,
      }
      return list as T
    }
    if (method === 'POST') {
      assertInvestmentAccount(body?.accountId)
      const input = body as unknown as Omit<StoredDividend, 'id'>
      const d = { ...input, accountId: input.accountId ?? null, id: id() }
      dividendRows = [...dividendRows, d]
      return withNet(d) as T
    }
    if (method === 'PATCH') {
      const existing = dividendRows.find((x) => x.id === param)
      if (!existing) notFound('Dividend')
      assertInvestmentAccount(body?.accountId)
      const updated = { ...existing, ...(body as Partial<StoredDividend>) }
      if (updated.withholdingTax > updated.gross) {
        throw new ApiError(400, 'Withholding tax cannot exceed the gross amount')
      }
      dividendRows = dividendRows.map((x) => (x.id === param ? updated : x))
      return withNet(updated) as T
    }
    if (method === 'DELETE') {
      const existing = dividendRows.find((x) => x.id === param)
      if (existing?.transactionId) transactions = transactions.filter((x) => x.id !== existing.transactionId)
      dividendRows = dividendRows.filter((x) => x.id !== param)
      return undefined as T
    }
  }

  // Reports -----------------------------------------------------------------
  // Exports -----------------------------------------------------------------
  if (resource === 'exports' && method === 'GET') {
    const q = new URLSearchParams(path.split('?')[1] ?? '')
    const cell = (v: string | number | null | undefined) => {
      const s = v === null || v === undefined ? '' : String(v)
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const csv = (rows: (string | number | null | undefined)[][]) =>
      rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
    // Days in the browser's zone, as the server uses the timezone param.
    const localKey = (iso: string) => {
      const d = new Date(iso)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const from = q.get('from') ?? ''
    const to = q.get('to') ?? ''
    if (param === 'transactions.csv') {
      const rows = transactions
        .filter((t) => localKey(t.date) >= from && localKey(t.date) <= to)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((t) => [
          localKey(t.date), t.type, t.amount, t.currency, t.category?.name, t.subCategory?.name,
          t.account?.name, t.toAccount?.name, t.labels.map((l) => l.name).join('; '), t.note,
        ])
      return csv([['date', 'type', 'amount', 'currency', 'category', 'subcategory', 'account', 'to_account', 'labels', 'note'], ...rows]) as T
    }
    if (param === 'dividends.csv') {
      const rows = dividendRows
        .filter((d) => d.payDate >= from && d.payDate <= to)
        .sort((a, b) => a.payDate.localeCompare(b.payDate))
        .map((d) => [d.payDate, d.symbol, accounts.find((a) => a.id === d.accountId)?.name, d.currency, d.gross, d.withholdingTax, d.gross - d.withholdingTax])
      return csv([['pay_date', 'symbol', 'account', 'currency', 'gross', 'withholding_tax', 'net'], ...rows]) as T
    }
    if (param === 'tax-summary') {
      const year = Number(q.get('year'))
      const inYear = (iso: string) => Number(iso.slice(0, 4)) === year
      const totals = (type: 'income' | 'expense') => {
        const m = new Map<string | null, number>()
        for (const t of transactions) {
          if (t.type !== type || t.currency !== 'THB' || !inYear(t.date)) continue
          m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.amount)
        }
        const byCategory = [...m.entries()]
          .map(([categoryId, amount]) => ({
            categoryId,
            name: categories.find((c) => c.id === categoryId)?.name ?? 'Uncategorized',
            amount,
          }))
          .sort((a, b) => b.amount - a.amount)
        return { total: byCategory.reduce((s, c) => s + c.amount, 0), byCategory }
      }
      const groups = new Map<string, { symbol: string; currency: string; count: number; gross: number; withholdingTax: number }>()
      for (const d of dividendRows.filter((x) => inYear(x.payDate))) {
        const g = groups.get(`${d.symbol}|${d.currency}`) ?? { symbol: d.symbol, currency: d.currency, count: 0, gross: 0, withholdingTax: 0 }
        g.count += 1
        g.gross += d.gross
        g.withholdingTax += d.withholdingTax
        groups.set(`${d.symbol}|${d.currency}`, g)
      }
      const bySymbol = [...groups.values()].map((g) => {
        const f = thbFactor(g.currency)
        const net = g.gross - g.withholdingTax
        return { ...g, net, grossTHB: g.gross * f, withholdingTaxTHB: g.withholdingTax * f, netTHB: net * f }
      })
      const totalGrossTHB = bySymbol.reduce((s, r) => s + r.grossTHB, 0)
      const totalTaxTHB = bySymbol.reduce((s, r) => s + r.withholdingTaxTHB, 0)
      return {
        year,
        timezone: q.get('timezone') ?? 'UTC',
        generatedAt: now(),
        income: totals('income'),
        expense: totals('expense'),
        nonThbTransactionCount: 0,
        dividends: {
          bySymbol,
          totalGrossTHB,
          totalTaxTHB,
          totalNetTHB: totalGrossTHB - totalTaxTHB,
          unconvertedCount: 0,
          fxRate: bySymbol.some((r) => r.currency !== 'THB') ? MOCK_USD_THB : null,
          fxDate: bySymbol.some((r) => r.currency !== 'THB') ? now().slice(0, 10) : null,
        },
      } as T
    }
    notFound('Endpoint')
  }

  if (resource === 'reports' && param === 'summary' && method === 'GET') {
    const query = new URLSearchParams(path.split('?')[1] ?? '')
    const today = new Date()
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const dayKey = (d: Date) => `${key(d)}-${String(d.getDate()).padStart(2, '0')}`
    const parseDay = (k: string) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10))
    const customFrom = query.get('from')
    const customTo = query.get('to')
    const custom = customFrom !== null && customTo !== null
    const range: Report['range'] = custom ? 'custom' : ((query.get('range') ?? '3M') as ReportRange)
    let keys: string[]
    let rangeFrom: string
    let rangeTo: string
    let prevFrom: string
    let prevTo: string
    if (custom) {
      // As the server: capped at today, compared with as many days just before.
      // Same checks, in the same order, as the server.
      if (customFrom > customTo) throw new ApiError(400, '"from" must not be after "to"')
      rangeFrom = customFrom
      rangeTo = customTo > dayKey(today) ? dayKey(today) : customTo
      if (rangeFrom > rangeTo) throw new ApiError(400, '"from" must not be after today')
      keys = []
      for (let d = parseDay(rangeFrom); key(d) <= rangeTo.slice(0, 7); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        keys.push(key(d))
      }
      const start = parseDay(rangeFrom)
      const days = Math.round((parseDay(rangeTo).getTime() - start.getTime()) / 86_400_000)
      prevTo = dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1))
      prevFrom = dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1 - days))
    } else {
      const count = range === '1M' ? 1 : range === '3M' ? 3 : range === '1Y' ? 12 : today.getMonth() + 1
      keys = Array.from({ length: count }, (_, i) =>
        key(new Date(today.getFullYear(), today.getMonth() - (count - 1 - i), 1)),
      )
      // Comparison period: one step back (a year for YTD), to the same day.
      const step = range === 'YTD' ? 12 : count
      const prevStart = new Date(today.getFullYear(), today.getMonth() - (count - 1) - step, 1)
      const prevMonthEnd = new Date(today.getFullYear(), today.getMonth() - step + 1, 0)
      const prevEnd = new Date(
        prevMonthEnd.getFullYear(),
        prevMonthEnd.getMonth(),
        Math.min(today.getDate(), prevMonthEnd.getDate()),
      )
      prevFrom = dayKey(prevStart)
      prevTo = dayKey(prevEnd)
      rangeFrom = `${keys[0]}-01`
      rangeTo = dayKey(today)
    }
    const months = keys.map((month) => ({
      month, income: 0, expense: 0, netWorth: 0, assets: 0, investments: 0, debts: 0,
    }))
    const byKey = new Map(months.map((m) => [m.month, m]))
    // Per account and month, as the server walks each account back.
    const flow = new Map<string, Map<string, number>>()
    const addFlow = (accountId: string | null, k: string, v: number) => {
      if (!accountId) return
      const m = flow.get(accountId) ?? new Map<string, number>()
      m.set(k, (m.get(k) ?? 0) + v)
      flow.set(accountId, m)
    }
    const prevByCat = new Map<string, number>()
    const previous = { from: prevFrom, to: prevTo, totalIncome: 0, totalExpense: 0 }
    // THB income / expenses in the range up to today, as the server counts them.
    const counted: { t: Transaction; root: string | null; sub: string | null; month: number }[] = []
    const todayKey = dayKey(today)
    let firstDay: string | null = null
    for (const t of transactions) {
      const d = dayKey(new Date(t.date))
      // Rows before a custom range don't move it; rows after it are unwound.
      const k = custom && d < rangeFrom ? 'before' : custom && d > rangeTo ? 'after' : key(new Date(t.date))
      if (t.type === 'transfer') {
        // Each side on its own, as balances do: nets to zero between own
        // accounts; to/from nowhere it moves net worth.
        const from = accounts.find((a) => a.id === t.accountId)
        const to = accounts.find((a) => a.id === t.toAccountId)
        if (from && from.currency === t.currency) addFlow(from.id, k, -t.amount)
        if (to && to.currency === t.currency) addFlow(to.id, k, t.amount)
        continue
      }
      const signed = t.type === 'income' ? t.amount : -t.amount
      const acc = accounts.find((a) => a.id === t.accountId)
      if (acc && acc.currency === t.currency) addFlow(acc.id, k, signed)
      if (t.currency !== 'THB') continue
      const root = rootCategoryId(t.categoryId)
      // Seed rows may sit on a sub-category directly; the server keeps the
      // parent in categoryId and the sub-category beside it.
      const sub = t.categoryId && t.categoryId !== root ? t.categoryId : t.subCategoryId
      if (d >= prevFrom && d <= prevTo) {
        if (t.type === 'income') previous.totalIncome += t.amount
        else previous.totalExpense += t.amount
        prevByCat.set(`${t.type}:${root}`, (prevByCat.get(`${t.type}:${root}`) ?? 0) + t.amount)
      }
      if (!firstDay || d < firstDay) firstDay = d
      const bucket = byKey.get(k)
      // Rows dated after today are planned, not spent: left out, as the server does.
      if (!bucket || d > todayKey) continue
      if (t.type === 'income') bucket.income += t.amount
      else bucket.expense += t.amount
      counted.push({ t, root, sub, month: keys.indexOf(k) })
    }
    // Walk each account back from today's value, as the server does.
    const opening = { assets: 0, investments: 0, debts: 0, netWorth: 0 }
    const debts: Report['debts'] = []
    for (const a of accounts.map(withCurrentBalance)) {
      const flows = flow.get(a.id) ?? new Map<string, number>()
      let value = (a.type === 'debt' ? -a.currentBalance : a.currentBalance) - (flows.get('after') ?? 0)
      const add = (w: typeof opening, v: number) => {
        if (a.type === 'debt') w.debts -= v
        else if (a.type === 'investment') w.investments += v
        else w.assets += v
      }
      const closing = value
      for (let i = months.length - 1; i >= 0; i--) {
        add(months[i], value)
        value -= flows.get(months[i].month) ?? 0
      }
      add(opening, value)
      if (a.type === 'debt') {
        debts.push({
          accountId: a.id, name: a.name, opening: -value, closing: -closing,
          originalAmount: a.originalAmount ?? null, interestRate: a.interestRate ?? null,
        })
      }
    }
    for (const w of [...months, opening]) w.netWorth = w.assets + w.investments - w.debts
    const paidDividends = dividendRows.filter((d) => d.payDate >= rangeFrom && d.payDate <= rangeTo)
    const symbols = new Map<string, { symbol: string; count: number; netTHB: number }>()
    for (const d of paidDividends) {
      const row = symbols.get(d.symbol) ?? { symbol: d.symbol, count: 0, netTHB: 0 }
      row.count += 1
      row.netTHB += (d.gross - d.withholdingTax) * thbFactor(d.currency)
      symbols.set(d.symbol, row)
    }
    const grossTHB = paidDividends.reduce((s, d) => s + d.gross * thbFactor(d.currency), 0)
    const taxTHB = paidDividends.reduce((s, d) => s + d.withholdingTax * thbFactor(d.currency), 0)
    const breakdown = (type: 'income' | 'expense') => {
      const rows = new Map<string | null, { amount: number; monthly: number[]; subs: Map<string | null, number> }>()
      for (const { t, root, sub, month } of counted) {
        if (t.type !== type) continue
        const row = rows.get(root) ?? { amount: 0, monthly: keys.map(() => 0), subs: new Map() }
        row.amount += t.amount
        row.monthly[month] += t.amount
        row.subs.set(sub, (row.subs.get(sub) ?? 0) + t.amount)
        rows.set(root, row)
      }
      return [...rows.entries()]
        .map(([categoryId, row]) => {
          const c = categories.find((x) => x.id === categoryId)
          return {
            categoryId: c?.id ?? null,
            name: c?.name ?? 'Uncategorized',
            icon: c?.icon ?? null,
            color: c?.color ?? null,
            amount: row.amount,
            previousAmount: prevByCat.get(`${type}:${categoryId}`) ?? 0,
            monthly: row.monthly,
            subcategories: [...row.subs.keys()].some((id) => id !== null)
              ? [...row.subs.entries()]
                  .map(([id, amount]) => ({
                    categoryId: id,
                    name: categories.find((x) => x.id === id)?.name ?? null,
                    amount,
                  }))
                  .sort((a, b) => b.amount - a.amount)
              : [],
          }
        })
        .sort((a, b) => b.amount - a.amount)
    }
    const spendingByCategory = breakdown('expense')
    const expenses = counted.filter((r) => r.t.type === 'expense').map((r) => r.t)
    const byAccount = new Map<string | null, number>()
    const byLabel = new Map<string, { labelId: string; name: string; color: string | null; amount: number; count: number }>()
    for (const t of expenses) {
      const id = accounts.some((a) => a.id === t.accountId) ? t.accountId : null
      byAccount.set(id, (byAccount.get(id) ?? 0) + t.amount)
      for (const l of t.labels) {
        const row = byLabel.get(l.id) ?? { labelId: l.id, name: l.name, color: l.color ?? null, amount: 0, count: 0 }
        row.amount += t.amount
        row.count += 1
        byLabel.set(l.id, row)
      }
    }
    // Share of each month the range covers, as the server pro-rates budgets;
    // a month still running counts whole.
    const monthShares = keys.map((month) => {
      const [y, m] = month.split('-').map(Number)
      const length = new Date(y, m, 0).getDate()
      const monthEnd = `${month}-${String(length).padStart(2, '0')}`
      const start = rangeFrom > `${month}-01` ? rangeFrom : `${month}-01`
      const end = rangeTo === todayKey || rangeTo > monthEnd ? monthEnd : rangeTo
      const days = Math.round((parseDay(end).getTime() - parseDay(start).getTime()) / 86_400_000) + 1
      return days / length
    })
    const report: Report = {
      range,
      from: rangeFrom,
      to: rangeTo,
      dataFrom: firstDay && (firstDay > rangeFrom ? firstDay : rangeFrom),
      months,
      totalIncome: months.reduce((s, m) => s + m.income, 0),
      totalExpense: months.reduce((s, m) => s + m.expense, 0),
      // Seed rows carry no rule id; the "recurring" label stands in for one.
      recurringExpense: expenses
        .filter((t) => t.recurringRuleId || t.labels.some((l) => l.id === 'recurring'))
        .reduce((s, t) => s + t.amount, 0),
      previous,
      spendingByCategory,
      incomeByCategory: breakdown('income'),
      topExpenses: [...expenses]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5)
        .map((t) => {
          const c = categories.find((x) => x.id === rootCategoryId(t.categoryId))
          return {
            id: t.id,
            date: t.date,
            amount: t.amount,
            note: t.note ?? null,
            categoryId: c?.id ?? null,
            categoryName: c?.name ?? 'Uncategorized',
            icon: c?.icon ?? null,
            color: c?.color ?? null,
            accountName: t.account?.name ?? null,
          }
        }),
      budgets: budgets
        .map((b) => {
          const c = categories.find((x) => x.id === b.categoryId)
          return {
            categoryId: b.categoryId,
            name: c?.name ?? 'Unknown',
            icon: c?.icon ?? null,
            color: c?.color ?? null,
            months: keys.length,
            limit: Math.round(b.limit * monthShares.reduce((s, v) => s + v, 0) * 100) / 100,
            spent: spendingByCategory.find((s) => s.categoryId === b.categoryId)?.amount ?? 0,
          }
        })
        .sort((a, b) => b.spent / (b.limit || 1) - a.spent / (a.limit || 1)),
      spendingByAccount: [...byAccount.entries()]
        .map(([accountId, amount]) => {
          const a = accounts.find((x) => x.id === accountId)
          return { accountId, name: a?.name ?? null, type: a?.type ?? null, amount }
        })
        .sort((a, b) => b.amount - a.amount),
      spendingByLabel: [...byLabel.values()].sort((a, b) => b.amount - a.amount),
      opening,
      unconvertedCount: 0,
      debts: debts.sort((a, b) => b.closing - a.closing),
      dividends: {
        count: paidDividends.length,
        grossTHB,
        taxTHB,
        netTHB: grossTHB - taxTHB,
        unconvertedCount: 0,
        fxRate: paidDividends.some((d) => d.currency !== 'THB') ? MOCK_USD_THB : null,
        bySymbol: [...symbols.values()].sort((a, b) => b.netTHB - a.netTHB),
      },
      goals: goals.map((g) => ({ id: g.id, name: g.name, target: g.target, saved: g.saved, deadline: g.deadline })),
    }
    return report as T
  }

  // Recurring ---------------------------------------------------------------
  if (resource === 'recurring') {
    if (param === 'run' && method === 'POST') return { created: 0 } as T
    if (method === 'GET') return { items: recurringRules.map(withNext) } as T
    const fromBody = (base: Pick<StoredRule, 'id' | 'createdAt'>): StoredRule => ({
      ...base,
      type: body?.type as StoredRule['type'],
      amount: Number(body?.amount ?? 0),
      currency: String(body?.currency ?? 'THB'),
      categoryId: String(body?.categoryId ?? ''),
      subCategoryId: (body?.subCategoryId as string) ?? null,
      accountId: (body?.accountId as string) ?? null,
      note: (body?.note as string) ?? null,
      labelIds: (body?.labelIds as string[]) ?? [],
      frequency: body?.frequency as StoredRule['frequency'],
      interval: Number(body?.interval ?? 1),
      startDate: String(body?.startDate),
      endDate: (body?.endDate as string | null) ?? null,
      timezone: String(body?.timezone ?? 'Asia/Bangkok'),
      active: body?.active !== false,
    })
    if (method === 'POST') {
      const r = fromBody({ id: id(), createdAt: now() })
      recurringRules = [...recurringRules, r]
      return withNext(r) as T
    }
    const rule = recurringRules.find((x) => x.id === param)
    if (!rule) notFound('Recurring rule')
    if (method === 'PUT') {
      const r = fromBody({ id: rule.id, createdAt: rule.createdAt })
      recurringRules = recurringRules.map((x) => (x.id === param ? r : x))
      return withNext(r) as T
    }
    if (method === 'DELETE') {
      recurringRules = recurringRules.filter((x) => x.id !== param)
      return undefined as T
    }
  }

  // Goals -------------------------------------------------------------------
  if (resource === 'goals') {
    if (method === 'GET') return { items: goals } as T
    const fromBody = (base: Goal): Goal => ({
      ...base,
      ...(body?.name !== undefined && { name: String(body.name) }),
      ...(body?.target !== undefined && { target: Number(body.target) }),
      ...(body?.saved !== undefined && { saved: Number(body.saved) }),
      ...(body?.deadline !== undefined && { deadline: (body.deadline as string | null) ?? null }),
    })
    if (method === 'POST') {
      const g = fromBody({ id: id(), name: '', target: 0, saved: 0, deadline: null, createdAt: now() })
      goals = [...goals, g]
      return g as T
    }
    const goal = goals.find((x) => x.id === param)
    if (!goal) notFound('Goal')
    if (method === 'PATCH') {
      const updated = fromBody(goal)
      goals = goals.map((x) => (x.id === param ? updated : x))
      return updated as T
    }
    if (method === 'DELETE') {
      goals = goals.filter((x) => x.id !== param)
      return undefined as T
    }
  }

  // Categories --------------------------------------------------------------
  if (resource === 'categories') {
    if (method === 'GET') return { items: categories } as T
    if (method === 'POST') {
      const c: Category = {
        id: id(),
        name: String(body?.name ?? ''),
        kind: body?.kind as Category['kind'],
        parentId: (body?.parentId as string) ?? null,
        icon: (body?.icon as string) ?? null,
        color: (body?.color as string) ?? null,
        isDefault: false,
      }
      categories = [...categories, c]
      return c as T
    }
    const cat = categories.find((x) => x.id === param)
    if (!cat) notFound('Category')
    if (cat.isDefault) throw new ApiError(403, 'Built-in categories cannot be modified')
    if (method === 'PATCH') {
      const updated: Category = {
        ...cat,
        ...(body?.name !== undefined && { name: String(body.name) }),
        ...(body?.icon !== undefined && { icon: String(body.icon) }),
        ...(body?.color !== undefined && { color: String(body.color) }),
      }
      categories = categories.map((x) => (x.id === param ? updated : x))
      return updated as T
    }
    if (method === 'DELETE') {
      categories = categories.filter((x) => x.id !== param && x.parentId !== param)
      return undefined as T
    }
  }

  // Labels ------------------------------------------------------------------
  if (resource === 'labels') {
    if (method === 'GET') return { items: labels } as T
    if (method === 'POST') {
      const l: Label = {
        id: id(),
        name: String(body?.name ?? ''),
        color: (body?.color as string) ?? null,
        isDefault: false,
      }
      labels = [...labels, l]
      return l as T
    }
    const lbl = labels.find((x) => x.id === param)
    if (!lbl) notFound('Label')
    if (lbl.isDefault) throw new ApiError(403, 'Built-in labels cannot be modified')
    if (method === 'PATCH') {
      const updated: Label = {
        ...lbl,
        ...(body?.name !== undefined && { name: String(body.name) }),
        ...(body?.color !== undefined && { color: String(body.color) }),
      }
      labels = labels.map((x) => (x.id === param ? updated : x))
      return updated as T
    }
    if (method === 'DELETE') {
      labels = labels.filter((x) => x.id !== param)
      return undefined as T
    }
  }

  // Transactions ------------------------------------------------------------
  if (resource === 'transactions') {
    if (method === 'GET') {
      const qs = new URLSearchParams(path.split('?')[1] ?? '')
      const f = (k: string) => qs.get(k)
      const rows = [...transactions]
        .sort((a, b) => b.date.localeCompare(a.date))
        .filter(
          (t) =>
            (!f('type') || t.type === f('type')) &&
            (!f('accountId') ||
              t.accountId === f('accountId') ||
              t.toAccountId === f('accountId')) &&
            (!f('categoryId') ||
              t.categoryId === f('categoryId') ||
              t.subCategoryId === f('categoryId')) &&
            (!f('labelId') || t.labels.some((l) => l.id === f('labelId'))) &&
            (!f('currency') || t.currency === f('currency')) &&
            (!f('from') || t.date >= new Date(f('from')!).toISOString()) &&
            (!f('to') || t.date < new Date(f('to')!).toISOString()) &&
            (!f('q') || (t.note ?? '').toLowerCase().includes(f('q')!.toLowerCase())),
        )
      const limit = Number(f('limit') ?? 50)
      const start = f('cursor') ? rows.findIndex((t) => t.id === f('cursor')) + 1 : 0
      const items = rows.slice(start, start + limit)
      return {
        items,
        nextCursor: start + limit < rows.length ? items[items.length - 1].id : null,
      } as T
    }
    const buildTx = (base: Partial<Transaction>, b: Body = body): Transaction => {
      const transfer = b?.type === 'transfer'
      const catId = transfer ? null : ((b?.categoryId as string) ?? null)
      const subId = transfer ? null : ((b?.subCategoryId as string) ?? null)
      const accId = (b?.accountId as string) ?? null
      const toId = transfer ? ((b?.toAccountId as string) ?? null) : null
      if (transfer && ((!accId && !toId) || accId === toId)) {
        throw new ApiError(400, 'A transfer needs one account, or two different ones')
      }
      const labelIds = (b?.labelIds as string[]) ?? []
      return {
        id: base.id ?? id(),
        type: b?.type as Transaction['type'],
        amount: Number(b?.amount ?? 0),
        currency: String(b?.currency ?? 'THB'),
        categoryId: catId,
        subCategoryId: subId,
        category: txCategory(catId),
        subCategory: txCategory(subId),
        accountId: accId,
        account: txAccount(accId),
        toAccountId: toId,
        toAccount: txAccount(toId),
        note: (b?.note as string) ?? null,
        date: String(b?.date ?? now()),
        timezone: (b?.timezone as string) ?? null,
        createdAt: base.createdAt ?? now(),
        labels: labelIds
          .map((lid) => labels.find((x) => x.id === lid))
          .filter((l): l is Label => Boolean(l))
          .map((l) => ({ id: l.id, name: l.name, color: l.color })),
      }
    }
    if (method === 'POST' && param === 'delete') {
      const ids = new Set((body?.ids as string[]) ?? [])
      const before = transactions.length
      transactions = transactions.filter((x) => !ids.has(x.id))
      return { deleted: before - transactions.length } as T
    }
    if (method === 'POST' && param === 'import') {
      const items = (body?.items as Body[]) ?? []
      const created = items.map((item) => buildTx({}, item))
      transactions = [...transactions, ...created]
      return { imported: created.length } as T
    }
    if (method === 'POST') {
      const t = buildTx({})
      transactions = [...transactions, t]
      return t as T
    }
    const existing = transactions.find((x) => x.id === param)
    if (!existing) notFound('Transaction')
    if (method === 'PUT') {
      const t = buildTx({ id: existing.id, createdAt: existing.createdAt })
      transactions = transactions.map((x) => (x.id === param ? t : x))
      return t as T
    }
    if (method === 'DELETE') {
      transactions = transactions.filter((x) => x.id !== param)
      return undefined as T
    }
  }

  throw new ApiError(404, `No mock handler for ${method} ${path}`)
}
