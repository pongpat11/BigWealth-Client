import { describe, expect, it } from 'vitest'
import { logoUrl } from './assetLogo'

describe('logoUrl', () => {
  it('maps holdings to logo tickers', () => {
    expect(logoUrl('set', 'ptt')).toMatch(/\/PTT\.BK\.png$/)
    expect(logoUrl('us', 'BRK.B')).toMatch(/\/BRK-B\.png$/)
    expect(logoUrl('crypto', 'btc')).toMatch(/\/BTCUSD\.png$/)
  })

  it('has no logo for funds, gold, cash or a blank symbol', () => {
    expect(logoUrl('fund', 'K-USA-A(A)')).toBeNull()
    expect(logoUrl('gold', 'GOLD')).toBeNull()
    expect(logoUrl('cash', 'THB')).toBeNull()
    expect(logoUrl('us', ' ')).toBeNull()
  })
})
