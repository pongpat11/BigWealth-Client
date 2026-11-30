import { describe, expect, it } from 'vitest'
import {
  CATEGORY_PALETTE,
  NO_CATEGORY_COLOR,
  NO_CATEGORY_ICON_COLOR,
  autoCategoryColor,
  categoryColor,
  categoryIconColor,
} from './categoryColor'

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

  it('ignores a saved colour that is not a 6-digit hex', () => {
    expect(categoryColor({ id: 'food', color: 'red' })).toBe(autoCategoryColor('food'))
  })

  it('darkens the icon colour only when there is no category', () => {
    expect(categoryIconColor(null)).toBe(NO_CATEGORY_ICON_COLOR)
    expect(categoryIconColor({ id: 'a', color: '#123456' })).toBe('#123456')
  })
})
