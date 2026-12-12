// Short-lived memory cache for GET requests, so moving between screens doesn't
// ask the server for the same lists again (accounts alone are read by ten
// screens). Rules, chosen so money figures never go stale after a change:
//
// - A response is reused for FRESH_MS, then asked for again.
// - Any write (POST/PATCH/PUT/DELETE) clears everything once it finishes.
// - Reads that change data on the server (loading the portfolio refreshes
//   stored prices, which moves account balances) clear everything else.
// - Two screens asking at once share one request.
// - Failures are never kept.
//
// It lives in memory only: a page reload always starts fresh.

export const FRESH_MS = 60 * 1000

interface Entry {
  promise: Promise<unknown>
  at: number
}

const entries = new Map<string, Entry>()

/** Forget every cached response (after a write, on sign-in/out, in tests). */
export function clearApiCache(): void {
  entries.clear()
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
  { changesData = false, now = Date.now() }: CachedGetOptions = {},
): Promise<T> {
  const hit = entries.get(key)
  if (hit && now - hit.at < FRESH_MS) return hit.promise.then(copy) as Promise<T>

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
