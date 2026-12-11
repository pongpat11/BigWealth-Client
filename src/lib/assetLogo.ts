import { BASE_URL } from './api'
import type { AssetClass } from './portfolio'

// Company and coin logos by ticker, served (and cached) by the API so the logo
// source never sees the user's tickers or IP. A miss is a 404, and the badge
// falls back to the symbol's initials.
const LOGO_SOURCE = `${BASE_URL}/logos/`

/** The logo image for a holding, or null when there's none to look up. */
export function logoUrl(assetClass: AssetClass, symbol: string): string | null {
  const s = symbol.trim().toUpperCase()
  if (!s) return null
  let ticker: string | null = null
  if (assetClass === 'set') ticker = s.includes('.') ? s : `${s}.BK`
  else if (assetClass === 'us') ticker = s.replace(/\./g, '-')
  else if (assetClass === 'crypto') ticker = `${s.split('-')[0]}USD`
  return ticker && /^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(ticker) ? `${LOGO_SOURCE}${ticker}` : null
}
