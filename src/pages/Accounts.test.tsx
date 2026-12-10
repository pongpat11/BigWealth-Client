import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Accounts } from './Accounts'
import * as api from '@/lib/accounts'

vi.mock('@/lib/accounts', () => ({
  listAccounts: vi.fn(),
  createAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
  reorderAccounts: vi.fn(),
}))

const savings = {
  id: 'a1',
  name: 'SCB Savings',
  institution: 'SCB',
  type: 'bank' as const,
  currency: 'THB' as const,
  balance: 50000,
  currentBalance: 50000,
  createdAt: '2026-07-01T00:00:00.000Z',
}
const wallet = {
  id: 'a2',
  name: 'Wallet',
  institution: null,
  type: 'cash' as const,
  currency: 'THB' as const,
  balance: 2000,
  currentBalance: 2000,
  createdAt: '2026-07-01T00:00:00.000Z',
}
const loan = {
  id: 'a3',
  name: 'Car Loan',
  institution: 'KBank',
  type: 'debt' as const,
  currency: 'THB' as const,
  balance: 12000,
  currentBalance: 12000,
  createdAt: '2026-07-01T00:00:00.000Z',
}

describe('Accounts page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('groups accounts by type and shows a net-worth total (debt subtracted)', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([savings, wallet, loan])
    render(<Accounts />, { wrapper: MemoryRouter })

    expect(await screen.findByText('SCB Savings')).toBeInTheDocument()
    expect(screen.getByText('Wallet')).toBeInTheDocument()
    expect(screen.getByText('Car Loan')).toBeInTheDocument()
    // Group headers
    expect(screen.getByText('Cash')).toBeInTheDocument()
    expect(screen.getByText('Bank')).toBeInTheDocument()
    expect(screen.getByText('Debt')).toBeInTheDocument()
    // Net worth = 50000 + 2000 - 12000 = 40000
    expect(screen.getByText(/Net worth/i)).toBeInTheDocument()
    expect(screen.getByText(/฿40,000/)).toBeInTheDocument()
  })

  it('shows currentBalance (transactions applied), not the starting balance', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([
      { ...wallet, balance: 2000, currentBalance: 1755 },
    ])
    render(<Accounts />, { wrapper: MemoryRouter })
    // Shown on the row (and, with one account, the net-worth total) — never the starting 2,000.
    expect((await screen.findAllByText(/฿1,755/)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/฿2,000/)).not.toBeInTheDocument()
  })

  it('shows an empty state when there are no accounts', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([])
    render(<Accounts />, { wrapper: MemoryRouter })
    expect(await screen.findByText(/no accounts yet/i)).toBeInTheDocument()
  })

  it('creates a new account', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([])
    vi.mocked(api.createAccount).mockResolvedValue({
      id: 'new-1',
      name: 'Bangkok Bank',
      institution: 'BBL',
      type: 'bank',
      currency: 'THB',
      balance: 1000,
      currentBalance: 1000,
      createdAt: '2026-07-11T00:00:00.000Z',
    })
    const user = userEvent.setup()
    render(<Accounts />, { wrapper: MemoryRouter })
    await screen.findByText(/no accounts yet/i)

    await user.click(screen.getByRole('button', { name: /^new$/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Bangkok Bank')
    await user.type(screen.getByLabelText(/institution/i), 'BBL')
    await user.type(screen.getByLabelText(/starting balance/i), '1000')
    await user.click(screen.getByRole('button', { name: /^blue$/i }))
    await user.click(screen.getByRole('button', { name: /add account/i }))

    await waitFor(() =>
      expect(api.createAccount).toHaveBeenCalledWith({
        name: 'Bangkok Bank',
        type: 'bank',
        institution: 'BBL',
        currency: 'THB',
        balance: 1000,
        color: '#3b82f6',
      }),
    )
    expect(await screen.findByText('Bangkok Bank')).toBeInTheDocument()
  })

  it('deletes an account in one tap, sending it once the undo toast closes', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([wallet])
    vi.mocked(api.deleteAccount).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<Accounts />, { wrapper: MemoryRouter })

    await screen.findByText('Wallet')
    await user.click(screen.getByRole('button', { name: 'Delete Wallet' }))
    expect(screen.queryByText('Wallet')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/deleted “wallet”/i)
    expect(api.deleteAccount).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(api.deleteAccount).toHaveBeenCalledWith('a2'))
  })

  it('brings an account back with Undo and never calls the API', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([wallet])
    const user = userEvent.setup()
    render(<Accounts />, { wrapper: MemoryRouter })

    await screen.findByText('Wallet')
    await user.click(screen.getByRole('button', { name: 'Delete Wallet' }))
    await user.click(screen.getByRole('button', { name: /undo/i }))

    expect(screen.getByText('Wallet')).toBeInTheDocument()
    expect(api.deleteAccount).not.toHaveBeenCalled()
  })

  it('runs a delete handed over from the detail screen with an Undo window', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([savings, wallet])
    vi.mocked(api.deleteAccount).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={[{ pathname: '/accounts', state: { deleteAccountId: 'a2' } }]}>
        <Routes>
          <Route path="/accounts" element={<Accounts />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('SCB Savings')).toBeInTheDocument()
    expect(screen.queryByText('Wallet')).toBeNull()
    expect(api.deleteAccount).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /undo/i }))
    expect(await screen.findByText('Wallet')).toBeInTheDocument()
    expect(api.deleteAccount).not.toHaveBeenCalled()
  })

  describe('reorder', () => {
    const kbank = { ...savings, id: 'a4', name: 'KBank', createdAt: '2026-07-02T00:00:00.000Z' }

    const names = () =>
      screen.getAllByText(/^(SCB Savings|KBank|Wallet|TTB)$/).map((el) => el.textContent)

    it('moves an account within its group and saves the group order', async () => {
      vi.mocked(api.listAccounts).mockResolvedValue([wallet, savings, kbank])
      vi.mocked(api.reorderAccounts).mockResolvedValue([wallet, kbank, savings])
      const user = userEvent.setup()
      render(<Accounts />, { wrapper: MemoryRouter })
      await screen.findByText('KBank')

      await user.click(screen.getByRole('button', { name: /reorder/i }))
      // Edit/delete give way to move buttons; first/last can't go further.
      expect(screen.queryByRole('button', { name: /edit kbank/i })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /move scb savings up/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /move kbank down/i })).toBeDisabled()

      await user.click(screen.getByRole('button', { name: /move kbank up/i }))
      expect(api.reorderAccounts).toHaveBeenCalledWith(['a4', 'a1'])
      await waitFor(() => expect(names()).toEqual(['Wallet', 'KBank', 'SCB Savings']))

      await user.click(screen.getByRole('button', { name: /done/i }))
      expect(screen.getByRole('button', { name: /edit kbank/i })).toBeInTheDocument()
    })

    it('puts the old order back when saving fails', async () => {
      vi.mocked(api.listAccounts).mockResolvedValue([savings, kbank])
      vi.mocked(api.reorderAccounts).mockRejectedValue(new Error('offline'))
      const user = userEvent.setup()
      render(<Accounts />, { wrapper: MemoryRouter })
      await screen.findByText('KBank')

      await user.click(screen.getByRole('button', { name: /reorder/i }))
      await user.click(screen.getByRole('button', { name: /move scb savings down/i }))

      expect(await screen.findByRole('alert')).toHaveTextContent(/could not save the order/i)
      expect(names()).toEqual(['SCB Savings', 'KBank'])
    })

    it('hides Reorder when no type group has two accounts', async () => {
      vi.mocked(api.listAccounts).mockResolvedValue([wallet, savings])
      render(<Accounts />, { wrapper: MemoryRouter })
      await screen.findByText('Wallet')
      expect(screen.queryByRole('button', { name: /reorder/i })).not.toBeInTheDocument()
    })

    it("doesn't bring back an account whose delete is waiting to be undone", async () => {
      const third = { ...savings, id: 'a5', name: 'TTB', createdAt: '2026-07-03T00:00:00.000Z' }
      vi.mocked(api.listAccounts).mockResolvedValue([savings, kbank, third])
      // The server still has all three until the undo window ends.
      vi.mocked(api.reorderAccounts).mockResolvedValue([kbank, savings, third])
      const user = userEvent.setup()
      render(<Accounts />, { wrapper: MemoryRouter })
      await screen.findByText('TTB')

      await user.click(screen.getByRole('button', { name: 'Delete TTB' }))
      await user.click(screen.getByRole('button', { name: /reorder/i }))
      await user.click(screen.getByRole('button', { name: /move kbank up/i }))

      await waitFor(() => expect(api.reorderAccounts).toHaveBeenCalledWith(['a4', 'a1']))
      expect(screen.queryByText('TTB')).not.toBeInTheDocument()
      expect(names()).toEqual(['KBank', 'SCB Savings'])
    })

    it('moves an account to the end of its new group when its type changes', async () => {
      vi.mocked(api.listAccounts).mockResolvedValue([wallet, savings, kbank])
      vi.mocked(api.updateAccount).mockResolvedValue({ ...wallet, type: 'bank' })
      const user = userEvent.setup()
      render(<Accounts />, { wrapper: MemoryRouter })
      await screen.findByText('Wallet')

      await user.click(screen.getByRole('button', { name: /edit wallet/i }))
      await user.click(screen.getByRole('button', { name: /^bank$/i }))
      await user.click(screen.getByRole('button', { name: /save changes/i }))

      await waitFor(() => expect(names()).toEqual(['SCB Savings', 'KBank', 'Wallet']))
    })
  })

  it('clears a picked colour back to automatic', async () => {
    const blue = { ...wallet, color: '#3b82f6' }
    vi.mocked(api.listAccounts).mockResolvedValue([blue])
    vi.mocked(api.updateAccount).mockResolvedValue({ ...blue, color: null })
    const user = userEvent.setup()
    render(<Accounts />, { wrapper: MemoryRouter })
    await screen.findByText('Wallet')

    await user.click(screen.getByRole('button', { name: /edit wallet/i }))
    expect(screen.getByRole('button', { name: /^blue$/i })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /auto colour/i }))
    expect(screen.getByRole('button', { name: /auto colour/i })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() =>
      expect(api.updateAccount).toHaveBeenCalledWith('a2', expect.objectContaining({ color: null })),
    )
  })
})
