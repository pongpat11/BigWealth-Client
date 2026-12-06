// Web Push on this device: payment reminders the server sends to the phone.
// The service worker (public/sw.js, production builds only) shows them.
import { apiFetch } from './api'
import { getAccessToken } from './auth'
import { browserTimezone } from './format'
import { getLanguage } from './i18n'

export type PushState =
  /** The browser can't do Web Push (or this is a dev build without the SW). */
  | 'unsupported'
  /** iPhone/iPad Safari tab: push only works from the Home Screen app. */
  | 'needs-install'
  /** The server has no VAPID keys yet. */
  | 'server-off'
  /** The user blocked notifications for this site. */
  | 'denied'
  | 'off'
  | 'on'

export interface PushConfig {
  enabled: boolean
  publicKey: string | null
}

function auth(token = getAccessToken()) {
  return { token: token ?? undefined }
}

export function getPushConfig(): Promise<PushConfig> {
  return apiFetch<PushConfig>('/push/config', auth())
}

export async function sendTestPush(): Promise<number> {
  const { delivered } = await apiFetch<{ delivered: number }>('/push/test', {
    method: 'POST',
    ...auth(),
  })
  return delivered
}

function isIos(): boolean {
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac; touch points tell them apart.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

function supported(): boolean {
  return (
    import.meta.env.PROD &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

async function currentSubscription(): Promise<PushSubscription | null> {
  return (await (await registration())?.pushManager.getSubscription()) ?? null
}

/** Where push stands on this device. */
export async function pushState(config: PushConfig): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported'
  if (!config.enabled || !config.publicKey) return 'server-off'
  if (Notification.permission === 'denied') return 'denied'
  return (await currentSubscription()) ? 'on' : 'off'
}

/** VAPID public key (base64url) → the bytes PushManager.subscribe wants. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

/** Whether a subscription was made with the server's current VAPID key. */
export function keyMatches(sub: PushSubscription, publicKey: string): boolean {
  const current = sub.options?.applicationServerKey
  if (!current) return false
  const a = new Uint8Array(current)
  const b = urlBase64ToUint8Array(publicKey)
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

/**
 * Tell the server about this device's subscription, with the current
 * language and timezone (the server upserts by endpoint).
 */
async function register(sub: PushSubscription): Promise<void> {
  const json = sub.toJSON()
  await apiFetch<void>('/push/subscriptions', {
    method: 'POST',
    body: {
      endpoint: sub.endpoint,
      keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
      timezone: browserTimezone(),
      language: getLanguage(),
    },
    ...auth(),
  })
}

/**
 * Ask for permission, subscribe this device and register it with the server.
 * Resolves to the new state ('denied' if the user said no).
 */
export async function enablePush(config: PushConfig): Promise<PushState> {
  if (!config.publicKey) return 'server-off'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  // Made with keys the server no longer has: every push would be refused.
  if (sub && !keyMatches(sub, config.publicKey)) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(config.publicKey),
  })
  await register(sub)
  return 'on'
}

/**
 * Make sure the server has this device's subscription, with today's language
 * and timezone. A subscription made with old VAPID keys is dropped. Resolves
 * to the state; throws if the server couldn't be told.
 */
export async function syncPush(config: PushConfig): Promise<PushState> {
  const sub = await currentSubscription()
  if (!sub) return 'off'
  if (!config.publicKey || !keyMatches(sub, config.publicKey)) {
    await sub.unsubscribe()
    return 'off'
  }
  await register(sub)
  return 'on'
}

/** On app start: re-register a subscribed device. Never throws. */
export async function resyncPush(): Promise<void> {
  try {
    if (!supported() || !(await currentSubscription())) return
    const config = await getPushConfig()
    if (config.enabled) await syncPush(config)
  } catch {
    // Offline or server asleep: Settings or the next start tries again.
  }
}

/**
 * Unsubscribe this device, then ask the server to forget it (in the
 * background and best effort:
 * if that fails, the server drops it on the next push, which the push
 * service answers with 410). `token` lets logout pass the token it is
 * about to clear.
 */
export async function disablePush(token = getAccessToken()): Promise<PushState> {
  const sub = await currentSubscription()
  if (sub) {
    const { endpoint } = sub
    await sub.unsubscribe()
    // Not awaited: a slow (waking) server mustn't hold up logout or the UI.
    void apiFetch<void>('/push/subscriptions/remove', {
      method: 'POST',
      body: { endpoint },
      ...auth(token),
    }).catch(() => undefined)
  }
  return 'off'
}
