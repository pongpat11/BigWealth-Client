import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { HoldingDetail } from './HoldingDetail'
import { HoldingForm } from '@/components/portfolio/HoldingForm'
import * as api from '@/lib/portfolio'
import * as accountsApi from '@/lib/accounts'
import { ApiError } from '@/lib/api'
import type { Account } from '@/lib/accounts'
import type { HoldingDetail as HoldingDetailData, HoldingEvent } from '@/lib/portfolio'
import { UNDO_MS } from '@/lib/useUndoableDelete'

vi.mock('@/lib/portfolio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/portfolio')>()),
  getHolding: vi.fn(),
  createHoldingEvent: vi.fn(),
  deleteHoldingEvent: vi.fn(),
  createHolding: vi.fn(),
  updateHolding: vi.fn(),
  searchSymbols: vi.fn(async () => []),
}))
vi.mock('@/lib/accounts', () => ({ listAccounts: vi.fn() }))

const account = (over: Partial<Account>): Account => ({
  id: 'settrade',
  name: 'Settrade',
  institution: null,
  type: 'investment',
  currency: 'THB',
  balance: 0,
  currentBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
})
const settrade = account({})
const kbank = account({ id: 'kbank', name: 'KBank', type: 'bank' })
const card = account({ id: 'card', name: 'Card', type: 'debt' })

const sale: HoldingEvent = {
  id: 'e2',
  holdingId: 'ptt',
  kind: 'sell',
  symbol: 'PTT',
  currency: 'THB',
  date: '2026-12-05',
  quantity: 300,
  price: 36,
  fee: 15,
  quantityBefore: 1300,
  quantityAfter: 1000,
  avgCostBefore: 32,
  avgCostAfter: 32,
  realizedGain: 1185,
  realizedGainTHB: 1185,
  cashAccountId: 'settrade',
  cashAmount: 10785,
  cashCurrency: 'THB',
  note: null,
  createdAt: '2026-12-05T03:00:00.000Z',
}
const purchase: HoldingEvent = {
  ...sale,
  id: 'e1',
  kind: 'buy',
  date: '2026-12-01',
  quantity: 300,
  price: 30,
  fee: 0,
  quantityBefore: 1000,
  quantityAfter: 1300,
  realizedGain: null,
  realizedGainTHB: null,
  cashAmount: -9000,
  createdAt: '2026-12-01T03:00:00.000Z',
}

