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

export async function getReport(range: ReportRange): Promise<Report> {
  const params = new URLSearchParams({ range, timezone: browserTimezone() })
  return apiFetch<Report>(`/reports/summary?${params}`, {
    token: getAccessToken() ?? undefined,
  })
}

/** Quote a CSV field when it contains a comma, quote or line break. */
function csvField(value: string | number): string {
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** The report as CSV: a monthly table, then spending and income by category. */
export function reportToCsv(report: Report): string {
  const rows: (string | number)[][] = [
    [t('Month'), t('Income (THB)'), t('Expense (THB)'), t('Net (THB)'), t('Net worth (THB)')],
    ...report.months.map((m) => [m.month, m.income, m.expense, m.income - m.expense, m.netWorth]),
    [],
    [t('Category'), t('Spent (THB)')],
    ...report.spendingByCategory.map((c) => [c.name, c.amount]),
    [],
    [t('Category'), t('Earned (THB)')],
    ...report.incomeByCategory.map((c) => [c.name, c.amount]),
  ]
  return rows.map((row) => row.map(csvField).join(',')).join('\n')
}
