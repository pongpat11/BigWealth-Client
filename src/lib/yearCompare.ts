// Year-over-year comparison for the Reports page: two calendar years (or the
// same stretch of each) side by side, by category and by month. Built from two
// ordinary custom-range reports, so the server needs nothing new.
import { getLanguage, t } from './i18n'
import {
  daysInPeriod,
  percentChange,
  reportCategoryName,
  type DateRange,
  type Report,
  type ReportCategory,
} from './reports'

/** 'same': both years cut at today's date; 'full': whole calendar years. */
export type YearBasis = 'same' | 'full'
export type FlowType = 'expense' | 'income'

/** How many past years the pickers offer. */
export const YEAR_CHOICES = 10

/** Days before a year's pace is worth projecting from. */
const MIN_PROJECTION_DAYS = 28

/** 2026, or 2569 (Buddhist era) in Thai, as the rest of the app shows dates. */
export function yearLabel(year: number): string {
  return String(getLanguage() === 'th' ? year + 543 : year)
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/**
 * The dates to report on for each year. With 'same', and when one of the years
 * is still running, both stop at today's month and day (28 Feb standing in for
 * 29 Feb in a common year), so a part year isn't set against a whole one.
 */
export function yearRanges(
  year: number,
  vs: number,
  basis: YearBasis,
  today: string,
): { current: DateRange; previous: DateRange; cut: string | null } {
  const thisYear = +today.slice(0, 4)
  const cut = basis === 'same' && (year === thisYear || vs === thisYear) ? today.slice(5) : null
  const range = (y: number): DateRange => {
    const end = cut === '02-29' && !isLeap(y) ? '02-28' : (cut ?? '12-31')
    return { from: `${y}-01-01`, to: `${y}-${end}` }
  }
  return { current: range(year), previous: range(vs), cut }
}

/** A report's per-month figures laid out Jan…Dec; null for months it doesn't reach. */
export function byCalendarMonth(
  report: Pick<Report, 'months'>,
  values: number[],
): (number | null)[] {
  const out: (number | null)[] = Array(12).fill(null)
  report.months.forEach((m, i) => {
    out[+m.month.slice(5, 7) - 1] = values[i] ?? 0
  })
  return out
}

/** Running totals; stays null where the months do. */
export function cumulative(values: (number | null)[]): (number | null)[] {
  let sum = 0
  return values.map((v) => (v === null ? null : (sum += v)))
}

export interface SubcategoryDelta {
  key: string
  categoryId: string | null
  name: string | null
  current: number
  previous: number
}

export interface CategoryDelta {
  key: string
  categoryId: string | null
  name: string
  icon: string | null
  color: string | null
  current: number
  previous: number
  /** current − previous. */
  change: number
  /** null when there was nothing the year before. */
  pct: number | null
  monthlyCurrent: (number | null)[]
  monthlyPrevious: (number | null)[]
  /** Largest first; empty when neither year used sub-categories. */
  subcategories: SubcategoryDelta[]
}

/** Every category used in either year, matched by id, with both years' amounts. */
export function compareCategories(
  current: Pick<Report, 'months'> & { rows: ReportCategory[] },
  previous: Pick<Report, 'months'> & { rows: ReportCategory[] },
): CategoryDelta[] {
  const keyOf = (id: string | null) => id ?? 'none'
  const keys = [...new Set([...current.rows, ...previous.rows].map((c) => keyOf(c.categoryId)))]
  return keys.map((key) => {
    const a = current.rows.find((c) => keyOf(c.categoryId) === key)
    const b = previous.rows.find((c) => keyOf(c.categoryId) === key)
    const base = (a ?? b)!
    const amountA = a?.amount ?? 0
    const amountB = b?.amount ?? 0
    const subKeys = [
      ...new Set([...(a?.subcategories ?? []), ...(b?.subcategories ?? [])].map((s) => keyOf(s.categoryId))),
    ]
    const subcategories = subKeys
      .map((sk) => {
        const sa = a?.subcategories.find((s) => keyOf(s.categoryId) === sk)
        const sb = b?.subcategories.find((s) => keyOf(s.categoryId) === sk)
        return {
          key: sk,
          categoryId: (sa ?? sb)!.categoryId,
          name: sa?.name ?? sb?.name ?? null,
          current: sa?.amount ?? 0,
          previous: sb?.amount ?? 0,
        }
      })
      .sort((x, y) => y.current - x.current || y.previous - x.previous)
    return {
      key,
      categoryId: base.categoryId,
      name: reportCategoryName(base),
      icon: a?.icon ?? b?.icon ?? null,
      color: a?.color ?? b?.color ?? null,
      current: amountA,
      previous: amountB,
      change: amountA - amountB,
      pct: percentChange(amountA, amountB),
      monthlyCurrent: a ? byCalendarMonth(current, a.monthly) : byCalendarMonth(current, []),
      monthlyPrevious: b ? byCalendarMonth(previous, b.monthly) : byCalendarMonth(previous, []),
      // A lone "no sub-category" row says nothing worth opening.
      subcategories: subcategories.some((s) => s.categoryId !== null) ? subcategories : [],
    }
  })
}

export type CategorySort = 'amount' | 'up' | 'down'

export function sortCategories(rows: CategoryDelta[], sort: CategorySort): CategoryDelta[] {
  const sorted = [...rows]
  if (sort === 'up') sorted.sort((x, y) => y.change - x.change)
  else if (sort === 'down') sorted.sort((x, y) => x.change - y.change)
  else sorted.sort((x, y) => y.current - x.current || y.previous - x.previous)
  return sorted
}

/** What moved the total most: the largest rises and falls, by baht. */
export function changeDrivers(rows: CategoryDelta[], count = 3) {
  return {
    up: rows.filter((r) => r.change > 0).sort((x, y) => y.change - x.change).slice(0, count),
    down: rows.filter((r) => r.change < 0).sort((x, y) => x.change - y.change).slice(0, count),
    /** Used this year, not the one compared with. */
    added: rows.filter((r) => r.previous === 0 && r.current > 0).sort((x, y) => y.current - x.current),
    /** Used the year compared with, not this one. */
    dropped: rows.filter((r) => r.current === 0 && r.previous > 0).sort((x, y) => y.previous - x.previous),
  }
}

/**
 * The whole year at the pace so far, or null unless the range is this year up
 * to today (a finished year, or one cut at today's date in the past, has
 * nothing left to project) or the records are too new to say. The pace runs
 * from when records begin, so a year whose records start late isn't diluted
 * by the empty months before them.
 */
export function projectYear(
  total: number,
  range: DateRange & { dataFrom: string | null },
  today: string,
): number | null {
  const year = +range.from.slice(0, 4)
  if (range.to !== today || +today.slice(0, 4) !== year || today === `${year}-12-31`) return null
  const start = range.dataFrom && range.dataFrom > range.from ? range.dataFrom : range.from
  const elapsed = daysInPeriod(start, range.to)
  if (elapsed < MIN_PROJECTION_DAYS) return null
  const remaining = daysInPeriod(range.to, `${year}-12-31`) - 1
  return total + (total / elapsed) * remaining
}

/** Quote a CSV field when it contains a comma, quote or line break. */
function csvField(value: string | number): string {
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** The category comparison as CSV, sub-categories under their parent. */
export function yearCompareToCsv(
  rows: CategoryDelta[],
  labels: { current: string; previous: string },
): string {
  const pct = (p: number | null) => (p === null ? '' : `${Math.round(p)}%`)
  const lines: (string | number)[][] = [
    [t('Category'), labels.current, labels.previous, t('Change (THB)'), t('Change (%)')],
  ]
  for (const r of rows) {
    lines.push([r.name, r.current, r.previous, r.change, pct(r.pct)])
    for (const s of r.subcategories) {
      lines.push([
        `${r.name} › ${s.name ?? t('No sub-category')}`,
        s.current,
        s.previous,
        s.current - s.previous,
        pct(percentChange(s.current, s.previous)),
      ])
    }
  }
  return lines.map((row) => row.map(csvField).join(',')).join('\n')
}
