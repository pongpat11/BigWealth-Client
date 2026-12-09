import { act, render, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Icon } from './Icon'
import { loadAllIcons } from './iconSet'

const svgClass = (container: HTMLElement) => container.querySelector('svg')?.getAttribute('class') ?? ''

describe('Icon', () => {
  it('renders a bundled category icon right away', () => {
    const { container } = render(<Icon name="UtensilsCrossed" />)
    expect(svgClass(container)).toContain('lucide-utensils-crossed')
  })

  it('loads any other lucide icon on demand, showing a circle meanwhile', async () => {
    const { container } = render(<Icon name="Bike" />)
    expect(svgClass(container)).toContain('lucide-circle')
    await waitFor(() => expect(svgClass(container)).toContain('lucide-bike'))
  })

  it("resolves lucide's alias names too", async () => {
    // 'AlertTriangle' is an alias of TriangleAlert; lucide's `icons` map lacks it.
    const { container } = render(<Icon name="AlertTriangle" />)
    await waitFor(() => expect(svgClass(container)).toContain('lucide-triangle-alert'))
  })

  it('keeps a circle for a name lucide does not have, after the set has loaded', async () => {
    await act(() => loadAllIcons())
    const { container } = render(<Icon name="NoSuchIcon" />)
    expect(svgClass(container)).toContain('lucide-circle')
    // Not a non-icon export either.
    const { container: other } = render(<Icon name="LucideProvider" />)
    expect(svgClass(other)).toContain('lucide-circle')
  })
})
