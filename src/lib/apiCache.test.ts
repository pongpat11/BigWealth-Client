import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './api'
import { cachedGet, clearApiCache, FRESH_MS, trackWrite, WRITE_WAIT_MS } from './apiCache'

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  } as unknown as Response
}

describe('cachedGet', () => {
  it('reuses a fresh response and asks again once it is stale', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b')
    expect(await cachedGet('/x', load, { now: 0 })).toBe('a')
    expect(await cachedGet('/x', load, { now: FRESH_MS - 1 })).toBe('a')
    expect(await cachedGet('/x', load, { now: FRESH_MS })).toBe('b')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('shares one request between callers that ask at the same time', async () => {
    const load = vi.fn().mockResolvedValue({ items: [] })
    const [a, b] = await Promise.all([cachedGet('/x', load), cachedGet('/x', load)])
    expect(load).toHaveBeenCalledTimes(1)
    expect(a).toEqual(b)
  })

  it('gives each caller its own copy', async () => {
    const load = vi.fn().mockResolvedValue({ items: [3, 1, 2] })
    const first = await cachedGet<{ items: number[] }>('/x', load)
    first.items.sort()
    expect(await cachedGet('/x', load)).toEqual({ items: [3, 1, 2] })
  })

  it('never keeps a failure', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('ok')
    await expect(cachedGet('/x', load)).rejects.toThrow('offline')
    expect(await cachedGet('/x', load)).toBe('ok')
  })

  it('drops every other entry after a read that changes data', async () => {
    const accounts = vi.fn().mockResolvedValueOnce('old').mockResolvedValueOnce('new')
    const portfolio = vi.fn().mockResolvedValue('holdings')
    await cachedGet('/accounts', accounts)
    await cachedGet('/portfolio', portfolio, { changesData: true })
    expect(await cachedGet('/accounts', accounts)).toBe('new')
    // Its own response stays cached.
    await cachedGet('/portfolio', portfolio, { changesData: true })
    expect(portfolio).toHaveBeenCalledTimes(1)
  })

  it('forgets everything on clearApiCache', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b')
    await cachedGet('/x', load)
    clearApiCache()
    expect(await cachedGet('/x', load)).toBe('b')
  })
})

describe('reads during a write', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('wait for the write, then ask the server', async () => {
    const load = vi.fn().mockResolvedValueOnce('before').mockResolvedValueOnce('after')
    await cachedGet('/x', load)
    let finish: () => void = () => {}
    void trackWrite(new Promise<void>((r) => (finish = r)))
    const read = cachedGet('/x', load)
    await Promise.resolve()
    // Not answered from the cache, and not sent before the write is done.
    expect(load).toHaveBeenCalledTimes(1)
    finish()
    expect(await read).toBe('after')
  })

  it('wait for a failed write too', async () => {
    const load = vi.fn().mockResolvedValue('ok')
    let fail: (e: Error) => void = () => {}
    const write = trackWrite(new Promise<void>((_, r) => (fail = r)))
    const read = cachedGet('/x', load)
    fail(new Error('400'))
    await expect(write).rejects.toThrow('400')
    expect(await read).toBe('ok')
  })

  it('give up waiting on a write that hangs, and read past the cache', async () => {
    vi.useFakeTimers()
    const load = vi.fn().mockResolvedValue('fresh')
    void trackWrite(new Promise<void>(() => {}))
    const read = cachedGet('/x', load)
    await vi.advanceTimersByTimeAsync(WRITE_WAIT_MS)
    expect(await read).toBe('fresh')
  })
})

describe('cache housekeeping', () => {
  it('clears when the app comes back to the foreground', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b')
    await cachedGet('/x', load)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(await cachedGet('/x', load)).toBe('b')
  })

  it('drops stale entries once there are many', async () => {
    const load = vi.fn().mockResolvedValue('v')
    for (let i = 0; i < 50; i++) await cachedGet(`/old/${i}`, load, { now: 0 })
    await cachedGet('/new', load, { now: FRESH_MS })
    // The stale ones were swept, so asking again loads them.
    await cachedGet('/old/0', load, { now: FRESH_MS })
    expect(load).toHaveBeenCalledTimes(52)
  })
})

describe('apiFetch caching', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serves a repeated GET from the cache, and asks again after a write', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { items: ['a'] }))
      .mockResolvedValueOnce(jsonResponse(201, { id: 'b' }))
      .mockResolvedValueOnce(jsonResponse(200, { items: ['a', 'b'] }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/accounts')
    expect(await apiFetch('/accounts')).toEqual({ items: ['a'] })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await apiFetch('/accounts', { method: 'POST', body: { name: 'b' } })
    expect(await apiFetch('/accounts')).toEqual({ items: ['a', 'b'] })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('clears the cache after a write that fails too', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { items: [] }))
      .mockResolvedValueOnce(jsonResponse(400, { error: 'Validation failed' }))
      .mockResolvedValueOnce(jsonResponse(200, { items: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/accounts')
    await expect(apiFetch('/accounts', { method: 'PATCH', body: {} })).rejects.toThrow()
    await apiFetch('/accounts')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('always asks the server for cancellable searches and CSV downloads', async () => {
    const fetchMock = vi.fn(async () => ({
      ...jsonResponse(200, { results: [] }),
      text: async () => 'a,b',
    }))
    vi.stubGlobal('fetch', fetchMock)

    const signal = new AbortController().signal
    await apiFetch('/portfolio/symbols?q=a', { signal })
    await apiFetch('/portfolio/symbols?q=a', { signal })
    await apiFetch('/exports/transactions.csv', { responseType: 'text' })
    await apiFetch('/exports/transactions.csv', { responseType: 'text' })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
