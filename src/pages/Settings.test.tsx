import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Settings } from './Settings'
import * as auth from '@/lib/auth'
import * as push from '@/lib/push'
import { reloadPage } from '@/lib/i18n'

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  reloadPage: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  me: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  logout: vi.fn(),
}))

vi.mock('@/lib/push', () => ({
  getPushConfig: vi.fn(async () => ({ enabled: true, publicKey: 'key' })),
  pushState: vi.fn(async () => 'unsupported'),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
  sendTestPush: vi.fn(),
  syncPush: vi.fn(async () => 'on'),
}))

const user = {
  id: 'u1',
  email: 'me@example.com',
  name: 'Pong',
  createdAt: '2026-07-01T00:00:00.000Z',
}

function renderPage() {
  return render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>,
  )
}

async function fillPasswords(current: string, next: string, confirm: string) {
  const u = userEvent.setup()
  if (current) await u.type(screen.getByLabelText('Current password'), current)
  await u.type(screen.getByLabelText('New password'), next)
  await u.type(screen.getByLabelText('Confirm new password'), confirm)
  await u.click(screen.getByRole('button', { name: /change password/i }))
}

describe('Settings page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    document.documentElement.classList.remove('dark')
    vi.mocked(auth.me).mockResolvedValue(user)
  })

  it('shows the profile and saves a new display name', async () => {
    vi.mocked(auth.updateProfile).mockResolvedValue({ ...user, name: 'Big' })
    const u = userEvent.setup()
    renderPage()

    expect(await screen.findByText('me@example.com')).toBeInTheDocument()
    const name = screen.getByLabelText(/display name/i)
    expect(name).toHaveValue('Pong')
    // Nothing to save until the name changes.
    expect(screen.getByRole('button', { name: /save profile/i })).toBeDisabled()

    await u.clear(name)
    await u.type(name, 'Big')
    await u.click(screen.getByRole('button', { name: /save profile/i }))

    await waitFor(() => expect(auth.updateProfile).toHaveBeenCalledWith('Big'))
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
  })

  it('switches to dark mode and remembers it', async () => {
    const u = userEvent.setup()
    renderPage()
    await screen.findByText('me@example.com')

    await u.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('bw.theme')).toBe('dark')

    await u.click(screen.getByRole('button', { name: 'Light' }))
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('switches the language and reloads to apply it', async () => {
    const u = userEvent.setup()
    renderPage()
    await screen.findByText('me@example.com')
    const language = screen.getByRole('group', { name: 'Language' })
    // Defaults to following the device, like the theme.
    expect(within(language).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')

    await u.click(within(language).getByRole('button', { name: 'ไทย' }))
    expect(localStorage.getItem('bw.language')).toBe('th')
    expect(reloadPage).toHaveBeenCalledTimes(1)

    // Back to the language already showing: nothing to reload.
    await u.click(within(language).getByRole('button', { name: 'English' }))
    expect(localStorage.getItem('bw.language')).toBe('en')
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('rejects mismatched or too-short new passwords without calling the API', async () => {
    renderPage()
    await screen.findByText('me@example.com')

    await fillPasswords('old-password', 'short', 'short')
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8 characters/i)

    await userEvent.clear(screen.getByLabelText('New password'))
    await userEvent.clear(screen.getByLabelText('Confirm new password'))
    await fillPasswords('', 'new-password-1', 'new-password-2')
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not match/i)

    expect(auth.changePassword).not.toHaveBeenCalled()
  })

  it('changes the password and clears the form', async () => {
    vi.mocked(auth.changePassword).mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('me@example.com')

    await fillPasswords('old-password', 'new-password', 'new-password')

    await waitFor(() =>
      expect(auth.changePassword).toHaveBeenCalledWith('old-password', 'new-password'),
    )
    expect(await screen.findByRole('status')).toHaveTextContent(/password changed/i)
    expect(screen.getByLabelText('Current password')).toHaveValue('')
  })

  it('logs out', async () => {
    vi.mocked(auth.logout).mockResolvedValue(undefined)
    const u = userEvent.setup()
    renderPage()
    await screen.findByText('me@example.com')

    await u.click(screen.getByRole('button', { name: /log out/i }))
    await waitFor(() => expect(auth.logout).toHaveBeenCalled())
  })

  describe('notifications', () => {
    it('turns payment reminders on, sends a test and turns them off', async () => {
      vi.mocked(auth.me).mockResolvedValue(user)
      vi.mocked(push.pushState).mockResolvedValue('off')
      vi.mocked(push.enablePush).mockResolvedValue('on')
      vi.mocked(push.sendTestPush).mockResolvedValue(1)
      vi.mocked(push.disablePush).mockResolvedValue('off')
      const u = userEvent.setup()
      renderPage()

      await u.click(await screen.findByRole('button', { name: /turn on payment reminders/i }))
      expect(push.enablePush).toHaveBeenCalledWith({ enabled: true, publicKey: 'key' })
      expect(await screen.findByText(/reminders are on for this device/i)).toBeInTheDocument()

      await u.click(screen.getByRole('button', { name: /send a test/i }))
      expect(await screen.findByText('Test notification sent.')).toBeInTheDocument()

      await u.click(screen.getByRole('button', { name: /turn off/i }))
      expect(await screen.findByRole('button', { name: /turn on payment reminders/i })).toBeInTheDocument()
    })

    it('tells iPhone users to add the app to the Home Screen first', async () => {
      vi.mocked(auth.me).mockResolvedValue(user)
      vi.mocked(push.pushState).mockResolvedValue('needs-install')
      renderPage()
      expect(await screen.findByText(/add BigWealth to your Home Screen/i)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /turn on payment reminders/i })).not.toBeInTheDocument()
    })

    it('shows the server error when turning on fails', async () => {
      vi.mocked(auth.me).mockResolvedValue(user)
      vi.mocked(push.pushState).mockResolvedValue('off')
      const { ApiError } = await import('@/lib/api')
      vi.mocked(push.enablePush).mockRejectedValue(new ApiError(503, 'Push notifications are not set up on the server'))
      const u = userEvent.setup()
      renderPage()
      await u.click(await screen.findByRole('button', { name: /turn on payment reminders/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/not set up on the server/)
    })

    it('re-registers a subscribed device and offers to turn on again if that fails', async () => {
      vi.mocked(auth.me).mockResolvedValue(user)
      vi.mocked(push.pushState).mockResolvedValue('on')
      vi.mocked(push.syncPush).mockRejectedValueOnce(new Error('offline'))
      renderPage()
      expect(await screen.findByRole('button', { name: /turn on payment reminders/i })).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent(/couldn't confirm reminders/i)
      expect(push.syncPush).toHaveBeenCalledWith({ enabled: true, publicKey: 'key' })
    })

    it('says so when no device received the test', async () => {
      vi.mocked(auth.me).mockResolvedValue(user)
      vi.mocked(push.pushState).mockResolvedValue('on')
      vi.mocked(push.sendTestPush).mockResolvedValue(0)
      const u = userEvent.setup()
      renderPage()
      await u.click(await screen.findByRole('button', { name: /send a test/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/no device received it/i)
    })

    it('reports a failed load with a retry instead of blaming the server setup', async () => {
      vi.mocked(auth.me).mockResolvedValue(user)
      vi.mocked(push.getPushConfig).mockRejectedValueOnce(new Error('offline'))
      vi.mocked(push.pushState).mockResolvedValue('off')
      const u = userEvent.setup()
      renderPage()
      expect(await screen.findByText(/couldn't load notification settings/i)).toBeInTheDocument()
      expect(screen.queryByText(/not set up on the server/i)).not.toBeInTheDocument()
      await u.click(screen.getByRole('button', { name: /retry/i }))
      expect(await screen.findByRole('button', { name: /turn on payment reminders/i })).toBeInTheDocument()
    })
  })
})
