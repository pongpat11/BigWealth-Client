import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QuickAddProvider as QuickAdd, useQuickAdd } from './QuickAdd'
import * as api from '@/lib/transactions'
import * as categoriesApi from '@/lib/categories'
import * as accountsApi from '@/lib/accounts'
import * as labelsApi from '@/lib/labels'
import { saveQuickAddPrefs } from '@/lib/quickAdd'
import { useTransactionChanges, type TransactionChange } from '@/lib/transactionEvents'

vi.mock('@/lib/transactions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/transactions')>()),
  listTransactionPage: vi.fn(),
  createTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
}))
vi.mock('@/lib/categories', () => ({ listCategories: vi.fn() }))
vi.mock('@/lib/accounts', () => ({ listAccounts: vi.fn() }))
vi.mock('@/lib/labels', () => ({ listLabels: vi.fn() }))

const account = (id: string, name: string) => ({
  id,
  name,
  institution: null,
  type: 'bank' as const,
  currency: 'THB' as const,
  balance: 0,
  currentBalance: 0,
  createdAt: '',
})

const category = (id: string, name: string) => ({
  id,
  name,
  kind: 'expense' as const,
  parentId: null,
  icon: 'Coffee',
  color: '#a16207',
  isDefault: true,
})

const latte = {
  id: 'x',
  type: 'expense' as const,
  amount: 65,
  currency: 'THB',
  categoryId: 'coffee',
  subCategoryId: null,
  category: { id: 'coffee', name: 'Coffee', kind: 'expense' as const, icon: 'Coffee', color: '#a16207' },
  subCategory: null,
  accountId: 'kbank',
  account: { id: 'kbank', name: 'KBank', type: 'bank' as const },
  note: 'Latte',
  date: '2026-11-20T02:00:00.000Z',
  timezone: 'Asia/Bangkok',
  createdAt: '2026-11-20T02:00:00.000Z',
  labels: [],
}

