import { describe, expect, it } from 'vitest'
import type { ReportCategory } from './reports'
import {
  byCalendarMonth,
  changeDrivers,
  compareCategories,
  cumulative,
  projectYear,
  sortCategories,
  yearCompareToCsv,
  yearRanges,
} from './yearCompare'

const cat = (
  id: string | null,
  amount: number,
  monthly: number[],
  subcategories: ReportCategory['subcategories'] = [],
): ReportCategory => ({
  categoryId: id,
  name: id ?? 'Uncategorized',
  icon: null,
  color: null,
  amount,
  previousAmount: 0,
  monthly,
  subcategories,
})

describe('yearRanges', () => {
  it('cuts both years at today when comparing the same period', () => {
    expect(yearRanges(2026, 2025, 'same', '2026-12-06')).toEqual({
      current: { from: '2026-01-01', to: '2026-12-06' },
      previous: { from: '2025-01-01', to: '2025-12-06' },
      cut: '12-06',
    })
  })

  it('takes whole years for "full", and for two past years', () => {
    expect(yearRanges(2026, 2025, 'full', '2026-12-06').previous.to).toBe('2025-12-31')
    expect(yearRanges(2024, 2023, 'same', '2026-12-06')).toMatchObject({
      current: { to: '2024-12-31' },
      previous: { to: '2023-12-31' },
      cut: null,
    })
  })

  it('uses 28 Feb for 29 Feb in a common year', () => {
    expect(yearRanges(2028, 2027, 'same', '2028-02-29').previous.to).toBe('2027-02-28')
  })
})

describe('byCalendarMonth / cumulative', () => {
  it('places months by their calendar month and leaves the rest null', () => {
    const report = { months: [{ month: '2026-01' }, { month: '2026-02' }] } as never
    const months = byCalendarMonth(report, [10, 20])
    expect(months.slice(0, 3)).toEqual([10, 20, null])
    expect(cumulative(months).slice(0, 3)).toEqual([10, 30, null])
  })
})

describe('compareCategories', () => {
  const a = {
    months: [{ month: '2026-01' }, { month: '2026-02' }] as never,
    rows: [
      cat('food', 300, [100, 200], [
        { categoryId: 'groceries', name: 'Groceries', amount: 200 },
        { categoryId: null, name: null, amount: 100 },
      ]),
      cat('travel', 50, [0, 50]),
    ],
  }
  const b = {
    months: [{ month: '2025-01' }, { month: '2025-02' }] as never,
    rows: [
      cat('food', 200, [100, 100], [{ categoryId: 'restaurants', name: 'Restaurants', amount: 200 }]),
      cat('gym', 90, [45, 45]),
    ],
  }
  const rows = compareCategories(a, b)

  it('matches categories across years, including ones in only one', () => {
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]))
    expect(byKey.food).toMatchObject({ current: 300, previous: 200, change: 100, pct: 50 })
    expect(byKey.travel).toMatchObject({ current: 50, previous: 0, pct: null })
    expect(byKey.gym).toMatchObject({ current: 0, previous: 90, change: -90, pct: -100 })
    expect(byKey.gym.monthlyCurrent.slice(0, 2)).toEqual([0, 0])
  })

  it('matches sub-categories too', () => {
    const food = rows.find((r) => r.key === 'food')!
    expect(food.subcategories.map((s) => [s.key, s.current, s.previous])).toEqual([
      ['groceries', 200, 0],
      ['none', 100, 0],
      ['restaurants', 0, 200],
    ])
  })

  it('finds what moved the total, and sorts by change', () => {
    const d = changeDrivers(rows)
    expect(d.up.map((r) => r.key)).toEqual(['food', 'travel'])
    expect(d.down.map((r) => r.key)).toEqual(['gym'])
    expect(d.added.map((r) => r.key)).toEqual(['travel'])
    expect(d.dropped.map((r) => r.key)).toEqual(['gym'])
    expect(sortCategories(rows, 'down')[0].key).toBe('gym')
    expect(sortCategories(rows, 'amount').map((r) => r.key)).toEqual(['food', 'travel', 'gym'])
  })

  it('exports rows and sub-categories as CSV', () => {
    const csv = yearCompareToCsv(rows, { current: '2026', previous: '2025' }).split('\n')
    expect(csv[0]).toBe('Category,2026,2025,Change (THB),Change (%)')
    expect(csv[1]).toBe('food,300,200,100,50%')
    expect(csv[2]).toBe('food › Groceries,200,0,200,')
  })
})

describe('projectYear', () => {
  it('extends the pace so far to the whole year', () => {
    // 1 Jan – 30 Jun 2026 is 181 days; 184 remain.
    const range = { from: '2026-01-01', to: '2026-06-30', dataFrom: '2026-01-01' }
    expect(projectYear(181_000, range, '2026-06-30')).toBeCloseTo(365_000)
  })

  it('paces from when records begin', () => {
    // Records from 1 Jul: 1 Jul – 29 Sep is 91 days; 93 remain.
    const range = { from: '2026-01-01', to: '2026-09-29', dataFrom: '2026-07-01' }
    expect(projectYear(91_000, range, '2026-09-29')).toBeCloseTo(91_000 + 93_000)
  })

  it('says nothing for a past year, a whole year or a few days', () => {
    // 2024 cut at today's date is over: nothing left to project.
    expect(projectYear(1000, { from: '2024-01-01', to: '2024-12-06', dataFrom: null }, '2026-12-06')).toBeNull()
    expect(projectYear(1000, { from: '2025-01-01', to: '2025-12-31', dataFrom: null }, '2026-12-06')).toBeNull()
    expect(projectYear(1000, { from: '2026-01-01', to: '2026-01-10', dataFrom: null }, '2026-01-10')).toBeNull()
  })
})
