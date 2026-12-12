import { t } from '@/lib/i18n'
// Thin fetch wrapper around the BigWealth API. Centralises the base URL,
// JSON handling, error mapping, and transparent access-token refresh on 401.
import { clearTokens, refreshSession } from './auth'
import { cachedGet, trackWrite } from './apiCache'

export const BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000').replace(
  /\/$/,
  '',
)

// Dev-only offline mode: serve requests from an in-memory mock instead of a real
// backend. Enable by running the client with VITE_MOCK=1 (see .env.mock).
const USE_MOCK =
  import.meta.env.VITE_MOCK === '1' || import.meta.env.VITE_MOCK === 'true'

export class ApiError extends Error {
  status: number
  details?: unknown

  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

interface RequestOptions {
  method?: string
  body?: unknown
  /** Bearer token for authenticated requests. */
  token?: string
  signal?: AbortSignal
  /** 'text' returns the body as a string (CSV downloads) instead of parsed JSON. */
  responseType?: 'json' | 'text'
}

// Reads that refresh stored prices on the server (and so account balances).
const CHANGES_DATA = /^\/(portfolio(\?|$)|holdings\/)/

export function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', signal, responseType = 'json' } = options
  if (method !== 'GET') {
    // Whatever is written, cached reads may be out of date: reads wait for it.
    return trackWrite(request<T>(path, options))
  }
  // Searches that can be cancelled and CSV downloads always go to the server.
  if (signal || responseType !== 'json') return request<T>(path, options)
  return cachedGet(path, () => request<T>(path, options), {
    changesData: CHANGES_DATA.test(path),
  })
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
  _retried = false,
): Promise<T> {
  const { method = 'GET', body, token, signal, responseType = 'json' } = options

  if (USE_MOCK) {
    const { mockFetch } = await import('./mock/mockApi')
    return mockFetch<T>(path, method, body as Record<string, unknown> | undefined)
  }

  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    })
  } catch {
    // Network failure / server unreachable
    throw new ApiError(0, t('Cannot reach the server. Please try again.'))
  }

  if (res.ok && responseType === 'text') return (await res.text()) as T

  const isJson = res.headers.get('content-type')?.includes('application/json')
  const payload = isJson ? await res.json().catch(() => undefined) : undefined

  if (!res.ok) {
    // Access token expired: refresh once and retry the original request.
    if (res.status === 401 && token && !_retried && path !== '/auth/refresh') {
      const newToken = await refreshSession().catch(() => null)
      if (newToken) {
        return request<T>(path, { ...options, token: newToken }, true)
      }
      // Refresh failed — the session is dead; the route guard will send the
      // user to /login on the next navigation.
      clearTokens()
    }

    const message =
      (payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : undefined) ?? `Request failed (${res.status})`
    throw new ApiError(res.status, message, payload)
  }

  return payload as T
}
