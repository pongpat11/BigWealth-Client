// Monthly due dates for debts: a day of the month (1-31) such as a credit
// card's payment day. A day past the end of a short month means its last day
// (a card due on the 31st is due on 30 Apr and 28 Feb).

/** Midnight (local) of `date`. */
function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** The given day in the month `offset` months after `from`'s, clamped. */
function dayInMonth(from: Date, offset: number, day: number): Date {
  const last = new Date(from.getFullYear(), from.getMonth() + offset + 1, 0).getDate()
  return new Date(from.getFullYear(), from.getMonth() + offset, Math.min(day, last))
}

/** The next date, today or later, that falls on `day` of a month. */
export function nextDueDate(day: number, today: Date = new Date()): Date {
  const start = startOfDay(today)
  const thisMonth = dayInMonth(start, 0, day)
  return thisMonth >= start ? thisMonth : dayInMonth(start, 1, day)
}

/** Whole days from today to the next due date (0 = due today). */
export function daysUntilDue(day: number, today: Date = new Date()): number {
  const start = startOfDay(today)
  return Math.round((nextDueDate(day, today).getTime() - start.getTime()) / 86_400_000)
}

/** 'YYYY-MM-DD' of a local date, for formatDate(). */
export function toDateKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}
