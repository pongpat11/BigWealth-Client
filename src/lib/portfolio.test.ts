import { describe, expect, it } from 'vitest'
import { groupByAccount, holdingGain, isHeld, roundPercents, sortHoldings, type Holding } from './portfolio'

const h = (symbol: string, valueTHB: number | null, gainPct: number | null): Holding => ({
  id: symbol,
  symbol,
  name: null,
  assetClass: 'set',
  currency: 'THB',
  quantity: 1,
  avgCost: 1,
  price: 1,
  priceUpdatedAt: '2026-11-20T00:00:00.000Z',
  marketValue: valueTHB ?? 1,
  costBasis: 1,
  marketValueTHB: valueTHB,
  costBasisTHB: valueTHB,
  gainPct,
})

const rows = [h('PTT', 190_000, 10.9), h('CPALL', 234_000, -5.6), h('AOT', null, null), h('ADVANC', 50_000, 22)]
const symbols = (list: Holding[]) => list.map((x) => x.symbol)

describe('sortHoldings', () => {
  it('puts the largest THB value first, unconverted last', () => {
    expect(symbols(sortHoldings(rows, 'value'))).toEqual(['CPALL', 'PTT', 'ADVANC', 'AOT'])
  })

  it('ranks same-currency holdings by their own value when there is no rate', () => {
    const usd = (symbol: string, value: number): Holding => ({
      ...h(symbol, null, 1),
      currency: 'USD',
      marketValue: value,
    })
    expect(symbols(sortHoldings([usd('SMALL', 100), usd('VOO', 6000)], 'value'))).toEqual([
      'VOO',
      'SMALL',
    ])
  })

  it('puts the best return first, unknown last', () => {
    expect(symbols(sortHoldings(rows, 'gain'))).toEqual(['ADVANC', 'PTT', 'CPALL', 'AOT'])
  })

  it('sorts by symbol', () => {
    expect(symbols(sortHoldings(rows, 'symbol'))).toEqual(['ADVANC', 'AOT', 'CPALL', 'PTT'])
  })

  it('does not change the input', () => {
    sortHoldings(rows, 'symbol')
    expect(symbols(rows)).toEqual(['PTT', 'CPALL', 'AOT', 'ADVANC'])
  })
})

describe('roundPercents', () => {
  it('adds up to exactly 100', () => {
    expect(roundPercents([1, 1, 1])).toEqual([34, 33, 33])
    expect(roundPercents([50.5, 30.3, 19.2])).toEqual([51, 30, 19])
    expect(roundPercents([985, 10, 5])).toEqual([99, 1, 0])
  })

  it('leaves all zeros at zero', () => {
    expect(roundPercents([0, 0])).toEqual([0, 0])
    expect(roundPercents([])).toEqual([])
  })
})

describe('holdingGain', () => {
  it('is in baht when the holding converts, else in its own currency', () => {
    expect(holdingGain({ marketValue: 6000, costBasis: 6240, marketValueTHB: 204000, costBasisTHB: 212160, currency: 'USD' })).toEqual({ amount: -8160, currency: 'THB' })
    expect(holdingGain({ marketValue: 6000, costBasis: 6240, marketValueTHB: null, costBasisTHB: null, currency: 'USD' })).toEqual({ amount: -240, currency: 'USD' })
  })
})

describe('groupByAccount', () => {
  const inAccount = (row: Holding, accountId: string | null, extra: Partial<Holding> = {}): Holding => ({
    ...row,
    accountId,
    ...extra,
  })

  it('orders accounts by value and puts unassigned holdings last', () => {
    const groups = groupByAccount([
      inAccount(h('BTC', 500_000, 1), null, { assetClass: 'crypto' }),
      inAccount(h('PTT', 100_000, 1), 'ks'),
      inAccount(h('VOO', 300_000, 1), 'dime', { assetClass: 'us' }),
      inAccount(h('ADVANC', 50_000, 1), 'ks'),
    ])
    expect(groups.map((g) => g.accountId)).toEqual(['dime', 'ks', null])
    expect(groups[1].valueTHB).toBe(150_000)
    expect(symbols(groups[1].holdings)).toEqual(['PTT', 'ADVANC'])
  })

  it('works out the gain from baht cost, skipping holdings without a rate', () => {
    const [group] = groupByAccount([
      inAccount(h('PTT', 110_000, 10), 'ks', { costBasisTHB: 100_000 }),
      inAccount(h('KBANK', 45_000, -10), 'ks', { costBasisTHB: 50_000 }),
      inAccount(h('AAPL', null, null), 'ks', { costBasisTHB: null }),
    ])
    // (+10,000 - 5,000) / 150,000
    expect(group.gainPct).toBeCloseTo(3.333, 2)
    expect(group.valueTHB).toBe(155_000)
  })

  it('has no gain when nothing converts to baht', () => {
    const [group] = groupByAccount([inAccount(h('AAPL', null, null), 'ks', { costBasisTHB: null })])
    expect(group.gainPct).toBeNull()
    expect(group.converted).toBe(false)
    expect(group.mix).toEqual([])
  })

  it('splits each account by asset class, largest first', () => {
    const [group] = groupByAccount([
      inAccount(h('PTT', 20_000, 1), 'ks'),
      inAccount(h('CASH', 80_000, null), 'ks', { assetClass: 'cash' }),
      inAccount(h('ADVANC', 10_000, 1), 'ks'),
    ])
    expect(group.mix).toEqual([
      { assetClass: 'cash', valueTHB: 80_000 },
      { assetClass: 'set', valueTHB: 30_000 },
    ])
  })
})

describe('isHeld', () => {
  it('is false at 0 units', () => {
    expect(isHeld({ quantity: 0, price: 38.25 })).toBe(false)
  })
  it('treats dust worth under half a cent as sold out', () => {
    expect(isHeld({ quantity: 0.00000001, price: 68500 })).toBe(false)
    expect(isHeld({ quantity: 0.0000001, price: 68500 })).toBe(true)
  })
  it('keeps an unpriced holding with units', () => {
    expect(isHeld({ quantity: 100, price: 0 })).toBe(true)
  })
})
