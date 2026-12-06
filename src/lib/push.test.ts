import { afterEach, describe, expect, it, vi } from 'vitest'
import { disablePush, keyMatches, pushState, syncPush, urlBase64ToUint8Array } from './push'
import * as api from './api'

const config = { enabled: true, publicKey: 'BOrA' }

const fakeSub = (key: number[]) => ({
  endpoint: 'https://push.example/1',
  options: { applicationServerKey: new Uint8Array(key).buffer },
  toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
  unsubscribe: vi.fn(async () => true),
})

function stubBrowser({
  subscribed = false as boolean | ReturnType<typeof fakeSub>,
  permission = 'default',
  ua = 'Mozilla/5.0 (Linux; Android 14)',
} = {}) {
  const current = subscribed === true ? { endpoint: 'https://push' } : subscribed || null
  vi.stubEnv('PROD', true)
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission })
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => current },
      }),
    },
  })
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url without padding', () => {
    expect([...urlBase64ToUint8Array('-_8')]).toEqual([251, 255])
  })
})

describe('pushState', () => {
  it('is unsupported in a dev build (no service worker)', async () => {
    expect(await pushState(config)).toBe('unsupported')
  })

  it('asks iPhone Safari users to install the app first', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')
    expect(await pushState(config)).toBe('needs-install')
  })

  it('reports server-off, denied, off and on', async () => {
    stubBrowser()
    expect(await pushState({ enabled: false, publicKey: null })).toBe('server-off')
    expect(await pushState(config)).toBe('off')
    stubBrowser({ subscribed: true })
    expect(await pushState(config)).toBe('on')
    stubBrowser({ permission: 'denied' })
    expect(await pushState(config)).toBe('denied')
  })
})

describe('keyMatches / syncPush / disablePush', () => {
  // 'BOrA' decodes to [4, 234, 192].
  it('compares the subscription key with the server key', () => {
    expect(keyMatches(fakeSub([4, 234, 192]) as unknown as PushSubscription, 'BOrA')).toBe(true)
    expect(keyMatches(fakeSub([1, 2, 3]) as unknown as PushSubscription, 'BOrA')).toBe(false)
  })

  it('re-registers a matching subscription with the language and timezone', async () => {
    const fetch = vi.spyOn(api, 'apiFetch').mockResolvedValue(undefined)
    stubBrowser({ subscribed: fakeSub([4, 234, 192]) })
    expect(await syncPush(config)).toBe('on')
    expect(fetch).toHaveBeenCalledWith(
      '/push/subscriptions',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({ endpoint: 'https://push.example/1', language: expect.any(String), timezone: expect.any(String) }),
      }),
    )
  })

  it('drops a subscription made with old keys', async () => {
    const fetch = vi.spyOn(api, 'apiFetch').mockResolvedValue(undefined)
    const stale = fakeSub([1, 2, 3])
    stubBrowser({ subscribed: stale })
    expect(await syncPush(config)).toBe('off')
    expect(stale.unsubscribe).toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('unsubscribes locally even when the server cannot be told', async () => {
    vi.spyOn(api, 'apiFetch').mockRejectedValue(new Error('offline'))
    const sub = fakeSub([4, 234, 192])
    stubBrowser({ subscribed: sub })
    expect(await disablePush('token')).toBe('off')
    expect(sub.unsubscribe).toHaveBeenCalled()
  })
})
