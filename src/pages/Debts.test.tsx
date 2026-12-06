import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Debts } from './Debts'
import * as api from '@/lib/accounts'
import type { Account } from '@/lib/accounts'

vi.mock('@/lib/accounts', () => ({
  listAccounts: vi.fn(),
  createAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
}))

const debt = (over: Partial<Account>): Account => ({
  id: 'x',
  name: 'Debt',
  institution: null,
  type: 'debt',
  currency: 'THB',
  balance: 0,
  currentBalance: 0,
  interestRate: null,
  minPayment: null,
  originalAmount: null,
  createdAt: '2026-07-01T00:00:00.000Z',
  ...over,
})

const car = debt({
  id: 'car',
  name: 'Car Loan',
  institution: 'TTB',
  balance: 285000,
  currentBalance: 285000,
  interestRate: 3.2,
  minPayment: 8900,
  originalAmount: 480000,
})
const card = debt({
  id: 'card',
  name: 'Credit Card',
  balance: 32500,
  currentBalance: 32500,
  interestRate: 16,
  minPayment: 3250,
})
const savings = debt({ id: 'bank', name: 'Savings', type: 'bank', currentBalance: 50000 })

const order = () =>
  screen.getAllByRole('button', { name: /^edit debt/i }).map((b) => b.getAttribute('aria-label'))

