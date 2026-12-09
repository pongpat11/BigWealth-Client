import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { ErrorBoundary } from './ErrorBoundary'
import { OfflineBanner } from './OfflineBanner'
import { ChunkLoadError } from '@/pages/lazy'

vi.mock('@/lib/auth', () => ({
  isAuthenticated: vi.fn(() => true),
  logout: vi.fn(),
  getAccessToken: vi.fn(() => 'token'),
}))

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'))
  })
}

describe('OfflineBanner', () => {
  afterEach(() => vi.restoreAllMocks())

  it('appears while offline and goes away when the connection returns', () => {
    render(<OfflineBanner />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    setOnline(false)
    expect(screen.getByRole('status')).toHaveTextContent(/you're offline/i)

    setOnline(true)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

describe('ErrorBoundary', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows a fallback instead of crashing, and recovers on retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let broken = true
    function Flaky() {
      if (broken) throw new Error('boom')
      return <p>all good</p>
    }
    const user = userEvent.setup()
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/something went wrong/i)
    broken = false
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(screen.getByText('all good')).toBeInTheDocument()
  })

  it("reloads the app on retry when the screen's code failed to load", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // React.lazy keeps a failed import, so re-rendering can't recover it.
    const reload = vi.fn()
    const realLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...realLocation, reload },
    })
    try {
      function Missing(): never {
        throw new ChunkLoadError(new TypeError('Failed to fetch dynamically imported module'))
      }
      const user = userEvent.setup()
      render(
        <ErrorBoundary>
          <Missing />
        </ErrorBoundary>,
      )
      await user.click(screen.getByRole('button', { name: /try again/i }))
      expect(reload).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('alert')).toBeInTheDocument()
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
    }
  })
})

describe('unknown routes', () => {
  it('shows a not-found screen inside the app shell', async () => {
    render(
      <MemoryRouter initialEntries={['/no-such-page']}>
        <App />
      </MemoryRouter>,
    )
    // Screens load on demand (pages/lazy.ts).
    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument()
    // Still inside the shell, so navigation is available.
    expect(screen.getAllByRole('link', { name: /transactions/i }).length).toBeGreaterThan(0)
  })
})
