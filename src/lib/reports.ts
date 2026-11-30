import { t } from '@/lib/i18n'
// Reports API client — trends over a range of whole calendar months.
import { apiFetch } from './api'
import { getAccessToken } from './auth'
import { browserTimezone } from './format'

export const REPORT_RANGES = ['1M', '3M', 'YTD', '1Y'] as const
export type ReportRange = (typeof REPORT_RANGES)[number]

export interface ReportMonth {
  month: string // 'YYYY-MM'
  income: number
  expense: number
  /** Month-end net worth, reconstructed from account transactions. */
  netWorth: number
}

export interface ReportCategory {
  categoryId: string | null
  name: string
  icon: string | null
  color: string | null
  amount: number
  /** Same category over the comparison period. */
  previousAmount: number
}

export interface ReportTransaction {
  id: string
  date: string // ISO instant
  amount: number
  note: string | null
  categoryId: string | null
  categoryName: string
  icon: string | null
  color: string | null
  accountName: string | null
}

export interface Report {
  range: ReportRange
  /** First day of the range and today, as local 'YYYY-MM-DD'. */
  from: string
  to: string
  /** When records begin within the range (null: none yet), for averages. */
  dataFrom: string | null
  months: ReportMonth[] // oldest first
  totalIncome: number
  totalExpense: number
  /**
   * The same stretch one period earlier, cut at the same day (1M/3M step back
   * by their length, YTD and 1Y by a year).
   */
  previous: { from: string; to: string; totalIncome: number; totalExpense: number }
  spendingByCategory: ReportCategory[] // largest first
  incomeByCategory: ReportCategory[] // largest first
  topExpenses: ReportTransaction[] // largest first
}

/** Days from `from` to `to`, both counted. */
export function daysInPeriod(from: string, to: string): number {
  const day = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
  return Math.max(1, Math.round((day(to) - day(from)) / 86_400_000) + 1)
}

/** Percent change from `previous` to `current`; null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null
}

/** The fields a server from before the period comparison already sent. */
type BaseReport = Pick<Report, 'range' | 'months' | 'totalIncome' | 'totalExpense'> & {
  spendingByCategory: (Omit<ReportCategory, 'previousAmount'> & { previousAmount?: number })[]
}

function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Fill in what an older server leaves out, so the page still renders (without
 * comparisons) if the client is deployed first.
 */
export function normalizeReport(data: BaseReport & Omit<Partial<Report>, 'spendingByCategory'>): Report {
  const from = data.from ?? `${data.months[0]?.month ?? localDateKey(new Date()).slice(0, 7)}-01`
  const to = data.to ?? localDateKey(new Date())
  return {
    ...data,
    from,
    to,
    dataFrom: data.dataFrom === undefined ? from : data.dataFrom,
    previous: data.previous ?? { from, to: from, totalIncome: 0, totalExpense: 0 },
    spendingByCategory: data.spendingByCategory.map((c) => ({
      ...c,
      previousAmount: c.previousAmount ?? 0,
    })),
    incomeByCategory: data.incomeByCategory ?? [],
    topExpenses: data.topExpenses ?? [],
  }
}

export async function getReport(range: ReportRange): Promise<Report> {
  const params = new URLSearchParams({ range, timezone: browserTimezone() })
  const data = await apiFetch<Parameters<typeof normalizeReport>[0]>(`/reports/summary?${params}`, {
    token: getAccessToken() ?? undefined,
  })
  return normalizeReport(data)
}

/** Quote a CSV field when it contains a comma, quote or line break. */
function csvField(value: string | number): string {
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Category name, with "no category" in the UI language. */
export function reportCategoryName(c: { categoryId: string | null; name: string }): string {
  return c.categoryId ? c.name : t('Uncategorized')
}

/** The report as CSV: a monthly table, then spending and income by category. */
export function reportToCsv(report: Report): string {
  const rows: (string | number)[][] = [
    [t('Month'), t('Income (THB)'), t('Expense (THB)'), t('Net (THB)'), t('Net worth (THB)')],
    ...report.months.map((m) => [m.month, m.income, m.expense, m.income - m.expense, m.netWorth]),
    [],
    [t('Category'), t('Spent (THB)')],
    ...report.spendingByCategory.map((c) => [reportCategoryName(c), c.amount]),
    [],
    [t('Category'), t('Earned (THB)')],
    ...report.incomeByCategory.map((c) => [reportCategoryName(c), c.amount]),
  ]
  return rows.map((row) => row.map(csvField).join(',')).join('\n')
}
