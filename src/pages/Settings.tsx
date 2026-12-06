import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BellOff, ChevronRight, Languages, LogOut, Monitor, Moon, Send, Sun } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/PageHeader'
import { useNavCustomizer } from '@/components/layout/NavCustomizer'
import { ApiError } from '@/lib/api'
import { changePassword, logout, me, updateProfile, type AuthUser } from '@/lib/auth'
import { browserTimezone } from '@/lib/format'
import {
  disablePush,
  enablePush,
  getPushConfig,
  pushState,
  sendTestPush,
  syncPush,
  type PushConfig,
  type PushState,
} from '@/lib/push'
import { getLanguagePreference, reloadPage, setLanguagePreference, t, type LanguagePreference } from '@/lib/i18n'
import {
  getThemePreference,
  setThemePreference,
  type ThemePreference,
} from '@/lib/theme'

const MIN_PASSWORD = 8

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: t('Light'), icon: Sun },
  { value: 'dark', label: t('Dark'), icon: Moon },
  { value: 'system', label: t('System'), icon: Monitor },
]

// Each language is named in itself, so it's findable whichever one is active.
const LANGUAGES: { value: LanguagePreference; label: string; icon: typeof Sun }[] = [
  { value: 'th', label: 'ไทย', icon: Languages },
  { value: 'en', label: 'English', icon: Languages },
  { value: 'system', label: t('System'), icon: Monitor },
]

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string; icon: typeof Sun }[]
  value: T
  onChange: (next: T) => void
}) {
  return (
    <div className="flex gap-2" role="group" aria-label={label}>
      {options.map(({ value: option, label: text, icon: IconCmp }) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={
            'flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold transition-colors ' +
            (value === option
              ? 'bg-brand-600 text-white'
              : 'bg-[var(--color-canvas)] text-[var(--color-muted)]')
          }
        >
          <IconCmp size={15} aria-hidden />
          {text}
        </button>
      ))}
    </div>
  )
}

function Notice({ tone, children }: { tone: 'error' | 'success'; children: string }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        'rounded-xl px-3 py-2 text-sm ' +
        (tone === 'error'
          ? 'bg-rose-500/10 text-[var(--color-loss)]'
          : 'bg-brand-500/10 text-[var(--color-gain)]')
      }
    >
      {children}
    </p>
  )
}

function ProfileCard() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)

  useEffect(() => {
    let active = true
    me()
      .then((u) => {
        if (!active) return
        setUser(u)
        setName(u.name ?? '')
      })
      .catch(
        (err) =>
          active &&
          setMessage({
            tone: 'error',
            text: err instanceof ApiError ? err.message : t('Could not load your profile.'),
          }),
      )
    return () => {
      active = false
    }
  }, [])

  const dirty = user !== null && name.trim() !== (user.name ?? '')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setMessage(null)
    setSaving(true)
    try {
      const updated = await updateProfile(name)
      setUser(updated)
      setName(updated.name ?? '')
      setMessage({ tone: 'success', text: t('Profile saved.') })
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof ApiError ? err.message : t('Could not save. Try again.'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader title={t('Profile')} />
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit}>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <div>
            <p className="text-[13px] font-medium text-[var(--color-muted)]">{t('Email')}</p>
            <p className="mt-1 text-[15px] text-[var(--color-ink)]">{user?.email ?? '…'}</p>
          </div>
          <Input
            id="profile-name"
            label={t('Display name')}
            placeholder={t('How should we greet you?')}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={user === null}
          />
          <Button type="submit" disabled={!dirty || saving}>
            {saving ? t('Saving…') : t('Save profile')}
          </Button>
        </form>
      </CardBody>
    </Card>
  )
}

function AppearanceCard() {
  const [theme, setTheme] = useState<ThemePreference>(() => getThemePreference())

  const [language, setLanguage] = useState<LanguagePreference>(() => getLanguagePreference())

  function chooseTheme(next: ThemePreference) {
    setTheme(next)
    setThemePreference(next)
  }

  function chooseLanguage(next: LanguagePreference) {
    setLanguage(next)
    // Labels are translated as modules load, so a new language needs a reload.
    if (setLanguagePreference(next)) reloadPage()
  }

  return (
    <Card>
      <CardHeader title={t('Appearance')} />
      <CardBody className="space-y-4">
        <div className="space-y-2">
          <p className="text-[13px] font-medium text-[var(--color-muted)]">{t('Theme')}</p>
          <Segmented label={t('Theme')} options={THEMES} value={theme} onChange={chooseTheme} />
        </div>
        <div className="space-y-2">
          <p className="text-[13px] font-medium text-[var(--color-muted)]">{t('Language')}</p>
          <Segmented
            label={t('Language')}
            options={LANGUAGES}
            value={language}
            onChange={chooseLanguage}
          />
          <p className="text-xs text-[var(--color-muted)]">
            {t('Changing the language reloads the page. Save your edits first.')}
          </p>
        </div>
      </CardBody>
    </Card>
  )
}