describe('QuickAdd', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([
      account('cash', 'Cash'),
      account('kbank', 'KBank'),
    ])
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      category('food', 'Food'),
      category('coffee', 'Coffee'),
    ])
    vi.mocked(api.listTransactionPage).mockResolvedValue({
      items: [latte, { ...latte, id: 'y' }],
      nextCursor: null,
    })
    vi.mocked(api.createTransaction).mockImplementation(async (input) => ({
      ...latte,
      id: 'new',
      amount: input.amount,
    }))
    vi.mocked(api.deleteTransaction).mockResolvedValue()
    vi.mocked(labelsApi.listLabels).mockResolvedValue([
      { id: 'work', name: 'Work', color: '#2563eb', isDefault: false },
    ])
  })

  it('saves an expense from the keypad with the most used account preselected', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<QuickAdd onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    const dialog = await screen.findByRole('dialog', { name: 'Quick add' })
    for (const k of ['1', '2', '0']) await user.click(screen.getByRole('button', { name: k }))
    expect(screen.getByRole('status', { name: 'Amount' })).toHaveTextContent('−฿120')

    // Coffee is used most, so it comes first; KBank is the default account.
    await user.click(await screen.findByRole('button', { name: 'Coffee' }))
    // The account sits in the row of chips under the categories.
    await user.click(screen.getByRole('button', { name: 'Account: KBank' }))
    expect(screen.getByRole('button', { name: 'KBank' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(api.createTransaction).toHaveBeenCalled())
    expect(api.createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'expense', amount: 120, categoryId: 'coffee', accountId: 'kbank', currency: 'THB' }),
    )
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Saved ฿120')).toBeInTheDocument()
  })

  it('asks for an amount and a category first', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await user.click(await screen.findByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount greater than 0.')
    await user.click(screen.getByRole('button', { name: '5' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a category.')
    expect(api.createTransaction).not.toHaveBeenCalled()
  })

  it('repeats a frequent entry in one tap, and Undo deletes it', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<QuickAdd onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await user.click(await screen.findByRole('button', { name: /Add Latte ฿65 again/ }))

    await waitFor(() => expect(api.createTransaction).toHaveBeenCalledTimes(1))
    expect(api.createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 65, note: 'Latte', categoryId: 'coffee', accountId: 'kbank' }),
    )
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(api.deleteTransaction).toHaveBeenCalledWith('new'))
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('types amounts with the physical keyboard and saves on Enter', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await user.click(await screen.findByRole('button', { name: 'Food' }))
    screen.getByRole('dialog').querySelector('form')!.focus()
    await user.keyboard('45.5')
    expect(screen.getByRole('status', { name: 'Amount' })).toHaveTextContent('฿45.5')
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 45.5, categoryId: 'food' }),
      ),
    )
  })

  it('adds labels and switches currency when no account is picked', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await user.click(await screen.findByRole('button', { name: 'Food' }))
    await user.click(screen.getByRole('button', { name: 'Account: KBank' }))
    await user.click(screen.getByRole('button', { name: 'No account' }))
    expect(screen.getByRole('button', { name: 'Account: No account' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Currency' }))
    await user.click(screen.getByRole('button', { name: '9' }))
    expect(screen.getByRole('status', { name: 'Amount' })).toHaveTextContent('$9')
    await user.click(screen.getByRole('button', { name: 'Labels' }))
    await user.click(screen.getByRole('button', { name: 'Work' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'USD', accountId: undefined, labelIds: ['work'] }),
      ),
    )
  })

  it('hides the currency switch when an account sets it', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    expect(await screen.findByRole('button', { name: 'Account: KBank' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Currency' })).not.toBeInTheDocument()
  })

  it('guesses the category from the note until you pick one', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await screen.findByRole('button', { name: 'Coffee' })
    await user.click(screen.getByRole('button', { name: '8' }))
    await user.click(screen.getByRole('button', { name: '0' }))

    // "la" matches the Latte entries, filed under Coffee.
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'la')
    expect(screen.getByRole('button', { name: 'Coffee' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Category guessed from your note')).toBeInTheDocument()

    // Your own pick wins over the guess.
    await user.click(screen.getByRole('button', { name: 'Food' }))
    expect(screen.queryByText('Category guessed from your note')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 80, note: 'la', categoryId: 'food' }),
      ),
    )
  })

  it('saves and closes on Enter in the note, as a plain Save', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    const dialog = await screen.findByRole('dialog', { name: 'Quick add' })
    await user.click(await screen.findByRole('button', { name: 'Coffee' }))
    await user.click(screen.getByRole('button', { name: '4' }))
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Tea{Enter}')
    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: 4, note: 'Tea' })),
    )
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })

  it('leaves out a guessed sub-category that no longer exists', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue({
      items: [{ ...latte, subCategoryId: 'gone' }, { ...latte, id: 'y', subCategoryId: 'gone' }],
      nextCursor: null,
    })
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await screen.findByRole('button', { name: 'Coffee' })
    await user.click(screen.getByRole('button', { name: '3' }))
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'lat')
    expect(screen.getByRole('button', { name: 'Coffee' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: 'coffee', subCategoryId: undefined }),
      ),
    )
  })

  it('saves and stays open for the next entry, with its own Undo', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<QuickAdd onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    const dialog = await screen.findByRole('dialog', { name: 'Quick add' })
    await user.click(await screen.findByRole('button', { name: 'Coffee' }))
    await user.click(screen.getByRole('button', { name: '6' }))
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Mocha')
    await user.click(screen.getByRole('button', { name: 'Save + add another' }))

    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 6, note: 'Mocha', categoryId: 'coffee', accountId: 'kbank' }),
      ),
    )
    // Still open, cleared for the next one; the account stays.
    expect(dialog).toBeInTheDocument()
    expect(await within(dialog).findByText(/Saved ฿6/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Amount' })).toHaveTextContent('฿0')
    expect(screen.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Coffee' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Account: KBank' })).toBeInTheDocument()
    expect(onChange).toHaveBeenCalledTimes(1)

    await user.click(within(dialog).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(api.deleteTransaction).toHaveBeenCalledWith('new'))

    // The plain Save still closes the sheet.
    await user.click(screen.getByRole('button', { name: 'Coffee' }))
    await user.click(screen.getByRole('button', { name: '7' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })

  it('opens from any screen through useQuickAdd', async () => {
    function Screen() {
      const open = useQuickAdd()
      return <button onClick={() => open?.()}>Add</button>
    }
    const user = userEvent.setup()
    render(
      <QuickAdd onChange={() => {}}>
        <Screen />
      </QuickAdd>,
    )
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('dialog', { name: 'Quick add' })).toBeInTheDocument()
  })

  it("doesn't default a transfer to the same account on both sides", async () => {
    // Remembered: KBank as the source, and KBank as the last destination
    // (e.g. after the old source was deleted).
    saveQuickAddPrefs({ type: 'transfer', account: { transfer: 'kbank' }, toAccount: 'kbank' })
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    const from = await screen.findAllByRole('button', { name: 'KBank' })
    expect(from[0]).toHaveAttribute('aria-pressed', 'true')
    // To falls back to Nowhere instead of KBank → KBank.
    const nowhere = screen.getAllByRole('button', { name: 'Nowhere' })
    expect(nowhere[nowhere.length - 1]).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '5' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'transfer', accountId: 'kbank', toAccountId: undefined }),
      ),
    )
  })

  it('saves a frequent entry once even when tapped twice quickly', async () => {
    let finish: (tx: api.Transaction) => void = () => {}
    vi.mocked(api.createTransaction).mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    )
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    const fav = await screen.findByRole('button', { name: /Add Latte ฿65 again/ })
    act(() => {
      fav.click()
      fav.click()
    })
    await act(async () => finish({ ...latte, id: 'new' }))
    expect(api.createTransaction).toHaveBeenCalledTimes(1)
  })

  it('keeps the + button available while the Undo toast shows', async () => {
    const user = userEvent.setup()
    render(<QuickAdd onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await user.click(await screen.findByRole('button', { name: /Add Latte ฿65 again/ }))
    await screen.findByRole('button', { name: 'Undo' })
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    expect(await screen.findByRole('dialog', { name: 'Quick add' })).toBeInTheDocument()
  })

  it('lets a listening screen update in place instead of reloading', async () => {
    const changes: TransactionChange[] = []
    function Screen() {
      useTransactionChanges((c) => changes.push(c))
      return null
    }
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(
      <QuickAdd onChange={onChange}>
        <Screen />
      </QuickAdd>,
    )
    await user.click(screen.getByRole('button', { name: 'Quick add' }))
    await user.click(await screen.findByRole('button', { name: /Add Latte ฿65 again/ }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(changes.map((c) => c.kind)).toEqual(['created', 'deleted']))
    expect(onChange).not.toHaveBeenCalled()
  })
})
