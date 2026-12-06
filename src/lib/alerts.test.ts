import { describe, expect, it } from 'vitest'
import type { Account } from './accounts'
import { buildAlerts } from './alerts'
import type { Budget } from './budgets'
import type { Goal } from './goals'
import type { RecurringRule } from './recurring'

const today = new Date(2026, 10, 22) // 22 Nov 2026: 9 days left in the month

const budget = (id: string, spent: number, limit = 10_000): Budget => ({
  id,
  categoryId: id,
  category: { id, name: id[0].toUpperCase() + id.slice(1), icon: null, color: null },
  limit,
  spent,
})

const rule = (over: Partial<RecurringRule>): RecurringRule => ({
  id: 'r1',
  type: 'expense',
  amount: 419,
  currency: 'THB',
  categoryId: 'bills',
  subCategoryId: null,
  category: { id: 'bills', name: 'Bills', kind: 'expense', icon: null, color: null },
  subCategory: null,
  accountId: null,
  account: null,
  note: 'Netflix',
  labelIds: [],
  frequency: 'monthly',
  interval: 1,
  startDate: '2026-01-23',
  endDate: null,
  timezone: 'Asia/Bangkok',
  active: true,
  nextDate: '2026-11-23',
  createdAt: '',
  ...over,
})

const goal = (over: Partial<Goal>): Goal => ({
  id: 'g1',
  name: 'MacBook',
  target: 75_000,
  saved: 71_000,
  deadline: '2026-12-04',
  createdAt: '',
  ...over,
})

const debt = (over: Partial<Account>): Account => ({
  id: 'd1',
  name: 'KBank Card',
  institution: null,
  type: 'debt',
  currency: 'THB',
  balance: 0,
  currentBalance: 32_500,
  minPayment: 3_250,
  debtKind: 'credit_card',
  dueDay: 23,
  createdAt: '',
  ...over,
})

describe('buildAlerts', () => {
  it('flags budgets over the limit and from 80% up', () => {
    const alerts = buildAlerts(
      { budgets: [budget('food', 12_500), budget('transport', 8_500), budget('fun', 7_900)] },
      today,
    )
    expect(alerts.map((a) => [a.tone, a.title, a.detail])).toEqual([
      ['danger', 'Food is over budget', '฿12,500 of ฿10,000 · ฿2,500 over'],
      ['warn', 'Transport at 85% of budget', '฿1,500 left for 9 days'],
    ])
  })

  it('announces recurring entries in the next three days only', () => {
    const alerts = buildAlerts(
      {
        recurring: [
          rule({}),
          rule({ id: 'r2', type: 'income', note: 'Salary', amount: 60_000, nextDate: '2026-11-25' }),
          rule({ id: 'r3', note: 'Rent', nextDate: '2026-12-01' }),
          rule({ id: 'r4', note: 'Gym', nextDate: null }),
        ],
      },
      today,
    )
    expect(alerts.map((a) => [a.title, a.detail])).toEqual([
      ['Netflix due tomorrow', '−฿419'],
      ['Salary arrives in 3 days', '+฿60,000'],
    ])
  })

  it('flags close and missed goal deadlines, not reached or distant ones', () => {
    const alerts = buildAlerts(
      {
        goals: [
          goal({}),
          goal({ id: 'g2', name: 'Trip', deadline: '2026-11-01' }),
          goal({ id: 'g3', name: 'Done', saved: 75_000 }),
          goal({ id: 'g4', name: 'Later', deadline: '2027-06-01' }),
        ],
      },
      today,
    )
    expect(alerts.map((a) => [a.tone, a.title])).toEqual([
      ['warn', 'Trip is past its deadline'],
      ['info', 'MacBook due in 12 days'],
    ])
  })

  it('puts the most urgent alerts first', () => {
    const alerts = buildAlerts(
      { recurring: [rule({})], budgets: [budget('food', 9_000), budget('bills', 20_000)] },
      today,
    )
    expect(alerts.map((a) => a.tone)).toEqual(['danger', 'warn', 'info'])
  })

  it('reminds about debt payments due in the next five days, every month', () => {
    const alerts = buildAlerts(
      {
        debts: [
          debt({}),
          debt({ id: 'd2', name: 'Car loan', dueDay: 27, minPayment: null, debtKind: 'loan' }),
          debt({ id: 'd3', name: 'Paid card', currentBalance: 0 }),
          debt({ id: 'd4', name: 'Later', dueDay: 28 }),
          debt({ id: 'd5', name: 'No due day', dueDay: null }),
        ],
      },
      today,
    )
    expect(alerts.map((a) => [a.tone, a.title, a.detail, a.to])).toEqual([
      ['warn', 'KBank Card payment due tomorrow', '฿32,500 owed · minimum ฿3,250', '/debts'],
      ['info', 'Car loan payment due in 5 days', '฿32,500 owed', '/debts'],
    ])
    // Next month the same card comes up again.
    const december = buildAlerts({ debts: [debt({})] }, new Date(2026, 11, 20))
    expect(december.map((a) => a.title)).toEqual(['KBank Card payment due in 3 days'])
  })

  it('wraps a due day into next month and caps the minimum at what is owed', () => {
    const alerts = buildAlerts(
      { debts: [debt({ dueDay: 2, currentBalance: 1_000 })] },
      new Date(2026, 10, 29),
    )
    expect(alerts.map((a) => [a.title, a.detail])).toEqual([
      ['KBank Card payment due in 3 days', '฿1,000 owed · minimum ฿1,000'],
    ])
  })

  it('keeps warning for a week after an unpaid due date', () => {
    // Due 15 Nov; today is 22 Nov.
    const alerts = buildAlerts({ debts: [debt({ dueDay: 15 }), debt({ id: 'd2', name: 'Loan', dueDay: 21 })] }, today)
    expect(alerts.map((a) => [a.tone, a.title])).toEqual([
      ['danger', 'KBank Card payment is 7 days overdue'],
      ['danger', 'Loan payment was due yesterday'],
    ])
    expect(buildAlerts({ debts: [debt({ dueDay: 14 })] }, today)).toEqual([])
  })

  it('skips a bill once a payment came in after its statement', () => {
    // Statement closes the 1st, due the 23rd (tomorrow).
    const card = (lastPaymentAt: string) => debt({ statementDay: 1, lastPaymentAt })
    expect(buildAlerts({ debts: [card('2026-11-10T03:00:00.000Z')] }, today)).toEqual([])
    // Paid before this statement closed: that was last month's bill.
    expect(buildAlerts({ debts: [card('2026-10-30T03:00:00.000Z')] }, today)).toHaveLength(1)
    // Loans ignore the statement day: the bill due 15 Nov counts payments from
    // 16 Oct, the day after the previous due date, so a late one clears it too.
    const loan = (lastPaymentAt: string) =>
      debt({ debtKind: 'loan', dueDay: 15, statementDay: 1, lastPaymentAt })
    expect(buildAlerts({ debts: [loan('2026-11-18T03:00:00.000Z')] }, today)).toEqual([])
    expect(buildAlerts({ debts: [loan('2026-10-20T03:00:00.000Z')] }, today)).toEqual([])
    expect(buildAlerts({ debts: [loan('2026-10-10T03:00:00.000Z')] }, today)).toHaveLength(1)
  })

  it('formats other currencies', () => {
    const [alert] = buildAlerts(
      { debts: [debt({ currency: 'USD', currentBalance: 1234.5678, minPayment: 50 })] },
      today,
    )
    expect(alert.detail).toBe('$1,234.57 owed · minimum $50.00')
  })
})
