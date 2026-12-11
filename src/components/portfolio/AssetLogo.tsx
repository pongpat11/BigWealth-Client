import { useState } from 'react'
import { Banknote, Coins } from 'lucide-react'
import { cn } from '@/lib/utils'
import { logoUrl } from '@/lib/assetLogo'
import { ASSET_CLASS_META, type AssetClass } from '@/lib/portfolio'

// Logos that failed this session, so a list doesn't flash them again.
const missing = new Set<string>()

/** Up to two letters: "PTT" -> "PT", "K-USA-A(A)" -> "KU". */
function initials(symbol: string) {
  const parts = symbol.toUpperCase().split(/[^A-Z0-9ก-๙]+/).filter(Boolean)
  if (parts.length > 1) return parts[0][0] + parts[1][0]
  return (parts[0] ?? '?').slice(0, 2)
}

/** A round badge for a holding: its logo, or initials in the asset class colour. */
export function AssetLogo({
  assetClass,
  symbol,
  size = 36,
  className,
}: {
  assetClass: AssetClass
  symbol: string
  size?: number
  className?: string
}) {
  const url = logoUrl(assetClass, symbol)
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = url !== null && failed !== url && !missing.has(url)
  const color = ASSET_CLASS_META[assetClass].color
  const box = cn(
    'flex shrink-0 items-center justify-center overflow-hidden rounded-full',
    className,
  )
  const style = { width: size, height: size }

  if (showImage) {
    return (
      <span className={cn(box, 'border border-[var(--color-line)] bg-white')} style={style} aria-hidden>
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="size-full object-contain p-[12%]"
          onError={() => {
            missing.add(url)
            setFailed(url)
          }}
        />
      </span>
    )
  }
  const Icon = assetClass === 'gold' ? Coins : assetClass === 'cash' ? Banknote : null
  return (
    <span
      className={cn(box, 'font-semibold text-white')}
      style={{ ...style, background: color, fontSize: Math.round(size * 0.34) }}
      aria-hidden
    >
      {Icon ? <Icon size={Math.round(size * 0.5)} /> : initials(symbol)}
    </span>
  )
}