describe('Debts page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists only debt accounts with totals, terms and payoff progress', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([savings, car, card])
    render(<Debts />)

    expect(await screen.findByText('Car Loan')).toBeInTheDocument()
    expect(screen.queryByText('Savings')).not.toBeInTheDocument()
    expect(screen.getByText('฿317,500')).toBeInTheDocument() // total owed
    expect(screen.getByText('Minimum payments ฿12,150/mo')).toBeInTheDocument()
    expect(screen.getByText('41% paid off · ฿480,000 borrowed')).toBeInTheDocument()
    expect(screen.getByText(/^3\.2% · ฿8,900\/mo · Paid off /)).toBeInTheDocument()
    // Only the 16% card is flagged.
    expect(screen.getAllByText('High interest')).toHaveLength(1)
  })

  it('shows when the debts are paid off and what the interest costs', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([car, card])
    const user = userEvent.setup()
    render(<Debts />)

    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent(/Debt-free by/)
    const months = () => Number(/(\d+) months/.exec(status.textContent ?? '')![1])
    const before = months()
    // Avalanche (the default) is never more expensive than snowball.
    expect(status).toHaveTextContent(/less than Snowball|Same as Snowball/)

    await user.type(screen.getByLabelText(/extra per month/i), '10000')
    expect(months()).toBeLessThan(before)
  })

  it('leaves debts without a rate or minimum out of the plan and says so', async () => {
    const noRate = debt({ id: 'n', name: 'Family loan', currentBalance: 50_000, minPayment: 2_000 })
    vi.mocked(api.listAccounts).mockResolvedValue([card, noRate])
    render(<Debts />)

    expect(await screen.findByText(/Planned debts paid off by/)).toBeInTheDocument()
    expect(screen.getByText(/Not in the payoff plan yet/)).toHaveTextContent('Family loan')
  })

  it('explains the missing plan when no debt can be planned', async () => {
    const noMin = debt({ id: 'n', name: 'Family loan', currentBalance: 50_000, interestRate: 0 })
    vi.mocked(api.listAccounts).mockResolvedValue([noMin])
    render(<Debts />)

    expect(await screen.findByText(/Not in the payoff plan yet/)).toHaveTextContent('Family loan')
    expect(screen.queryByLabelText(/extra per month/i)).toBeNull()
  })

  it('warns when payments never cover the interest', async () => {
    const loanShark = debt({
      id: 'x',
      name: 'Loan',
      currentBalance: 100_000,
      interestRate: 60,
      minPayment: 1_000,
    })
    vi.mocked(api.listAccounts).mockResolvedValue([loanShark])
    render(<Debts />)
    expect(await screen.findByRole('status')).toHaveTextContent(/never get paid off/i)
  })

  it('orders by highest rate (avalanche) or smallest balance (snowball)', async () => {
    const student = debt({ id: 's', name: 'Student Loan', currentBalance: 9000, interestRate: 1 })
    vi.mocked(api.listAccounts).mockResolvedValue([car, student, card])
    const user = userEvent.setup()
    render(<Debts />)
    await screen.findByText('Car Loan')

    expect(order()).toEqual([
      'Edit debt Credit Card',
      'Edit debt Car Loan',
      'Edit debt Student Loan',
    ])

    await user.click(screen.getByRole('button', { name: 'Snowball' }))
    expect(order()).toEqual([
      'Edit debt Student Loan',
      'Edit debt Credit Card',
      'Edit debt Car Loan',
    ])
  })

  it('shows an empty state when there are no debts', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([savings])
    render(<Debts />)
    expect(await screen.findByText(/no debts tracked/i)).toBeInTheDocument()
  })

  it('adds a debt as a THB debt account with its loan details', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([])
    vi.mocked(api.createAccount).mockResolvedValue(card)
    const user = userEvent.setup()
    render(<Debts />)
    await screen.findByText(/no debts tracked/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.type(screen.getByLabelText('Name'), 'Credit Card')
    await user.type(screen.getByLabelText('Amount owed'), '32500')
    await user.type(screen.getByLabelText(/interest rate/i), '16')
    await user.click(screen.getByRole('button', { name: /add debt/i }))

    await waitFor(() =>
      expect(api.createAccount).toHaveBeenCalledWith({
        name: 'Credit Card',
        institution: '',
        type: 'debt',
        currency: 'THB',
        balance: 32500,
        interestRate: 16,
        minPayment: null,
        originalAmount: null,
        debtKind: 'loan',
        dueDay: null,
      }),
    )
    expect(await screen.findByText('Credit Card')).toBeInTheDocument()
  })

  it('adds a credit card with its limit, statement day and due day', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([])
    vi.mocked(api.createAccount).mockImplementation(async (input) =>
      debt({ ...input, id: 'new', currentBalance: input.balance ?? 0 } as Partial<Account>),
    )
    const user = userEvent.setup()
    render(<Debts />)

    await user.click(await screen.findByRole('button', { name: /^add$/i }))
    await user.click(screen.getByRole('button', { name: 'Credit card' }))
    expect(screen.queryByLabelText('Originally borrowed')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), 'KBank Platinum')
    await user.type(screen.getByLabelText('Amount owed'), '20000')
    await user.type(screen.getByLabelText('Credit limit'), '80000')
    await user.type(screen.getByLabelText('Statement day'), '25')
    await user.type(screen.getByLabelText('Payment due day'), '15')
    await user.click(screen.getByRole('button', { name: /add debt/i }))

    await waitFor(() =>
      expect(api.createAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          debtKind: 'credit_card',
          creditLimit: 80000,
          statementDay: 25,
          dueDay: 15,
        }),
      ),
    )
    expect(vi.mocked(api.createAccount).mock.calls[0][0]).not.toHaveProperty('originalAmount')
    expect(await screen.findByText('25% of ฿80,000 limit used')).toBeInTheDocument()
    expect(screen.getByText(/Due \d+/)).toBeInTheDocument()
  })

  it('rejects a due day outside 1-31', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([card])
    const user = userEvent.setup()
    render(<Debts />)

    await user.click(await screen.findByRole('button', { name: /edit debt credit card/i }))
    await user.type(screen.getByLabelText('Payment due day'), '32')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/1 to 31/)
    expect(api.updateAccount).not.toHaveBeenCalled()
  })

  it('rejects an interest rate above 100', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([card])
    const user = userEvent.setup()
    render(<Debts />)

    await user.click(await screen.findByRole('button', { name: /edit debt credit card/i }))
    const rate = screen.getByLabelText(/interest rate/i)
    await user.clear(rate)
    await user.type(rate, '160')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/between 0 and 100/i)
    expect(api.updateAccount).not.toHaveBeenCalled()
  })

  it('clears a loan detail by emptying its field', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([card])
    vi.mocked(api.updateAccount).mockResolvedValue({ ...card, minPayment: null })
    const user = userEvent.setup()
    render(<Debts />)

    await user.click(await screen.findByRole('button', { name: /edit debt credit card/i }))
    await user.clear(screen.getByLabelText(/minimum payment/i))
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() =>
      expect(api.updateAccount).toHaveBeenCalledWith(
        'card',
        expect.objectContaining({ minPayment: null, interestRate: 16 }),
      ),
    )
  })

  it('deletes a debt in one tap with an undo window', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([card])
    vi.mocked(api.deleteAccount).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<Debts />)

    await user.click(await screen.findByRole('button', { name: /edit debt credit card/i }))
    await user.click(screen.getByRole('button', { name: /delete debt/i }))
    expect(await screen.findByText(/no debts tracked/i)).toBeInTheDocument()
    expect(api.deleteAccount).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(api.deleteAccount).toHaveBeenCalledWith('card'))
  })

  it('keeps the amount borrowed when a loan is switched to a credit card', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue([car])
    vi.mocked(api.updateAccount).mockResolvedValue({ ...car, debtKind: 'credit_card' })
    const user = userEvent.setup()
    render(<Debts />)

    await user.click(await screen.findByRole('button', { name: /edit debt car loan/i }))
    await user.click(screen.getByRole('button', { name: 'Credit card' }))
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => expect(api.updateAccount).toHaveBeenCalled())
    const [, payload] = vi.mocked(api.updateAccount).mock.calls[0]
    expect(payload).toMatchObject({ debtKind: 'credit_card', creditLimit: null, statementDay: null })
    expect(payload).not.toHaveProperty('originalAmount')
  })
})
