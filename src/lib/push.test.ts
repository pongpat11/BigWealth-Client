import { afterEach, describe, expect, it, vi } from 'vitest'
import { pushState, urlBase64ToUint8Array } from './push'

const config = { enabled: true, publicKey: 'BOrA' }

function stubBrowser({ subscribed = false, permission = 'default', ua = 'Mozilla/5.0 (Linux; Android 14)' } = {}) {
  vi.stubEnv('PROD', true)
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission })
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => (subscribed ? { endpoint: 'https://push' } : null) },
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
