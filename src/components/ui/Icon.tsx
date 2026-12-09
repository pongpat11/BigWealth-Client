import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  Car,
  Circle,
  Clapperboard,
  Gift,
  HeartPulse,
  Home,
  ReceiptText,
  Repeat,
  ShoppingBag,
  Tag,
  TrendingUp,
  Utensils,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react'
import { loadAllIcons, loadedIcons } from './iconSet'

// Icons category data actually uses: the server's base categories plus the
// fallbacks the app passes in. Bundled, so they render immediately.
const COMMON: Partial<Record<string, LucideIcon>> = {
  ArrowLeftRight,
  Car,
  Circle,
  Clapperboard,
  Gift,
  HeartPulse,
  Home,
  ReceiptText,
  Repeat,
  ShoppingBag,
  Tag,
  TrendingUp,
  Utensils,
  UtensilsCrossed,
  Wallet,
}

/**
 * Resolve a lucide icon by its string name (used by category data).
 * Falls back to a circle if the name is unknown (or while it loads).
 */
export function Icon({ name, ...props }: { name: string } & LucideProps) {
  // Any other name loads the full set once (iconSet.ts).
  const known = COMMON[name] ?? loadedIcons()?.[name]
  const [, setLoaded] = useState(0)
  useEffect(() => {
    if (known || loadedIcons()) return
    let live = true
    void loadAllIcons().then(() => {
      if (live) setLoaded((n) => n + 1)
    })
    return () => {
      live = false
    }
  }, [known])
  const Cmp = known ?? Circle
  return <Cmp {...props} />
}
