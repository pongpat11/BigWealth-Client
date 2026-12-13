import { act, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Transactions } from './Transactions'
import { QuickAddProvider } from '@/components/QuickAdd'
import { announceTransactionChange } from '@/lib/transactionEvents'
import * as api from '@/lib/transactions'
import * as labelsApi from '@/lib/labels'
import * as categoriesApi from '@/lib/categories'
import * as accountsApi from '@/lib/accounts'

vi.mock('@/lib/transactions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/transactions')>()),
  listTransactionPage: vi.fn(),
  createTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  deleteTransactions: vi.fn(),
}))

vi.mock('@/lib/labels', () => ({ listLabels: vi.fn() }))
vi.mock('@/lib/categories', () => ({ listCategories: vi.fn() }))
vi.mock('@/lib/accounts', () => ({ listAccounts: vi.fn() }))

const kbank = {
  id: 'kbank',
  name: 'KBank Savings',
  institution: 'Kasikornbank',
  type: 'bank' as const,
  currency: 'THB' as const,
  balance: 50000,
  currentBalance: 50000,
  createdAt: new Date().toISOString(),
}

const foodCategory = {
  id: 'food',
  name: 'Food & Dining',
  kind: 'expense' as const,
  parentId: null,
  icon: 'UtensilsCrossed',
  color: '#f59e0b',
  isDefault: true,
}

const sample = {
  id: '1',
  type: 'expense' as const,
  amount: 185,
  currency: 'THB',
  categoryId: 'food',
  subCategoryId: null,
  category: { id: 'food', name: 'Food & Dining', kind: 'expense' as const, icon: 'UtensilsCrossed', color: '#f59e0b' },
  subCategory: null,
  accountId: null,
  account: null,
  note: 'Lunch — som tam',
  date: new Date().toISOString(),
  timezone: 'Asia/Bangkok',
  createdAt: new Date().toISOString(),
  labels: [],
}

const page = (items: api.Transaction[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
})

function renderPage(url = '/transactions') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Transactions />
    </MemoryRouter>,
  )
}

/** Choose a type in the filter sheet and close it. */
async function pickType(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole('button', { name: /^filters/i }))
  const sheet = within(screen.getByRole('dialog', { name: 'Filters' }))
  await user.click(sheet.getByRole('button', { name }))
  await user.click(sheet.getByRole('button', { name: 'Show results' }))
}