const ptt: HoldingDetailData = {
  id: 'ptt',
  accountId: 'settrade',
  symbol: 'PTT',
  name: 'PTT PCL',
  assetClass: 'set',
  currency: 'THB',
  quantity: 1000,
  avgCost: 32,
  price: 34,
  priceUpdatedAt: '2026-12-01T00:00:00.000Z',
  marketValue: 34000,
  costBasis: 32000,
  marketValueTHB: 34000,
  costBasisTHB: 32000,
  gainPct: 6.25,
  fx: { usdThb: 34, date: '2026-12-08' },
  gainTHB: 2000,
  dividends: [],
  dividendsNetTHB: 0,
  dividendsUnconverted: 0,
  events: [sale, purchase],
  realizedGain: 1185,
  realizedGainTHB: 1185,
  totalReturnTHB: 3185,
  totalReturnPct: 9.95,
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/portfolio/ptt']}>
      <Routes>
        <Route path="/portfolio/:id" element={<HoldingDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Holding page trades', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.getHolding).mockResolvedValue(ptt)
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, kbank, card])
    vi.mocked(api.createHoldingEvent).mockResolvedValue({ holding: ptt, event: sale })
    vi.mocked(api.deleteHoldingEvent).mockResolvedValue()
  })

  it('lists the trades and counts gains from sales in the total return', async () => {
    renderPage()
    const trades = await screen.findByRole('region', { name: 'Trades' })
    expect(within(trades).getByText('300 at ฿36.00')).toBeInTheDocument()
    expect(within(trades).getByText('+฿10,785')).toBeInTheDocument()
    expect(within(trades).getByText('gain +฿1,185')).toBeInTheDocument()
    expect(within(trades).getByText('-฿9,000')).toBeInTheDocument()
    // Only the latest entry (the sale) can be undone.
    expect(within(trades).getAllByRole('button', { name: /Undo this/ })).toHaveLength(1)
    expect(screen.getByText('Gains from sales').nextSibling).toHaveTextContent('+฿1,185')
  })

  it('records a buy paid from the holding account, previewing the cash and new cost', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))

    const sheet = await screen.findByRole('dialog')
    await user.type(within(sheet).getByLabelText('Units bought'), '500')
    await user.clear(within(sheet).getByLabelText('Price / unit (THB)'))
    await user.type(within(sheet).getByLabelText('Price / unit (THB)'), '35')
    await user.type(within(sheet).getByLabelText('Fees (THB, optional)'), '20')

    // Debts can't pay for it; the holding's own account is picked.
    const from = within(sheet).getByLabelText('Paid from')
    expect(from).toHaveValue('settrade')
    expect(within(from).queryByRole('option', { name: 'Card' })).not.toBeInTheDocument()
    expect(within(sheet).getByText('Pays ฿17,520.00 from Settrade')).toBeInTheDocument()
    expect(within(sheet).getByText('New average cost ฿33.01')).toBeInTheDocument()
    expect(within(sheet).getByText('You will hold 1,500')).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Record buy' }))
    await waitFor(() =>
      expect(api.createHoldingEvent).toHaveBeenCalledWith('ptt', {
        kind: 'buy',
        date: expect.any(String),
        quantity: 500,
        price: 35,
        fee: 20,
        cashAccountId: 'settrade',
      }),
    )
    await waitFor(() => expect(api.getHolding).toHaveBeenCalledTimes(2))
  })

  it('sells everything into another account, or with no cash at all', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sell' }))
    const sheet = await screen.findByRole('dialog')

    await user.click(within(sheet).getByRole('button', { name: 'Sell all (1,000)' }))
    await user.selectOptions(within(sheet).getByLabelText('Paid into'), 'kbank')
    expect(within(sheet).getByText('Puts ฿34,000.00 into KBank')).toBeInTheDocument()
    expect(within(sheet).getByText('Realised gain +฿2,000')).toBeInTheDocument()

    await user.selectOptions(within(sheet).getByLabelText('Paid into'), "Don't move any cash")
    expect(within(sheet).getByText('No cash is moved.')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Record sale' }))
    await waitFor(() =>
      expect(api.createHoldingEvent).toHaveBeenCalledWith(
        'ptt',
        expect.objectContaining({ kind: 'sell', quantity: 1000, price: 34, cashAccountId: null }),
      ),
    )
  })

  it('refuses to sell more than is held, before asking the server', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sell' }))
    const sheet = await screen.findByRole('dialog')
    await user.type(within(sheet).getByLabelText('Units sold'), '1001')
    await user.click(within(sheet).getByRole('button', { name: 'Record sale' }))
    expect(await within(sheet).findByText(/can’t sell more than that/)).toBeInTheDocument()
    expect(api.createHoldingEvent).not.toHaveBeenCalled()
  })

  it('adjusts the quantity without moving cash', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Adjust' }))
    const sheet = await screen.findByRole('dialog')
    const qty = within(sheet).getByLabelText('Quantity held now')
    expect(qty).toHaveValue('1000')
    expect(within(sheet).queryByLabelText('Paid from')).not.toBeInTheDocument()
    await user.clear(qty)
    await user.type(qty, '1010')
    await user.click(within(sheet).getByRole('button', { name: 'Save adjustment' }))
    await waitFor(() =>
      expect(api.createHoldingEvent).toHaveBeenCalledWith('ptt', {
        kind: 'adjust',
        date: expect.any(String),
        quantity: 1010,
        avgCost: 32,
      }),
    )
  })

  it('records a split by its ratio, previewing the new units and cost', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Split' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).queryByLabelText('Paid from')).not.toBeInTheDocument()
    const to = within(sheet).getByLabelText('Units after')
    await user.clear(to)
    await user.type(to, '10')
    const preview = within(sheet).getByRole('status')
    expect(preview).toHaveTextContent('Split 1 : 10')
    expect(preview).toHaveTextContent('New average cost ฿3.20')
    expect(preview).toHaveTextContent('You will hold 10,000')
    // The stored price (from 1 Dec) is from before the split: it scales too.
    expect(preview).toHaveTextContent('Price ฿34.00 → ฿3.40')
    await user.click(within(sheet).getByRole('button', { name: 'Save split' }))
    await waitFor(() =>
      expect(api.createHoldingEvent).toHaveBeenCalledWith('ptt', {
        kind: 'split',
        date: expect.any(String),
        splitFrom: 1,
        splitTo: 10,
      }),
    )
  })

  it('records a reverse split after swapping the ratio round', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Split' }))
    const sheet = await screen.findByRole('dialog')
    const to = within(sheet).getByLabelText('Units after')
    await user.clear(to)
    await user.type(to, '10')
    await user.click(within(sheet).getByRole('button', { name: 'Swap: split or reverse split' }))
    const preview = within(sheet).getByRole('status')
    expect(preview).toHaveTextContent('Reverse split 10 : 1')
    expect(preview).toHaveTextContent('New average cost ฿320.00')
    expect(preview).toHaveTextContent('You will hold 100')
    await user.click(within(sheet).getByRole('button', { name: 'Save reverse split' }))
    await waitFor(() =>
      expect(api.createHoldingEvent).toHaveBeenCalledWith('ptt', {
        kind: 'split',
        date: expect.any(String),
        splitFrom: 10,
        splitTo: 1,
      }),
    )
  })

  it('refuses a split with the same number on both sides, before asking the server', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Split' }))
    const sheet = await screen.findByRole('dialog')
    const to = within(sheet).getByLabelText('Units after')
    await user.clear(to)
    await user.type(to, '1')
    await user.click(within(sheet).getByRole('button', { name: 'Save split' }))
    expect(await within(sheet).findByText(/enter two different numbers/)).toBeInTheDocument()
    expect(api.createHoldingEvent).not.toHaveBeenCalled()
  })

  it('offers no split on a sold-out holding or on gold', async () => {
    for (const h of [{ ...ptt, quantity: 0 }, { ...ptt, assetClass: 'gold' as const }]) {
      vi.mocked(api.getHolding).mockResolvedValue(h)
      const { unmount } = renderPage()
      await screen.findByRole('region', { name: 'Trades' })
      expect(screen.queryByRole('button', { name: 'Split' })).not.toBeInTheDocument()
      await userEvent.setup().click(screen.getByRole('button', { name: 'Adjust' }))
      const sheet = await screen.findByRole('dialog')
      expect(within(sheet).queryByRole('button', { name: 'Split' })).not.toBeInTheDocument()
      unmount()
    }
  })

  it('calls a split with a smaller "after" side a reverse split even with no unit change', () => {
    const base = { kind: 'split' as const, quantity: 0 }
    expect(api.isReverseSplit({ ...base, splitFrom: 10, splitTo: 1 })).toBe(true)
    expect(api.isReverseSplit({ ...base, splitFrom: 1, splitTo: 10 })).toBe(false)
    expect(api.isReverseSplit({ ...base, quantity: -5, splitFrom: undefined, splitTo: undefined })).toBe(true)
    expect(api.isReverseSplit({ kind: 'adjust', quantity: -5 })).toBe(false)
  })

  it('scales only a price from before the split day', () => {
    const h = { price: 34, priceUpdatedAt: '2026-12-01T09:00:00.000Z' }
    expect(api.splitScaledPrice(h, '2026-12-02', 1, 10)).toBe(3.4)
    expect(api.splitScaledPrice(h, '2026-12-01', 1, 10)).toBeNull()
    expect(api.splitScaledPrice({ ...h, price: 0 }, '2026-12-02', 1, 10)).toBeNull()
  })

  it('lists a reverse split with its ratio, and can undo it', async () => {
    const reverse: HoldingEvent = {
      ...sale,
      id: 'e3',
      kind: 'split',
      date: '2026-12-08',
      quantity: -900,
      splitFrom: 10,
      splitTo: 1,
      price: 340,
      fee: 0,
      quantityBefore: 1000,
      quantityAfter: 100,
      avgCostBefore: 32,
      avgCostAfter: 320,
      realizedGain: null,
      realizedGainTHB: null,
      cashAccountId: null,
      cashAmount: 0,
      createdAt: '2026-12-08T03:00:00.000Z',
    }
    vi.mocked(api.getHolding).mockResolvedValue({ ...ptt, quantity: 100, avgCost: 320, events: [reverse, sale, purchase] })
    renderPage()
    const trades = await screen.findByRole('region', { name: 'Trades' })
    expect(within(trades).getByText('Reverse split')).toBeInTheDocument()
    expect(within(trades).getByText('1,000 → 100')).toBeInTheDocument()
    expect(within(trades).getByText(/10 : 1/)).toBeInTheDocument()
    expect(within(trades).getByRole('button', { name: 'Undo this reverse split' })).toBeInTheDocument()
  })

  it('shows the server’s reason when it refuses', async () => {
    vi.mocked(api.createHoldingEvent).mockRejectedValue(
      new ApiError(400, 'No exchange rate right now: enter the amount in USD'),
    )
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))
    const sheet = await screen.findByRole('dialog')
    await user.type(within(sheet).getByLabelText('Units bought'), '1')
    await user.click(within(sheet).getByRole('button', { name: 'Record buy' }))
    expect(await within(sheet).findByText(/enter the amount in USD/)).toBeInTheDocument()
  })

  it('undoes the latest trade after the undo window', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      renderPage()
      await user.click(await screen.findByRole('button', { name: 'Undo this sell' }))
      expect(screen.getByText('Undid PTT sale')).toBeInTheDocument()
      expect(screen.queryByText('300 at ฿36.00')).not.toBeInTheDocument()
      await act(async () => {
        vi.advanceTimersByTime(UNDO_MS + 10)
      })
      expect(api.deleteHoldingEvent).toHaveBeenCalledWith('e2')
      await waitFor(() => expect(api.getHolding).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it('offers no trades against an older server', async () => {
    vi.mocked(api.getHolding).mockResolvedValue({ ...ptt, events: undefined, realizedGain: undefined })
    renderPage()
    await screen.findByRole('heading', { name: 'PTT' })
    expect(screen.queryByRole('button', { name: 'Buy' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Trades' })).not.toBeInTheDocument()
  })
})

describe('New holding as a purchase', () => {
  it('sends the purchase date and fee only when "Bought just now" is on', async () => {
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    const user = userEvent.setup()
    render(
      <HoldingForm accounts={[settrade]} accountsFailed={false} onDone={() => {}} onClose={() => {}} />,
    )
    await user.type(screen.getByLabelText(/^symbol/i), 'scb')
    await user.type(screen.getByLabelText('Quantity'), '100')
    await user.type(screen.getByLabelText('Average cost / unit'), '120')
    await user.click(screen.getByRole('checkbox', { name: /Bought just now/ }))
    expect(screen.getByLabelText('Price paid / unit')).toHaveValue('120')
    await user.type(screen.getByLabelText('Fees (optional)'), '30')
    await user.click(screen.getByRole('button', { name: 'Add holding' }))

    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith(
        expect.objectContaining({
          symbol: 'SCB',
          quantity: 100,
          avgCost: 120,
          accountId: 'settrade',
          trade: { date: expect.any(String), fee: 30 },
        }),
      ),
    )
  })
})

describe('Editing a sold-out holding', () => {
  it('saves with 0 units', async () => {
    vi.mocked(api.updateHolding).mockResolvedValue({ ...ptt, quantity: 0 })
    const user = userEvent.setup()
    render(
      <HoldingForm
        initial={{ ...ptt, quantity: 0 }}
        accounts={[settrade]}
        accountsFailed={false}
        onDone={() => {}}
        onClose={() => {}}
      />,
    )
    await user.clear(screen.getByLabelText('Name (optional)'))
    await user.type(screen.getByLabelText('Name (optional)'), 'PTT (sold)')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(api.updateHolding).toHaveBeenCalledWith('ptt', expect.objectContaining({ quantity: 0, name: 'PTT (sold)' })),
    )
  })
})
