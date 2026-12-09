import type { LucideIcon } from 'lucide-react'

// The full lucide set, loaded once on demand (in its own chunk) for icon
// names that aren't bundled with Icon.tsx.
let allIcons: Partial<Record<string, LucideIcon>> | null = null
let loading: Promise<void> | null = null

/** The full set, or null until loadAllIcons() has finished. */
export function loadedIcons(): Partial<Record<string, LucideIcon>> | null {
  return allIcons
}

export function loadAllIcons(): Promise<void> {
  loading ??= import('./allIcons')
    .then((m) => {
      allIcons = m.icons
    })
    .catch(() => {
      loading = null // offline: try again next time
    })
  return loading
}
