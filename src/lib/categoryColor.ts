// Category colours. A category without a saved colour (e.g. one created from the
// Categories page or a CSV import) still gets its own colour, picked from the
// palette by its id, so rows in a list are easy to tell apart.

/** Swatches offered when picking a colour, and the auto-colour palette. */
export const CATEGORY_PALETTE = [
  '#ef4444', // red
  '#f97316', // orange
  '#f59e0b', // amber
  '#eab308', // yellow
  '#84cc16', // lime
  '#10b981', // emerald
  '#14b8a6', // teal
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#6366f1', // indigo
  '#8b5cf6', // violet
  '#d946ef', // fuchsia
  '#ec4899', // pink
  '#f43f5e', // rose
  '#a16207', // brown
  '#64748b', // slate
] as const

/** Neutral colour for "no category" (uncategorized rows, totals). */
export const NO_CATEGORY_COLOR = '#94a3b8'

/** Darker neutral for an icon drawn on a `NO_CATEGORY_COLOR` tint. */
export const NO_CATEGORY_ICON_COLOR = '#64748b'

const HEX = /^#[0-9a-f]{6}$/i

function hash(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** The colour picked for a category id when it has none saved. */
export function autoCategoryColor(id: string): string {
  return CATEGORY_PALETTE[hash(id) % CATEGORY_PALETTE.length]
}

/**
 * Display colour of a category: its saved colour, else a stable auto colour from
 * its id, else neutral grey when there is no category at all.
 */
export function categoryColor(
  category: { id?: string | null; categoryId?: string | null; color?: string | null } | null | undefined,
): string {
  if (!category) return NO_CATEGORY_COLOR
  // Only a 6-digit hex works with the `color + '20'` tints used for chips.
  if (category.color && HEX.test(category.color)) return category.color
  const id = category.id ?? category.categoryId
  return id ? autoCategoryColor(id) : NO_CATEGORY_COLOR
}

/** Foreground for a category's icon chip: like `categoryColor`, darker when uncategorized. */
export function categoryIconColor(category: Parameters<typeof categoryColor>[0]): string {
  const color = categoryColor(category)
  return color === NO_CATEGORY_COLOR ? NO_CATEGORY_ICON_COLOR : color
}
