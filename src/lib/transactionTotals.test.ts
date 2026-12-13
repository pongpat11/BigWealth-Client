import { describe, expect, it } from 'vitest'
import type { Transaction } from '@/lib/transactions'
import { formatSignedMoney, signedAmount, totalsByCurrency } from './transactionTotals'

const tx = (over: Partial<Transaction>): Transaction =>
  ({
    id: 'x',
    type: 'expense',
    amount: 100,
    currency: 'THB',
    accountId: 'a',
    toAccountId: null,
    labels: [],
    date: '2026-12-13T05:00:00.000Z',
    ...over,
  }) as Transaction

describe('signedAmount', () => {
  it('adds income and takes expenses', () => {
    expect(signedAmount(tx({ type: 'income', amount: 50 }))).toBe(50)
    expect(signedAmount(tx({ type: 'expense', amount: 50 }))).toBe(-50)
  })

  it('counts a transfer only from one of its accounts', () => {
    const move = tx({ type: 'transfer', amount: 500, accountId: 'a', toAccountId: 'b' })
    expect(signedAmount(move)).toBe(0)
    expect(signedAmount(move, 'a')).toBe(-500)
    expect(signedAmount(move, 'b')).toBe(500)
    expect(signedAmount(move, 'c')).toBe(0)
  })
})

describe('totalsByCurrency', () => {
  it('splits money in and out per currency, THB first, skipping transfers', () => {
    const totals = totalsByCurrency([
      tx({ currency: 'USD', amount: 12.99 }),
      tx({ type: 'income', amount: 2160 }),
      tx({ amount: 185 }),
      tx({ type: 'transfer', amount: 5000, toAccountId: 'b' }),
    ])
    expect(totals).toEqual([
      { currency: 'THB', inflow: 2160, outflow: 185, net: 1975 },
      { currency: 'USD', inflow: 0, outflow: 12.99, net: -12.99 },
    ])
  })

  it('is empty when only transfers moved', () => {
    expect(totalsByCurrency([tx({ type: 'transfer', toAccountId: 'b' })])).toEqual([])
  })
})

describe('formatSignedMoney', () => {
  it('uses a real minus and no sign for zero', () => {
    expect(formatSignedMoney(-12.99, 'USD')).toBe('−$12.99')
    expect(formatSignedMoney(1975, 'THB')).toMatch(/^\+฿1,975$/)
    expect(formatSignedMoney(0, 'USD')).toBe('$0')
  })
})
