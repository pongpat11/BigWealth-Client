import { describe, expect, it } from 'vitest'
import { daysUntilDue, nextDueDate, toDateKey } from './dueDate'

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