describe('Transactions page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(labelsApi.listLabels).mockResolvedValue([])
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([foodCategory])
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([])
  })

  it('renders fetched transactions with their category', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    renderPage()
    expect(await screen.findByText('Lunch — som tam')).toBeInTheDocument()
    expect(screen.getByText(/Food & Dining/)).toBeInTheDocument()
  })

  it('filters by a label from the URL (as Reports links do)', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(labelsApi.listLabels).mockResolvedValue([
      { id: 'trip', name: 'Trip', color: '#3b82f6' } as never,
    ])
    renderPage('/transactions?type=expense&label=trip&from=2026-05-01&to=2026-07-20')

    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'expense', labelId: 'trip' }),
      ),
    )
    // Counted as an active filter alongside the type and dates, and shown as a chip.
    expect(await screen.findByText('(4)')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Remove filter: Trip' })).toBeInTheDocument()
  })

  it('clears the filter chips without clearing the search', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    const user = userEvent.setup()
    renderPage('/transactions?q=grab&type=expense&currency=THB')
    await user.click(await screen.findByRole('button', { name: 'Clear all' }))

    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'grab', type: undefined, currency: undefined }),
      ),
    )
    expect(screen.getByRole('searchbox', { name: 'Search notes' })).toHaveValue('grab')
    expect(screen.queryByRole('button', { name: /Remove filter/ })).not.toBeInTheDocument()
  })

  it('keeps a THB-only filter from a report link, and an unknown label visible', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(labelsApi.listLabels).mockResolvedValue([])
    const user = userEvent.setup()
    renderPage('/transactions?type=expense&label=gone&currency=THB')

    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenCalledWith(
        expect.objectContaining({ labelId: 'gone', currency: 'THB' }),
      ),
    )
    await user.click(screen.getByRole('button', { name: /^filters/i }))
    expect(await screen.findByLabelText('Currency')).toHaveValue('THB')
    const label = screen.getByLabelText('With label')
    expect(label).toHaveValue('gone')
    expect(within(label).getByRole('option', { name: 'Unknown label' })).toBeInTheDocument()
  })

  it('shows the empty state when there are none', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    renderPage()
    expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument()
  })

  it('opens quick add from Add inside the app shell', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <QuickAddProvider onChange={() => {}}>
          <Transactions />
        </QuickAddProvider>
      </MemoryRouter>,
    )
    await screen.findByText(/no transactions yet/i)
    // The shell's + covers adding, so the header has no Add of its own.
    expect(screen.queryByRole('button', { name: /^add$/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add transaction' }))
    expect(await screen.findByRole('dialog', { name: 'Quick add' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'New transaction' })).not.toBeInTheDocument()
  })

  it('updates the list in place after a quick add and its Undo', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    renderPage()
    await screen.findByText('Lunch — som tam')
    const added = { ...sample, id: '9', note: 'Iced latte' }
    let handled = false
    act(() => {
      handled = announceTransactionChange({ kind: 'created', tx: added })
    })
    expect(handled).toBe(true)
    expect(screen.getByText('Iced latte')).toBeInTheDocument()
    act(() => {
      announceTransactionChange({ kind: 'deleted', tx: added })
    })
    expect(screen.queryByText('Iced latte')).not.toBeInTheDocument()
    expect(api.listTransactionPage).toHaveBeenCalledTimes(1)
  })

  it('adds a transaction with a categoryId and timezone', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(api.createTransaction).mockResolvedValue({ ...sample, id: '2', note: 'Coffee', amount: 120 })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/no transactions yet/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.type(screen.getByLabelText(/amount/i), '120')
    await user.selectOptions(await screen.findByLabelText('Category'), 'food')
    await user.click(screen.getByRole('button', { name: /add transaction/i }))

    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          categoryId: 'food',
          amount: 120,
          currency: 'THB',
          timezone: expect.any(String),
        }),
      ),
    )
    expect(await screen.findByText('Coffee')).toBeInTheDocument()
  })

  it('edits a transaction by clicking its row', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    vi.mocked(api.updateTransaction).mockResolvedValue({ ...sample, note: 'Dinner', amount: 300 })
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /lunch — som tam/i }))
    expect(screen.getByText(/edit transaction/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => expect(api.updateTransaction).toHaveBeenCalledWith('1', expect.any(Object)))
    expect(await screen.findByText('Dinner')).toBeInTheDocument()
  })

  it('deletes a transaction in one tap from the edit sheet', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    vi.mocked(api.deleteTransaction).mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /lunch — som tam/i }))
    expect(screen.getByRole('dialog', { name: /edit transaction/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /delete transaction/i }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument()
    expect(api.deleteTransaction).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(api.deleteTransaction).toHaveBeenCalledWith('1'))
  })

  it('deletes several selected transactions at once, with Undo', async () => {
    const second = { ...sample, id: '2', note: 'Coffee' }
    const third = { ...sample, id: '3', note: 'Taxi' }
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample, second, third]))
    vi.mocked(api.deleteTransactions).mockResolvedValue(2)
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /select transactions/i }))
    await user.click(screen.getByRole('checkbox', { name: /lunch — som tam/i }))
    await user.click(screen.getByRole('checkbox', { name: /coffee/i }))
    // Select mode doesn't open the editor.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('2 selected')).toBeInTheDocument()

    // Undo puts both back without calling the API.
    await user.click(screen.getByRole('button', { name: /delete selected/i }))
    expect(screen.queryByText('Coffee')).not.toBeInTheDocument()
    expect(screen.getByText('Taxi')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /undo/i }))
    expect(screen.getByText('Coffee')).toBeInTheDocument()
    expect(api.deleteTransactions).not.toHaveBeenCalled()

    // Select all, delete, and let it go through.
    await user.click(screen.getByRole('button', { name: /select transactions/i }))
    await user.click(screen.getByRole('button', { name: /select all/i }))
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /delete selected/i }))
    expect(screen.getByText('3 transactions deleted')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))
    await waitFor(() => expect(api.deleteTransactions).toHaveBeenCalledTimes(1))
    expect(vi.mocked(api.deleteTransactions).mock.calls[0][0].sort()).toEqual(['1', '2', '3'])
  })

  it('keeps deleted rows hidden when the filters change before the delete is sent', async () => {
    const income = { ...sample, id: '2', type: 'income' as const, note: 'Salary' }
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample, income]))
    vi.mocked(api.deleteTransactions).mockResolvedValue(1)
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /select transactions/i }))
    await user.click(screen.getByRole('checkbox', { name: /lunch — som tam/i }))
    await user.click(screen.getByRole('button', { name: /delete selected/i }))
    // The server hasn't been told yet, so the next fetch still returns the row.
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    await pickType(user, /^expense$/i)
    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'expense' }),
      ),
    )
    expect(await screen.findByText(/no transactions match/i)).toBeInTheDocument()
    expect(screen.queryByText(/lunch — som tam/i)).not.toBeInTheDocument()
  })

  it('Undo puts back only the rows the current view shows', async () => {
    const income = { ...sample, id: '2', type: 'income' as const, note: 'Salary' }
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample, income]))
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /select transactions/i }))
    await user.click(screen.getByRole('button', { name: /select all/i }))
    await user.click(screen.getByRole('button', { name: /delete selected/i }))
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([income]))
    await pickType(user, /^income$/i)
    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'income' }),
      ),
    )
    await user.click(screen.getByRole('button', { name: /undo/i }))
    expect(await screen.findByText('Salary')).toBeInTheDocument()
    expect(screen.queryByText(/lunch — som tam/i)).not.toBeInTheDocument()
    expect(api.deleteTransactions).not.toHaveBeenCalled()
  })

  it('loads the next page instead of the empty state when a delete clears the loaded rows', async () => {
    const older = { ...sample, id: '9', note: 'Older one' }
    vi.mocked(api.listTransactionPage).mockImplementation(async (_f, cursor) =>
      cursor ? page([older]) : page([sample], '1'),
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /select transactions/i }))
    await user.click(screen.getByRole('button', { name: /select all/i }))
    await user.click(screen.getByRole('button', { name: /delete selected/i }))
    expect(await screen.findByText('Older one')).toBeInTheDocument()
    expect(screen.queryByText(/no transactions yet/i)).not.toBeInTheDocument()
    expect(api.listTransactionPage).toHaveBeenLastCalledWith(expect.anything(), '1')
  })

  it('closes the edit sheet with Escape', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /lunch — som tam/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('marks a row that has labels', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([
      { ...sample, labels: [{ id: 'l1', name: 'Work', color: '#6366f1' }] },
    ]))
    renderPage()
    expect(await screen.findByLabelText('Labels: Work')).toBeInTheDocument()
  })

  it('toggles a label in the form and includes it when saving', async () => {
    vi.mocked(labelsApi.listLabels).mockResolvedValue([
      { id: 'l1', name: 'Work', color: '#6366f1', isDefault: true },
    ])
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(api.createTransaction).mockResolvedValue({ ...sample, id: '2', note: 'Coffee' })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/no transactions yet/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.type(screen.getByLabelText(/amount/i), '120')
    await user.selectOptions(await screen.findByLabelText('Category'), 'food')
    await user.click(await screen.findByRole('button', { name: /^work$/i }))
    await user.click(screen.getByRole('button', { name: /add transaction/i }))

    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ labelIds: ['l1'] }),
      ),
    )
  })

  it('shows the account name on a transaction row', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([
      { ...sample, accountId: 'kbank', account: { id: 'kbank', name: 'KBank Savings', type: 'bank' } },
    ]))
    renderPage()
    expect(await screen.findByText(/KBank Savings/)).toBeInTheDocument()
  })

  it('records a transfer between two accounts without a category', async () => {
    const cash = { ...kbank, id: 'cash', name: 'Cash Wallet', institution: null, type: 'cash' as const }
    const usd = { ...kbank, id: 'ibkr', name: 'IBKR', institution: null, currency: 'USD' as const }
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([kbank, cash, usd])
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(api.createTransaction).mockResolvedValue({
      ...sample,
      id: '3',
      type: 'transfer',
      note: null,
      categoryId: null,
      category: null,
      accountId: 'kbank',
      account: { id: 'kbank', name: 'KBank Savings', type: 'bank' },
      toAccountId: 'cash',
      toAccount: { id: 'cash', name: 'Cash Wallet', type: 'cash' },
    })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/no transactions yet/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    const sheet = screen.getByRole('dialog')
    await user.click(within(sheet).getByRole('button', { name: /^transfer$/i }))
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/amount/i), '2000')
    await user.selectOptions(await screen.findByLabelText('From account'), 'kbank')
    // The source account and other-currency accounts are not destinations.
    const to = screen.getByLabelText('To account')
    expect(within(to).queryByRole('option', { name: /KBank/ })).not.toBeInTheDocument()
    expect(within(to).queryByRole('option', { name: /IBKR/ })).not.toBeInTheDocument()
    await user.selectOptions(to, 'cash')
    await user.click(screen.getByRole('button', { name: /add transaction/i }))

    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'transfer', amount: 2000, accountId: 'kbank', toAccountId: 'cash' }),
      ),
    )
    expect(vi.mocked(api.createTransaction).mock.calls[0][0]).not.toHaveProperty('categoryId')
    expect(await screen.findByText(/KBank Savings → Cash Wallet/)).toBeInTheDocument()
  })

  it('records a transfer from nowhere into an account', async () => {
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([kbank])
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(api.createTransaction).mockResolvedValue({
      ...sample,
      id: '4',
      type: 'transfer',
      note: null,
      categoryId: null,
      category: null,
      accountId: null,
      account: null,
      toAccountId: 'kbank',
      toAccount: { id: 'kbank', name: 'KBank Savings', type: 'bank' },
    })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/no transactions yet/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^transfer$/i }))
    await user.type(screen.getByLabelText(/amount/i), '1000')
    // Both sides start as Nowhere: saving needs at least one account.
    await user.click(screen.getByRole('button', { name: /add transaction/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least one side/i)

    await user.selectOptions(await screen.findByLabelText('To account'), 'kbank')
    await user.click(screen.getByRole('button', { name: /add transaction/i }))

    await waitFor(() => expect(api.createTransaction).toHaveBeenCalled())
    const input = vi.mocked(api.createTransaction).mock.calls[0][0]
    expect(input).toMatchObject({ type: 'transfer', toAccountId: 'kbank' })
    expect(input.accountId).toBeUndefined()
    expect(await screen.findByText(/Nowhere → KBank Savings/)).toBeInTheDocument()
  })

  it('matches the currency to an account carried over into a transfer', async () => {
    const ibkr = { ...kbank, id: 'ibkr', name: 'IBKR', institution: null, currency: 'USD' as const }
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([kbank, ibkr])
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/no transactions yet/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.selectOptions(await screen.findByLabelText(/account \(optional\)/i), 'ibkr')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^transfer$/i }))

    const currency = screen.getByLabelText('Currency')
    expect(currency).toHaveValue('USD')
    expect(currency).toBeDisabled()
  })

  it('shows a transfer as money in or out when the list is filtered to an account', async () => {
    const transfer = {
      ...sample,
      type: 'transfer' as const,
      note: 'ATM',
      categoryId: null,
      category: null,
      accountId: 'kbank',
      account: { id: 'kbank', name: 'KBank Savings', type: 'bank' as const },
      toAccountId: 'cash',
      toAccount: { id: 'cash', name: 'Cash Wallet', type: 'cash' as const },
    }
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([transfer]))
    renderPage('/transactions?account=cash')
    const row = await screen.findByRole('button', { name: /ATM/ })
    expect(row).toHaveTextContent('+')
  })

  it('selects an account in the form and includes it when saving', async () => {
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([kbank])
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(api.createTransaction).mockResolvedValue({ ...sample, id: '2', note: 'Coffee' })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/no transactions yet/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.type(screen.getByLabelText(/amount/i), '120')
    await user.selectOptions(await screen.findByLabelText('Category'), 'food')
    await user.selectOptions(await screen.findByLabelText(/account/i), 'kbank')
    await user.click(screen.getByRole('button', { name: /add transaction/i }))

    await waitFor(() =>
      expect(api.createTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'kbank' }),
      ),
    )
  })
  it('groups rows under a day heading', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
  })

  it('reads filters from the URL and sends them to the API', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    renderPage('/transactions?type=expense&account=kbank&q=lunch&from=2026-07-01&to=2026-07-31')

    expect(await screen.findByText(/no transactions match these filters/i)).toBeInTheDocument()
    const filters = vi.mocked(api.listTransactionPage).mock.calls[0][0]!
    expect(filters).toMatchObject({ type: 'expense', accountId: 'kbank', q: 'lunch' })
    // Local-midnight bounds; `to` is inclusive in the UI so the API gets 1 Aug.
    expect(filters.from).toBe(new Date(2026, 6, 1).toISOString())
    expect(filters.to).toBe(new Date(2026, 7, 1).toISOString())
  })

  it('filters by type from the filter sheet, and removes it from its chip', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Lunch — som tam')

    await user.click(screen.getByRole('button', { name: /^filters/i }))
    const sheet = within(screen.getByRole('dialog', { name: 'Filters' }))
    await user.click(sheet.getByRole('button', { name: 'Income' }))
    await user.click(sheet.getByRole('button', { name: 'Show results' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'income' }),
      ),
    )

    await user.click(screen.getByRole('button', { name: 'Remove filter: Income' }))
    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: undefined }),
      ),
    )
  })

  it('searches notes after a short pause', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample]))
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Lunch — som tam')

    await user.type(screen.getByLabelText(/search notes/i), 'som')
    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'som' }),
      ),
    )
  })

  it('drops a "Load more" page that arrives after the filters changed', async () => {
    let resolveOld: (p: ReturnType<typeof page>) => void = () => undefined
    vi.mocked(api.listTransactionPage).mockImplementation((_filters, cursor) => {
      if (cursor) return new Promise((resolve) => (resolveOld = resolve))
      return Promise.resolve(page([sample], '1'))
    })
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /load more/i }))
    await user.click(screen.getByRole('button', { name: /^filters/i }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Filters' })).getByRole('button', { name: 'Income' }),
    )
    await waitFor(() =>
      expect(api.listTransactionPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'income' }),
      ),
    )

    resolveOld(page([{ ...sample, id: 'stale', note: 'Stale expense' }]))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText('Stale expense')).not.toBeInTheDocument()
  })

  it('does not show a newly added row that the active filter excludes', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([]))
    vi.mocked(api.createTransaction).mockResolvedValue({ ...sample, id: '2', note: 'Coffee' })
    const user = userEvent.setup()
    renderPage('/transactions?type=income')
    await screen.findByText(/no transactions match these filters/i)

    await user.click(screen.getByRole('button', { name: /^add$/i }))
    await user.type(screen.getByLabelText(/amount/i), '120')
    await user.selectOptions(await screen.findByLabelText('Category'), 'food')
    await user.click(screen.getByRole('button', { name: /add transaction/i }))

    await waitFor(() => expect(api.createTransaction).toHaveBeenCalled())
    // Saved as an expense, so it stays out of the Income view.
    expect(screen.queryByText('Coffee')).not.toBeInTheDocument()
  })

  it('loads the next page and appends it', async () => {
    vi.mocked(api.listTransactionPage)
      .mockResolvedValueOnce(page([sample], '1'))
      .mockResolvedValueOnce(page([{ ...sample, id: '2', note: 'Older coffee' }]))
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /load more/i }))

    expect(await screen.findByText('Older coffee')).toBeInTheDocument()
    expect(screen.getByText('Lunch — som tam')).toBeInTheDocument()
    expect(api.listTransactionPage).toHaveBeenLastCalledWith(expect.any(Object), '1')
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument()
  })

  it("shows each day's net beside its heading, leaving out transfers", async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(
      page([
        sample,
        { ...sample, id: '2', type: 'income', amount: 1000, note: 'Refund' },
        { ...sample, id: '3', type: 'transfer', amount: 5000, toAccountId: 'b', note: 'Move' },
      ]),
    )
    renderPage()
    const today = await screen.findByRole('region', { name: 'Today' })
    expect(within(today).getByText(/\+฿815/)).toBeInTheDocument()
  })

  it('totals a filtered view once every row is loaded', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(
      page([sample, { ...sample, id: '2', amount: 15, note: 'Water' }]),
    )
    renderPage('/transactions?type=expense')
    const summary = (await screen.findByText(/2 transactions/)).closest('p')!
    expect(within(summary).getByText('−฿200')).toBeInTheDocument()
  })

  it('shows no partial total while more rows are left to load', async () => {
    vi.mocked(api.listTransactionPage).mockResolvedValue(page([sample], 'next'))
    renderPage('/transactions?type=expense')
    await screen.findByText('Lunch — som tam')
    expect(screen.queryByText(/1 transactions/)).not.toBeInTheDocument()
  })
})
