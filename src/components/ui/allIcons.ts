import * as lucide from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// Every lucide icon, keyed by name. Loaded on demand (see Icon.tsx) so the
// full set (~1,700 icons) stays out of the main bundle.
//
// Built from the whole namespace, not lucide's `icons` map: that map has only
// canonical names, and category data may use one of the ~245 aliases (e.g.
// 'AlertTriangle', 'BarChart', 'Edit') that resolved before icons were split.
const NOT_ICONS = new Set(['Icon', 'LucideProvider'])

export const icons: Partial<Record<string, LucideIcon>> = Object.fromEntries(
  Object.entries(lucide).filter(
    ([name, value]) =>
      /^[A-Z]/.test(name) && !NOT_ICONS.has(name) && typeof value === 'object' && value !== null,
  ),
) as Partial<Record<string, LucideIcon>>
