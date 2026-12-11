import type { AssetClass } from './portfolio'

// Company and coin logos by ticker (free, no key). A miss is a 404, and the
// badge falls back to the symbol's initials.
const LOGO_SOURCE = 'https://financialmodelingprep.com/image-stock/'

/** The logo image for a holding, or null when there's none to look up. */
export function logoUrl(assetClass: AssetClass, symbol: string): string | null {
  const s = symbol.trim().toUpperCase()
  if (!s) return null
  let ticker: string | null = null
  if (assetClass === 'set') ticker = s.includes('.') ? s : `${s}.BK`
  else if (assetClass === 'us') ticker = s.replace(/\./g, '-')
  else if (assetClass === 'crypto') ticker = `${s.split('-')[0]}USD`
  return ticker ? `${LOGO_SOURCE}${encodeURIComponent(ticker)}.png` : null
}
