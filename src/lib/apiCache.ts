// Short-lived memory cache for GET requests, so moving between screens doesn't
// ask the server for the same lists again (accounts alone are read by ten
// screens). Rules, chosen so money figures never go stale after a change:
//
// - A response is reused for FRESH_MS, then asked for again.
// - While a write (POST/PATCH/PUT/DELETE) is on its way, reads wait for it,
//   then ask the server. A screen that deletes on unmount (undo toasts) is
//   followed by a screen that reads: it must see the delete.
// - Every write clears everything, when it starts and when it ends, and tells
//   the app's other tabs to do the same.
// - Reads that change data on the server (loading the portfolio refreshes
//   stored prices, which moves account balances) clear everything else.
// - Coming back to the app clears everything: changes made elsewhere (another
//   device, Claude) show up.
// - Two screens asking at once share one request.
// - Failures are never kept.
//
// It lives in memory only: a page reload always starts fresh.

export const FRESH_MS = 60 * 1000
// A read waits at most this long for writes, then asks the server anyway.
export const WRITE_WAIT_MS = 10 * 1000
// Past this many entries, stale ones are dropped.
const SWEEP_AT = 50

interface Entry {
  promise: Promise<unknown>
  at: number
}

const entries = new Map<string, Entry>()
// Writes still on their way, each settled (never rejects) once it's done.
const writes = new Set<Promise<void>>()

const channel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('bw-api-cache')
if (channel) channel.onmessage = () => entries.clear()
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') entries.clear()
  })
}

/** Forget every cached response (on demand, in tests). */
export function clearApiCache(): void {
  entries.clear()
}

/** Forget the cache and any writes still being waited for (tests). */
export function resetApiCache(): void {
  entries.clear()
  writes.clear()
}

/** Note a write: reads wait for it, and the cache is cleared around it. */
export function trackWrite<T>(write: Promise<T>): Promise<T> {
  entries.clear()
  const done: Promise<void> = write
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      writes.delete(done)
      entries.clear()
      channel?.postMessage('clear')
    })
  writes.add(done)
  return write
}

interface CachedGetOptions {
  /** The request changes server data: once it's back, drop every other entry. */
  changesData?: boolean
  now?: number
}

/**
 * The response for `key`, from the cache while it's fresh, otherwise from
 * `load()`. Each caller gets its own copy, so a screen that sorts or edits
 * what it got can't change what the next screen sees.
 */
export function cachedGet<T>(
  key: string,
  load: () => Promise<T>,
  options: CachedGetOptions = {},
): Promise<T> {
  if (writes.size > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const waited = Promise.race([
      Promise.all(writes),
      new Promise((resolve) => {
        timer = setTimeout(resolve, WRITE_WAIT_MS)
      }),
    ]).finally(() => clearTimeout(timer))
    return waited.then(() =>
      // A write that's still going after the wait: read past the cache.
      writes.size > 0 ? load() : cachedGet(key, load, { changesData: options.changesData }),
    )
  }

  const { changesData = false, now = Date.now() } = options
  const hit = entries.get(key)
  if (hit && now - hit.at < FRESH_MS) return hit.promise.then(copy) as Promise<T>
  if (entries.size >= SWEEP_AT) {
    for (const [k, e] of entries) if (now - e.at >= FRESH_MS) entries.delete(k)
  }

  const promise = load()
  const entry: Entry = { promise, at: now }
  entries.set(key, entry)
  promise.then(
    () => {
      if (!changesData) return
      for (const k of [...entries.keys()]) if (k !== key) entries.delete(k)
    },
    () => {
      // Only drop our own entry: a write may already have replaced it.
      if (entries.get(key) === entry) entries.delete(key)
    },
  )
  return promise.then(copy)
}

function copy<T>(value: T): T {
  return value === undefined ? value : structuredClone(value)
}
