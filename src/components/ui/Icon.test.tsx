import { render, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Icon } from './Icon'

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

  it('falls back to a circle for a name lucide does not have', async () => {
    const { container } = render(<Icon name="NoSuchIcon" />)
    // Give the full set time to load; the name still isn't there.
    await waitFor(() => expect(svgClass(container)).toContain('lucide-circle'))
  })
})
