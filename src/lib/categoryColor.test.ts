import { describe, expect, it } from 'vitest'
import { CATEGORY_PALETTE, NO_CATEGORY_COLOR, autoCategoryColor, categoryColor } from './categoryColor'

describe('categoryColor', () => {
  it('uses the saved colour when there is one', () => {
    expect(categoryColor({ id: 'a', color: '#123456' })).toBe('#123456')
  })

  it('gives a category without a colour a stable palette colour', () => {
    const c = categoryColor({ id: 'food', color: null })
    expect(CATEGORY_PALETTE).toContain(c)
    expect(categoryColor({ id: 'food', color: null })).toBe(c)
    expect(categoryColor({ categoryId: 'food', color: null })).toBe(c)
  })

  it('spreads different categories across the palette', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `cat-${i}`)
    expect(new Set(ids.map(autoCategoryColor)).size).toBeGreaterThan(8)
  })

  it('is neutral when there is no category', () => {
    expect(categoryColor(null)).toBe(NO_CATEGORY_COLOR)
    expect(categoryColor({ categoryId: null, color: null })).toBe(NO_CATEGORY_COLOR)
  })
})