function PasswordCard() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fail = (text: string) => setMessage({ tone: 'error', text })
    if (!current) return fail(t('Enter your current password.'))
    if (next.length < MIN_PASSWORD) {
      return fail(t('New password must be at least {n} characters.', { n: MIN_PASSWORD }))
    }
    if (next !== confirm) return fail(t('New passwords do not match.'))
    if (next === current) return fail(t('New password must differ from the current one.'))

    setMessage(null)
    setSaving(true)
    try {
      await changePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      setMessage({
        tone: 'success',
        text: t('Password changed. Other devices have been signed out.'),
      })
    } catch (err) {
      fail(err instanceof ApiError ? err.message : t('Could not change the password. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader title={t('Change password')} />
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <Input
            id="password-current"
            label={t('Current password')}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <Input
            id="password-new"
            label={t('New password')}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
          <Input
            id="password-confirm"
            label={t('Confirm new password')}
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <Button type="submit" disabled={saving}>
            {saving ? t('Changing…') : t('Change password')}
          </Button>
        </form>
      </CardBody>
    </Card>
  )
}

const PUSH_NOTES: Partial<Record<PushState, string>> = {
  unsupported: t("This browser can't show notifications."),
  'needs-install': t(
    'On iPhone, add BigWealth to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on reminders.',
  ),
  'server-off': t("Notifications aren't set up on the server yet."),
  denied: t('Notifications are blocked for this app. Allow them in your browser or phone settings.'),
}

function NotificationsCard() {
  const [config, setConfig] = useState<PushConfig | null>(null)
  // 'load-error': couldn't reach the server to read the push settings.
  const [state, setState] = useState<PushState | 'load-error' | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    ;(async () => {
      let c: PushConfig
      try {
        c = await getPushConfig()
      } catch {
        if (active) setState('load-error')
        return
      }
      let next = await pushState(c)
      if (next === 'on') {
        // Subscribed here: make sure the server still has it (and today's
        // language and timezone), or offer to turn it on again.
        try {
          next = await syncPush(c)
        } catch {
          next = 'off'
          if (active) {
            setMessage({
              tone: 'error',
              text: t("Couldn't confirm reminders with the server. Turn them on again."),
            })
          }
        }
      }
      if (!active) return
      setConfig(c)
      setState(next)
    })().catch(() => active && setState('unsupported'))
    return () => {
      active = false
    }
  }, [attempt])

  async function run(action: () => Promise<PushState | void>, success?: string) {
    setBusy(true)
    setMessage(null)
    try {
      const next = await action()
      if (next) setState(next)
      if (success) setMessage({ tone: 'success', text: success })
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error && err.message ? err.message : t('Something went wrong. Try again.'),
      })
    } finally {
      setBusy(false)
    }
  }

  const note = state && state !== 'load-error' ? PUSH_NOTES[state] : undefined
  return (
    <Card>
      <CardHeader title={t('Notifications')} />
      <CardBody className="space-y-3">
        <p className="text-sm text-[var(--color-muted)]">
          {t('Get a notification on this device 3 days before and on the day each debt payment is due, and if it is late.')}
        </p>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {state === null && <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>}
        {note && <p className="text-sm text-[var(--color-ink)]">{note}</p>}
        {state === 'load-error' && (
          <div className="flex items-center justify-between gap-3">
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {t("Couldn't load notification settings.")}
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setState(null)
                setAttempt((n) => n + 1)
              }}
            >
              {t('Retry')}
            </Button>
          </div>
        )}
        {state === 'off' && config && (
          <Button className="w-full" disabled={busy} onClick={() => run(() => enablePush(config))}>
            <Bell size={16} aria-hidden />
            {t('Turn on payment reminders')}
          </Button>
        )}
        {state === 'on' && (
          <>
            <p role="status" className="text-sm font-medium text-[var(--color-gain)]">
              {t('Payment reminders are on for this device.')}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if ((await sendTestPush()) === 0) {
                      throw new Error(t('No device received it. Turn reminders off and on again.'))
                    }
                  }, t('Test notification sent.'))
                }
              >
                <Send size={16} aria-hidden />
                {t('Send a test')}
              </Button>
              <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => run(disablePush)}>
                <BellOff size={16} aria-hidden />
                {t('Turn off')}
              </Button>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  )
}

export function Settings() {
  const navigate = useNavigate()
  const customize = useNavCustomizer()

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="space-y-4">
      <PageHeader title={t('Settings')} />
      <ProfileCard />
      <AppearanceCard />
      <NotificationsCard />

      <Card>
        <CardHeader title={t('Preferences')} />
        <CardBody>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--color-muted)]">{t('Base currency')}</dt>
              <dd className="font-medium text-[var(--color-ink)]">{t('THB (฿)')}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--color-muted)]">{t('Timezone')}</dt>
              <dd className="font-medium text-[var(--color-ink)]">{browserTimezone()}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-[var(--color-muted)]">
            {t("Months and days follow this device's timezone.")}
          </p>
          {customize && (
            <button
              type="button"
              onClick={customize}
              className="mt-3 flex w-full items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-sm font-medium text-[var(--color-ink)]"
            >
              {t('Customize tab bar')}
              <ChevronRight size={16} className="text-[var(--color-muted)]" aria-hidden />
            </button>
          )}
        </CardBody>
      </Card>

      <PasswordCard />

      <Button variant="secondary" className="w-full" onClick={handleLogout}>
        <LogOut size={16} aria-hidden />
        {t('Log out')}
      </Button>
    </div>
  )
}
