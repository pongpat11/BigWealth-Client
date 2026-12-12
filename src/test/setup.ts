// Vitest global setup: adds jest-dom matchers (toBeInTheDocument, etc.)
// and cleans up the DOM between tests.
import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { resetApiCache } from '@/lib/apiCache'

afterEach(() => {
  cleanup()
  // Each test mocks its own responses.
  resetApiCache()
})
