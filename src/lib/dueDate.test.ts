import { describe, expect, it } from 'vitest'
import { billingStart, daysUntilDue, nextDueDate, previousDueDate, toDateKey } from './dueDate'

const due = (day: number, today: Date) => toDateKey(nextDueDate(day, today))

describe('nextDueDate', () => {
  it('uses this month while the day is still ahead, today included', () => {
    expect(due(15, new Date(2026, 11, 5))).toBe('2026-12-15')
    expect(due(5, new Date(2026, 11, 5, 21, 30))).toBe('2026-12-05')
  })

  it('moves to next month once the day has passed, across the year end', () => {
    expect(due(3, new Date(2026, 11, 5))).toBe('2027-01-03')
  })

  it('clamps a day past the end of a short month to its last day', () => {
    expect(due(31, new Date(2027, 1, 10))).toBe('2027-02-28')
    expect(due(31, new Date(2026, 3, 1))).toBe('2026-04-30')
    // 30 Apr has passed on 1 May, so the next one is 31 May.
    expect(due(30, new Date(2026, 4, 1))).toBe('2026-05-30')
  })
})

describe('daysUntilDue', () => {
  it('counts whole calendar days', () => {
    expect(daysUntilDue(5, new Date(2026, 11, 5, 23, 59))).toBe(0)
    expect(daysUntilDue(7, new Date(2026, 11, 5))).toBe(2)
    expect(daysUntilDue(1, new Date(2026, 11, 31))).toBe(1)
  })
})

describe('previousDueDate', () => {
  it('is the last due date before today, not today', () => {
    expect(toDateKey(previousDueDate(15, new Date(2026, 11, 20)))).toBe('2026-12-15')
    expect(toDateKey(previousDueDate(15, new Date(2026, 11, 15)))).toBe('2026-11-15')
    expect(toDateKey(previousDueDate(31, new Date(2027, 2, 1)))).toBe('2027-02-28')
  })
})

describe('billingStart', () => {
  const start = (due: Date, dueDay: number, statementDay?: number) =>
    toDateKey(billingStart(due, dueDay, statementDay))

  it('starts the day after the statement that bills the payment', () => {
    // Statement closes 25 Nov, due 15 Dec.
    expect(start(new Date(2026, 11, 15), 15, 25)).toBe('2026-11-26')
    // Statement closes 5 Dec, due 25 Dec.
    expect(start(new Date(2026, 11, 25), 25, 5)).toBe('2026-12-06')
  })

  it('starts the day after the previous due date without a statement day', () => {
    expect(start(new Date(2027, 0, 3), 3)).toBe('2026-12-04')
  })
})
