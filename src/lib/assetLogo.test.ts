import { describe, expect, it } from 'vitest'
import { logoUrl } from './assetLogo'

describe('logoUrl', () => {
  it('maps holdings to logo tickers', () => {
    expect(logoUrl('set', 'ptt')).toMatch(/\/logos\/PTT\.BK$/)
    expect(logoUrl('us', 'BRK.B')).toMatch(/\/logos\/BRK-B$/)
    expect(logoUrl('crypto', 'btc')).toMatch(/\/logos\/BTCUSD$/)
  })

  it('has no logo for funds, gold, cash or a blank symbol', () => {
    expect(logoUrl('fund', 'K-USA-A(A)')).toBeNull()
    expect(logoUrl('gold', 'GOLD')).toBeNull()
    expect(logoUrl('cash', 'THB')).toBeNull()
    expect(logoUrl('us', ' ')).toBeNull()
    // Anything the API would refuse isn't asked for.
    expect(logoUrl('set', 'ทอง')).toBeNull()
  })
})
