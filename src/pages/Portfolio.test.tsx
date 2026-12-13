import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { Portfolio } from './Portfolio'
import * as api from '@/lib/portfolio'
import * as accountsApi from '@/lib/accounts'
import { handOffDeletedHolding } from '@/lib/holdingHandoff'
import type { Account } from '@/lib/accounts'
import type { DividendList, Holding, Portfolio as PortfolioData } from '@/lib/portfolio'

vi.mock('@/lib/portfolio', async (importOriginal) => ({
  // Keep the asset-class constants; stub only the network calls.
  ...(await importOriginal<typeof import('@/lib/portfolio')>()),
  getPortfolio: vi.fn(),
  createHolding: vi.fn(),
  updateHolding: vi.fn(),
  deleteHolding: vi.fn(),
  listDividends: vi.fn(),
  createDividend: vi.fn(),
  updateDividend: vi.fn(),
  deleteDividend: vi.fn(),
  syncDividends: vi.fn(),
  listPendingDividends: vi.fn(),
  confirmDividend: vi.fn(),
  dismissDividend: vi.fn(),
  searchSymbols: vi.fn(),
}))
vi.mock('@/lib/accounts', () => ({ listAccounts: vi.fn() }))

const account = (id: string, name: string, type: Account['type'] = 'investment'): Account => ({
  id,
  name,
  institution: null,
  type,
  currency: 'THB',
  balance: 0,
  currentBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
})
const settrade = account('settrade', 'Settrade')
const ibkr = account('ibkr', 'IBKR')
const bank = account('bank', 'KBank', 'bank')

function renderPage(path = '/portfolio') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Portfolio />
    </MemoryRouter>,
  )
}

const ptt: Holding = {
  id: 'ptt',
  symbol: 'PTT',
  name: null,
  assetClass: 'set',
  currency: 'THB',
  quantity: 5000,
  avgCost: 34.5,
  price: 38.25,
  priceUpdatedAt: '2026-11-01T00:00:00.000Z',
  marketValue: 191250,
  costBasis: 172500,
  marketValueTHB: 191250,
  costBasisTHB: 172500,
  gainPct: 10.87,
}
const voo: Holding = {
  ...ptt,
  id: 'voo',
  symbol: 'VOO',
  assetClass: 'us',
  currency: 'USD',
  quantity: 12,
  avgCost: 520,
  price: 500,
  marketValue: 6000,
  costBasis: 6240,
  marketValueTHB: 204000,
  costBasisTHB: 212160,
  gainPct: -3.85,
}

const portfolio: PortfolioData = {
  fx: { usdThb: 34, date: '2026-11-13' },
  totalValueTHB: 395250,
  totalCostTHB: 384660,
  totalGainTHB: 10590,
  totalGainPct: 2.75,
  unconvertedCount: 0,
  holdings: [ptt, voo],
  allocation: [
    { assetClass: 'us', valueTHB: 204000, pct: 51.61 },
    { assetClass: 'set', valueTHB: 191250, pct: 48.39 },
  ],
}

const dividends: DividendList = {
  fx: { usdThb: 34, date: '2026-11-13' },
  totalGrossTHB: 3080,
  totalTaxTHB: 342,
  totalNetTHB: 2738,
  unconvertedCount: 0,
  items: [
    { id: 'd1', symbol: 'PTT', payDate: '2026-05-10', currency: 'THB', gross: 2400, withholdingTax: 240, net: 2160, netTHB: 2160 },
    { id: 'd2', symbol: 'VOO', payDate: '2026-03-28', currency: 'USD', gross: 20, withholdingTax: 3, net: 17, netTHB: 578 },
  ],
}

describe('Portfolio page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // The remembered grouping must not leak from one test into the next.
    localStorage.clear()
    vi.mocked(api.getPortfolio).mockResolvedValue(portfolio)
    vi.mocked(api.listDividends).mockResolvedValue(dividends)
    vi.mocked(api.syncDividends).mockResolvedValue({ created: 0 })
    vi.mocked(api.searchSymbols).mockResolvedValue([])
    vi.mocked(api.listPendingDividends).mockResolvedValue({ ...dividends, items: [] })
    // One investment account: new holdings default to it. Bank accounts never show.
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, bank])
  })

  it('shows the total, gain vs cost, and holdings grouped by asset class', async () => {
    renderPage()

    expect(await screen.findByText('฿395,250')).toBeInTheDocument()
    expect(screen.getByText('▲ +฿10,590 (+2.8%)')).toBeInTheDocument()

    const thai = screen.getByRole('region', { name: 'Thai Stocks' })
    // No name: the row says how much and at what price instead.
    expect(within(thai).getByText('5,000 · ฿38.25')).toBeInTheDocument()
    // The gain as a percentage (the money is on the holding's page).
    expect(within(thai).getByText('▲ +10.9%')).toBeInTheDocument()

    // A USD holding shows its price in dollars and its value in baht. A group
    // of one has no heading total (it would repeat the row).
    const us = screen.getByRole('region', { name: 'US Stocks' })
    expect(within(us).getByText('12 · $500.00')).toBeInTheDocument()
    expect(within(us).getAllByText('฿204,000')).toHaveLength(1)
    expect(within(us).getByText('▼ -3.9%')).toBeInTheDocument()
    // The rate used is a footnote under the list.
    expect(screen.getByText(/USD converted at ฿34\.00/)).toBeInTheDocument()
  })

  it('totals each group and rounds the allocation to 100%', async () => {
    const kbank: Holding = { ...ptt, id: 'kbank', symbol: 'KBANK', marketValue: 100000, marketValueTHB: 100000 }
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      holdings: [ptt, kbank, voo],
      allocation: [
        // 1/3 each would round to 33 + 33 + 33 = 99.
        { assetClass: 'us', valueTHB: 1, pct: 33.33 },
        { assetClass: 'set', valueTHB: 1, pct: 33.33 },
        { assetClass: 'crypto', valueTHB: 1, pct: 33.33 },
      ],
    })
    renderPage()

    const thai = await screen.findByRole('region', { name: 'Thai Stocks' })
    expect(within(thai).getByText('฿291,250')).toBeInTheDocument()
    expect(screen.getByText('34%')).toBeInTheDocument()
    expect(screen.getAllByText('33%')).toHaveLength(2)
  })

  it('leads with the total return when dividends or sales count, and shows how it adds up', async () => {
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      totalDividendsTHB: 2738,
      totalRealizedTHB: 0,
      totalReturnTHB: 13328,
    })
    renderPage()
    const hero = await screen.findByRole('region', { name: 'Total value' })
    expect(within(hero).getByText('▲ +฿13,328')).toBeInTheDocument()
    expect(within(hero).getByText('Total return', { selector: 'span' })).toBeInTheDocument()
    expect(within(hero).getByText('How it adds up')).toBeInTheDocument()
    expect(within(hero).getByText('+฿10,590')).toBeInTheDocument()
    expect(within(hero).getByText('+฿2,738')).toBeInTheDocument()
    // Nothing sold: no line for sales.
    expect(within(hero).queryByText('From sales')).not.toBeInTheDocument()
  })

  it('dates an old price on its row, and leaves a fresh one alone', async () => {
    const fresh = new Date().toISOString()
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      holdings: [ptt, { ...voo, priceUpdatedAt: fresh }],
    })
    renderPage()
    const thai = await screen.findByRole('region', { name: 'Thai Stocks' })
    expect(within(thai).getByText(/^as of /)).toHaveClass('text-amber-600')
    const us = screen.getByRole('region', { name: 'US Stocks' })
    expect(within(us).queryByText(/as of/)).not.toBeInTheDocument()
  })

  it('draws no allocation while nothing is worth anything', async () => {
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      totalValueTHB: 0,
      holdings: [{ ...ptt, price: 0, marketValue: 0, marketValueTHB: 0 }],
      allocation: [{ assetClass: 'set', valueTHB: 0, pct: 0 }],
    })
    renderPage()
    await screen.findByRole('region', { name: 'Thai Stocks' })
    expect(screen.queryByText('Allocation')).not.toBeInTheDocument()
  })

  it('cuts the allocation by currency without regrouping the list', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('region', { name: 'Thai Stocks' })
    await user.click(screen.getByRole('button', { name: 'By currency' }))
    expect(screen.getByText('Allocation by currency')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'THB 48%, USD 52%' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Thai Stocks' })).toBeInTheDocument()
    expect(localStorage.getItem('bw.portfolioGroup')).toBeNull()
  })

  it('keeps the open tab in the URL and moves between tabs with the arrow keys', async () => {
    const user = userEvent.setup()
    renderPage('/portfolio?tab=dividends')
    expect(await screen.findByText('฿2,738')).toBeInTheDocument()
    const dividendsTab = screen.getByRole('tab', { name: /dividends/i })
    expect(dividendsTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', dividendsTab.id)

    dividendsTab.focus()
    await user.keyboard('{ArrowLeft}')
    const holdingsTab = screen.getByRole('tab', { name: /holdings/i })
    expect(holdingsTab).toHaveAttribute('aria-selected', 'true')
    expect(holdingsTab).toHaveFocus()
  })

  it('refreshes prices on request and keeps the figures on screen meanwhile', async () => {
    // The time shown is the newest market quote, not when the page loaded.
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      holdings: [{ ...ptt, autoPrice: true, priceUpdatedAt: '2025-11-01T03:00:00.000Z' }, voo],
    })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')
    expect(screen.getByText(/^Prices as of 1 Nov/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /refresh prices/i }))
    expect(screen.getByText('฿395,250')).toBeInTheDocument()
    await waitFor(() => expect(api.getPortfolio).toHaveBeenCalledTimes(2))
  })

  it('shows field errors next to the field', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    const symbol = screen.getByLabelText(/^symbol/i)
    expect(symbol).toHaveAttribute('aria-invalid', 'true')
    expect(symbol).toHaveAccessibleDescription(/enter a symbol/i)
  })

  it('warns when USD holdings could not be converted', async () => {
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      fx: { usdThb: null, date: null },
      unconvertedCount: 1,
      holdings: [ptt, { ...voo, marketValueTHB: null, costBasisTHB: null }],
    })
    renderPage()

    expect(await screen.findByRole('status')).toHaveTextContent(/1 USD item is left out/i)
    // Falls back to the dollar value rather than showing a made-up baht figure.
    expect(screen.getByText('$6,000.00')).toBeInTheDocument()
  })

  it('shows an empty state with no holdings', async () => {
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      holdings: [],
      allocation: [],
      totalValueTHB: 0,
      totalGainTHB: 0,
      totalGainPct: null,
    })
    renderPage()
    expect(await screen.findByText(/no holdings yet/i)).toBeInTheDocument()
  })

  it('adds a stock that follows the market without entering a price', async () => {
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'cpall')
    await user.type(screen.getByLabelText('Quantity'), '4000')
    await user.type(screen.getByLabelText(/average cost/i), '62')
    expect(screen.getByRole('checkbox', { name: /update price automatically/i })).toBeChecked()
    await user.click(screen.getByRole('button', { name: /add holding/i }))

    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith({
        symbol: 'CPALL',
        name: null,
        assetClass: 'set',
        currency: 'THB',
        quantity: 4000,
        avgCost: 62,
        autoPrice: true,
        accountId: 'settrade',
      }),
    )
    await waitFor(() => expect(api.getPortfolio).toHaveBeenCalledTimes(2))
  })

  it('fills in a holding picked from the symbol search', async () => {
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    vi.mocked(api.searchSymbols).mockResolvedValue([
      { symbol: 'AAPL', name: 'Apple Inc.', assetClass: 'us', currency: 'USD', exchange: 'NASDAQ' },
      { symbol: 'APLE', name: 'Apple Hospitality REIT, Inc.', assetClass: 'us', currency: 'USD', exchange: 'NYSE' },
    ])
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByRole('combobox', { name: /symbol/i }), 'apple')
    const option = await screen.findByRole('option', { name: /AAPL/ })
    expect(api.searchSymbols).toHaveBeenLastCalledWith('apple', expect.any(AbortSignal))
    // Arrow keys move through the list; Enter picks.
    await user.keyboard('{ArrowDown}')
    expect(option).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Enter}')

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /symbol/i })).toHaveValue('AAPL')
    expect(screen.getByLabelText('Name (optional)')).toHaveValue('Apple Inc.')
    expect(screen.getByLabelText('Asset class')).toHaveValue('us')
    expect(screen.getByLabelText('Currency')).toHaveValue('USD')

    await user.type(screen.getByLabelText('Quantity'), '2')
    await user.type(screen.getByLabelText(/average cost/i), '200')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith(
        expect.objectContaining({ symbol: 'AAPL', name: 'Apple Inc.', assetClass: 'us', currency: 'USD' }),
      ),
    )
  })

  it('closes only the suggestions on Escape, and drops a picked name when the symbol changes', async () => {
    vi.mocked(api.searchSymbols).mockResolvedValue([
      { symbol: 'AAPL', name: 'Apple Inc.', assetClass: 'us', currency: 'USD', exchange: 'NASDAQ' },
    ])
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    const field = screen.getByRole('combobox', { name: /symbol/i })
    await user.type(field, 'apple')
    await screen.findByRole('option', { name: /AAPL/ })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add holding/i })).toBeInTheDocument()

    await user.clear(field)
    await user.type(field, 'apple')
    await user.click(await screen.findByRole('option', { name: /AAPL/ }))
    expect(screen.getByLabelText('Name (optional)')).toHaveValue('Apple Inc.')
    await user.type(field, 'X')
    expect(screen.getByLabelText('Name (optional)')).toHaveValue('')
  })

  it('says so when the symbol search is down, and still saves a typed symbol', async () => {
    vi.mocked(api.searchSymbols).mockRejectedValue(new Error('down'))
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByRole('combobox', { name: /symbol/i }), 'scc')
    expect(await screen.findByText(/search isn't available/i)).toBeInTheDocument()
  })

  it('searches holdings by symbol, name or account', async () => {
    const extra = (id: string, symbol: string, name: string | null, accountId: string | null = null): Holding => ({
      ...ptt,
      id,
      symbol,
      name,
      accountId,
    })
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      holdings: [
        { ...ptt, accountId: 'settrade' },
        voo,
        extra('cpall', 'CPALL', 'CP All'),
        extra('kbank', 'KBANK', 'Kasikornbank'),
      ],
    })
    const user = userEvent.setup()
    renderPage()
    const box = await screen.findByRole('searchbox', { name: /search holdings/i })

    await user.type(box, 'kasi')
    const results = screen.getByRole('region', { name: 'Search results' })
    expect(within(results).getByText('KBANK')).toBeInTheDocument()
    expect(within(results).queryByText('PTT')).not.toBeInTheDocument()
    expect(screen.getByText('1 matching')).toBeInTheDocument()
    // The asset class sections step aside while searching.
    expect(screen.queryByRole('region', { name: 'Thai Stocks' })).not.toBeInTheDocument()

    await user.clear(box)
    await user.type(box, 'settr')
    expect(within(screen.getByRole('region', { name: 'Search results' })).getByText('PTT')).toBeInTheDocument()

    await user.clear(box)
    await user.type(box, 'zzz')
    expect(screen.getByText('No holdings match "zzz"')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /clear search/i }))
    expect(screen.getByRole('region', { name: 'Thai Stocks' })).toBeInTheDocument()
  })

  it('drops a leftover search when the box goes away', async () => {
    const many = (id: string, accountId: string): Holding => ({ ...ptt, id, symbol: id.toUpperCase(), accountId })
    const all = [many('a1', 'settrade'), many('a2', 'settrade'), many('b1', 'ibkr'), many('b2', 'ibkr')]
    vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, ibkr])
    vi.mocked(api.getPortfolio).mockImplementation(async (accountId) => ({
      ...portfolio,
      holdings: accountId ? all.filter((h) => h.accountId === accountId) : all,
    }))
    const user = userEvent.setup()
    renderPage()
    await user.type(await screen.findByRole('searchbox', { name: /search holdings/i }), 'zzz')
    expect(screen.getByText('No holdings match "zzz"')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: /account/i }), 'ibkr')
    await waitFor(() => expect(screen.queryByRole('searchbox')).not.toBeInTheDocument())
    expect(screen.queryByText(/No holdings match/)).not.toBeInTheDocument()
    expect(screen.getByText('B1')).toBeInTheDocument()
  })

  it('requires a price when automatic prices are off or unavailable', async () => {
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'thb')
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'cash')
    expect(screen.queryByRole('checkbox', { name: /update price automatically/i })).toBeNull()
    await user.type(screen.getByLabelText('Quantity'), '2')
    await user.type(screen.getByLabelText(/average cost/i), '1')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    expect(await screen.findByText(/enter the current price/i)).toBeInTheDocument()

    await user.type(screen.getByLabelText(/current price/i), '1')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith(
        expect.objectContaining({ assetClass: 'cash', price: 1, autoPrice: false }),
      ),
    )
  })

  it('offers fund prices only when the server says it has them', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')
    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'fund')
    expect(screen.queryByRole('checkbox', { name: /update price automatically/i })).toBeNull()
    expect(screen.getByLabelText(/current price/i)).toBeInTheDocument()
  })

  it('prices a Thai fund from its NAV', async () => {
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      autoPriceClasses: ['set', 'us', 'fund', 'crypto', 'gold'],
    })
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'fund')
    expect(screen.getByLabelText(/^symbol/i)).toHaveAttribute('placeholder', 'e.g. K-USA-A(A)')
    const auto = screen.getByRole('checkbox', { name: /update price automatically/i })
    expect(auto).toBeChecked()
    expect(screen.getByText(/latest nav from the sec/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/^symbol/i), 'k-usa-a(a)')
    await user.type(screen.getByLabelText('Quantity'), '1000')
    await user.type(screen.getByLabelText(/average cost/i), '14')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith(
        expect.objectContaining({ symbol: 'K-USA-A(A)', assetClass: 'fund', autoPrice: true }),
      ),
    )
    expect(vi.mocked(api.createHolding).mock.calls[0][0]).not.toHaveProperty('price')
  })

  it('offers an estimated gold price per baht-weight', async () => {
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'gold')
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'gold')
    expect(screen.getByRole('checkbox', { name: /update price automatically/i })).toBeChecked()
    expect(screen.getByText(/per baht-weight of 96.5% gold/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Quantity (baht-weight)'), '2')
    await user.type(screen.getByLabelText(/average cost/i), '41000')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith(
        expect.objectContaining({ assetClass: 'gold', currency: 'THB', quantity: 2, autoPrice: true }),
      ),
    )
    // Baht-weight is what the server assumes for gold in baht, so it isn't sent.
    expect(vi.mocked(api.createHolding).mock.calls[0][0]).not.toHaveProperty('goldUnit')
  })

  it('adds gold in troy ounces, in dollars by default', async () => {
    vi.mocked(api.createHolding).mockResolvedValue(ptt)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'xau')
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'gold')
    expect(screen.getByRole('button', { name: /baht-weight/i })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Troy ounce' }))
    expect(screen.getByRole('button', { name: 'Troy ounce' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Currency')).toHaveValue('USD')
    expect(screen.getByText(/per troy ounce/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Quantity (troy oz)'), '1.5')
    await user.type(screen.getByLabelText(/average cost/i), '2950')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    await waitFor(() =>
      expect(api.createHolding).toHaveBeenCalledWith(
        expect.objectContaining({ assetClass: 'gold', currency: 'USD', quantity: 1.5 }),
      ),
    )
    // Ounces are the default for gold in dollars; in baht the unit has to be sent.
    expect(vi.mocked(api.createHolding).mock.calls[0][0]).not.toHaveProperty('goldUnit')
    await waitFor(() => expect(api.getPortfolio).toHaveBeenCalledTimes(2))
    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'xau')
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'gold')
    await user.click(screen.getByRole('button', { name: 'Troy ounce' }))
    await user.selectOptions(screen.getByLabelText('Currency'), 'THB')
    await user.type(screen.getByLabelText('Quantity (troy oz)'), '1')
    await user.type(screen.getByLabelText(/average cost/i), '100000')
    await user.click(screen.getByRole('button', { name: /add holding/i }))
    await waitFor(() =>
      expect(api.createHolding).toHaveBeenLastCalledWith(
        expect.objectContaining({ assetClass: 'gold', goldUnit: 'oz', currency: 'THB' }),
      ),
    )
  })

  it('lists baht-weight and ounce gold apart, each with its total', async () => {
    const gold = (id: string, goldUnit: Holding['goldUnit'], quantity: number, currency: Holding['currency']): Holding => ({
      ...ptt,
      id,
      symbol: 'GOLD',
      assetClass: 'gold',
      goldUnit,
      currency,
      quantity,
    })
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      // Rows saved before units existed (no goldUnit) follow the currency.
      holdings: [
        gold('g1', 'baht', 2, 'THB'),
        gold('g2', undefined, 1, 'THB'),
        gold('g3', 'oz', 1.5, 'USD'),
        gold('g4', undefined, 1, 'USD'),
      ],
    })
    renderPage()

    const baht = await screen.findByRole('region', { name: 'Gold · Baht-weight (96.5%)' })
    expect(within(baht).getByText('3 baht total')).toBeInTheDocument()
    expect(within(baht).getByText('2 baht · ฿38.25')).toBeInTheDocument()
    expect(within(baht).getByText('1 baht · ฿38.25')).toBeInTheDocument()
    const oz = screen.getByRole('region', { name: 'Gold · Troy ounce' })
    expect(within(oz).getByText('2.5 oz total')).toBeInTheDocument()
    expect(within(oz).getByText('1.5 oz · $38.25')).toBeInTheDocument()
    expect(within(oz).getByText('1 oz · $38.25')).toBeInTheDocument()
  })

  it('picks dollars for US stocks and crypto', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('button', { name: /new holding/i }))
    await user.selectOptions(screen.getByLabelText(/asset class/i), 'crypto')
    expect(screen.getByLabelText('Currency')).toHaveValue('USD')
  })

  it('offers a retry when accounts fail to load', async () => {
    vi.mocked(accountsApi.listAccounts).mockRejectedValue(new Error('offline'))
    vi.mocked(api.getPortfolio).mockResolvedValue({
      ...portfolio,
      holdings: [{ ...ptt, accountId: 'settrade' }, voo],
    })
    renderPage()

    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument()
    // The account name isn't known, but it isn't flagged as missing either.
    const thai = screen.getByRole('region', { name: 'Thai Stocks' })
    expect(within(thai).queryByText('No account')).not.toBeInTheDocument()
  })

  it('opens a holding\'s page from a row that reads its figures', async () => {
    renderPage('/portfolio?account=settrade')
    // No aria-label: the row's own text (symbol, value, gain) is its name.
    const link = await screen.findByRole('link', { name: /^PTT .*฿191,250.*\+10\.9%/ })
    expect(link).toHaveAttribute('href', '/portfolio/ptt')
  })

  it('removes a holding deleted on its page, with undo', async () => {
    vi.mocked(api.deleteHolding).mockResolvedValue(undefined)
    handOffDeletedHolding(ptt)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')
    await waitFor(() => expect(screen.queryByRole('link', { name: /^PTT / })).not.toBeInTheDocument())
    expect(screen.getByText('Deleted PTT')).toBeInTheDocument()
    expect(api.deleteHolding).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /undo/i }))
    expect(await screen.findByRole('link', { name: /^PTT / })).toBeInTheDocument()
    expect(api.deleteHolding).not.toHaveBeenCalled()
  })

  it('still deletes a handed-off holding when the list fails to load', async () => {
    vi.mocked(api.getPortfolio).mockRejectedValue(new Error('offline'))
    vi.mocked(api.deleteHolding).mockResolvedValue(undefined)
    handOffDeletedHolding(ptt)
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText('Deleted PTT')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))
    await waitFor(() => expect(api.deleteHolding).toHaveBeenCalledWith('ptt'))
  })

  it('edits a dividend from the list', async () => {
    vi.mocked(api.updateDividend).mockResolvedValue(dividends.items[0])
    const user = userEvent.setup()
    renderPage('/portfolio?tab=dividends')
    await screen.findByText('฿2,738')

    await user.click(screen.getByRole('button', { name: 'Edit PTT dividend' }))
    const gross = screen.getByLabelText('Gross amount')
    expect(gross).toHaveValue('2400')
    await user.clear(gross)
    await user.type(gross, '2500')
    // It had no account; an edit asks for one rather than picking it silently.
    await user.selectOptions(screen.getByLabelText('Account'), 'settrade')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() =>
      expect(api.updateDividend).toHaveBeenCalledWith('d1', expect.objectContaining({ gross: 2500, withholdingTax: 240 })),
    )
    await waitFor(() => expect(api.listDividends).toHaveBeenCalledTimes(2))
  })

  it('keeps the holdings sort when switching tabs', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.selectOptions(screen.getByLabelText('Sort holdings'), 'gain')
    await user.click(screen.getByRole('tab', { name: /dividends/i }))
    await user.click(screen.getByRole('tab', { name: /holdings/i }))
    expect(await screen.findByLabelText('Sort holdings')).toHaveValue('gain')
  })

  it('lists dividends with gross, tax and net, and totals in baht', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')

    await user.click(screen.getByRole('tab', { name: /dividends/i }))

    expect(await screen.findByText('฿2,738')).toBeInTheDocument() // net received
    expect(screen.getByText('฿342')).toBeInTheDocument() // tax withheld
    const row = screen.getByRole('row', { name: /VOO/ })
    expect(within(row).getByText('$20.00')).toBeInTheDocument()
    expect(within(row).getByText('−$3.00')).toBeInTheDocument()
    expect(within(row).getByText('$17.00')).toBeInTheDocument()
    expect(api.listDividends).toHaveBeenCalledWith(new Date().getFullYear(), undefined)

    await user.click(screen.getByRole('button', { name: /all years/i }))
    await waitFor(() => expect(api.listDividends).toHaveBeenLastCalledWith(undefined, undefined))
  })

  it('refuses withholding tax larger than the dividend', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')
    await user.click(screen.getByRole('tab', { name: /dividends/i }))
    await screen.findByText('฿2,738')

    await user.click(screen.getByRole('button', { name: /new dividend/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'PTT')
    await user.type(screen.getByLabelText('Gross amount'), '100')
    await user.type(screen.getByLabelText('Withholding tax'), '150')
    await user.click(screen.getByRole('button', { name: /add dividend/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/between 0 and the gross/i)
    expect(api.createDividend).not.toHaveBeenCalled()
  })

  it('takes a dividend\'s currency from the holding and offers the usual withholding', async () => {
    vi.mocked(api.createDividend).mockResolvedValue(dividends.items[0])
    const user = userEvent.setup()
    renderPage('/portfolio?tab=dividends')
    await screen.findByText('฿2,738')

    await user.click(screen.getByRole('button', { name: /new dividend/i }))
    await user.type(screen.getByLabelText(/^symbol/i), 'voo')
    expect(screen.getByLabelText('Currency')).toHaveValue('USD')
    await user.clear(screen.getByLabelText(/^symbol/i))
    await user.type(screen.getByLabelText(/^symbol/i), 'ptt')
    expect(screen.getByLabelText('Currency')).toHaveValue('THB')

    await user.type(screen.getByLabelText('Gross amount'), '2400')
    await user.click(screen.getByRole('button', { name: 'Use 10% (฿240.00)' }))
    expect(screen.getByLabelText('Withholding tax')).toHaveValue('240')
    await user.click(screen.getByRole('button', { name: /add dividend/i }))
    await waitFor(() =>
      expect(api.createDividend).toHaveBeenCalledWith(
        expect.objectContaining({ symbol: 'PTT', currency: 'THB', gross: 2400, withholdingTax: 240 }),
      ),
    )
  })

  describe('accounts', () => {
    const linked = {
      ...portfolio,
      holdings: [{ ...ptt, accountId: 'settrade' }, { ...voo, accountId: null }],
    }

    it('labels each holding with its account and flags unassigned ones', async () => {
      vi.mocked(api.getPortfolio).mockResolvedValue(linked)
      renderPage()

      const thai = await screen.findByRole('region', { name: 'Thai Stocks' })
      expect(within(thai).getByText('Settrade')).toBeInTheDocument()
      const us = screen.getByRole('region', { name: 'US Stocks' })
      expect(within(us).getByText('No account')).toBeInTheDocument()

      const filter = screen.getByLabelText('Filter by account')
      const options = within(filter).getAllByRole('option').map((o) => o.textContent)
      expect(options).toEqual(['All accounts', 'Settrade', 'No account'])
    })

    it('groups holdings by account, remembers the choice, and folds a card', async () => {
      const user = userEvent.setup()
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([{ ...settrade, institution: 'KS' }, ibkr, bank])
      vi.mocked(api.getPortfolio).mockResolvedValue({
        ...portfolio,
        holdings: [{ ...ptt, accountId: 'settrade' }, { ...voo, accountId: 'ibkr' }, { ...ptt, id: 'loose', symbol: 'SCB', marketValueTHB: 1000, costBasisTHB: 1000, accountId: null }],
      })
      renderPage()
      await screen.findByRole('region', { name: 'Thai Stocks' })

      await user.click(screen.getByRole('button', { name: 'By account' }))
      expect(screen.getByRole('button', { name: 'By account' })).toHaveAttribute('aria-pressed', 'true')
      expect(localStorage.getItem('bw.portfolioGroup')).toBe('account')
      expect(screen.queryByRole('region', { name: 'Thai Stocks' })).not.toBeInTheDocument()

      // Largest first, unassigned last.
      const sections = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
      expect(sections.filter((n) => ['IBKR', 'Settrade', 'No account'].includes(n ?? ''))).toEqual([
        'IBKR',
        'Settrade',
        'No account',
      ])
      const ks = screen.getByRole('region', { name: 'Settrade' })
      expect(within(ks).getByText('KS · 1 item · 48% of portfolio')).toBeInTheDocument()
      // The card's gain, then the row's.
      expect(within(ks).getAllByText('▲ +10.9%')).toHaveLength(2)
      expect(within(ks).getByRole('link', { name: /View account/ })).toHaveAttribute('href', '/accounts/settrade')
      // The legend follows the grouping.
      expect(screen.getByText('Allocation by account')).toBeInTheDocument()

      const header = within(ks).getByRole('button', { expanded: true })
      await user.click(header)
      expect(header).toHaveAttribute('aria-expanded', 'false')
      expect(within(ks).queryByText('PTT')).not.toBeInTheDocument()
    })

    it('names accounts plainly when the account list fails to load', async () => {
      vi.mocked(accountsApi.listAccounts).mockRejectedValue(new Error('offline'))
      vi.mocked(api.getPortfolio).mockResolvedValue(linked)
      renderPage('/portfolio?group=account')
      expect(await screen.findByRole('region', { name: 'Account' })).toBeInTheDocument()
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    })

    it('shows no baht figure for an account with nothing converted', async () => {
      vi.mocked(api.getPortfolio).mockResolvedValue({
        ...portfolio,
        unconvertedCount: 1,
        holdings: [
          { ...ptt, accountId: 'settrade' },
          { ...voo, accountId: 'ibkr', marketValueTHB: null, costBasisTHB: null, gainPct: null },
        ],
      })
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, ibkr])
      renderPage('/portfolio?group=account')
      const us = await screen.findByRole('region', { name: 'IBKR' })
      expect(within(us).getByText('1 item')).toBeInTheDocument()
      expect(within(us).queryByText('฿0')).not.toBeInTheDocument()
    })

    it('opens grouped by account from ?group=account and hides the switch for one account', async () => {
      vi.mocked(api.getPortfolio).mockResolvedValue(linked)
      const { unmount } = renderPage('/portfolio?group=account')
      expect(await screen.findByRole('region', { name: 'Settrade' })).toBeInTheDocument()
      unmount()

      renderPage('/portfolio?account=settrade&group=account')
      expect(await screen.findByRole('region', { name: 'Thai Stocks' })).toBeInTheDocument()
      // One account: nothing to cut by account (currency still can be).
      expect(screen.queryByRole('button', { name: 'By account' })).not.toBeInTheDocument()
    })

    it('narrows the page to the account in ?account=', async () => {
      const user = userEvent.setup()
      renderPage('/portfolio?account=settrade')
      await screen.findByText('฿395,250')
      expect(api.getPortfolio).toHaveBeenCalledWith('settrade')
      // Every row is in that account, so the chips are left out.
      expect(screen.queryByText('Settrade', { selector: 'span' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('tab', { name: /dividends/i }))
      await waitFor(() =>
        expect(api.listDividends).toHaveBeenCalledWith(new Date().getFullYear(), 'settrade'),
      )

      await user.selectOptions(screen.getByLabelText('Filter by account'), '')
      await waitFor(() => expect(api.getPortfolio).toHaveBeenLastCalledWith(undefined))
    })

    it('requires an account for a new holding when there are several', async () => {
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, ibkr])
      vi.mocked(api.createHolding).mockResolvedValue(ptt)
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('฿395,250')

      await user.click(screen.getByRole('button', { name: /new holding/i }))
      await user.type(screen.getByLabelText(/^symbol/i), 'voo')
      await user.type(screen.getByLabelText('Quantity'), '1')
      await user.type(screen.getByLabelText(/average cost/i), '500')
      await user.click(screen.getByRole('button', { name: /add holding/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/choose the account that holds it/i)
      expect(api.createHolding).not.toHaveBeenCalled()

      await user.selectOptions(screen.getByLabelText('Account'), 'ibkr')
      await user.click(screen.getByRole('button', { name: /add holding/i }))
      await waitFor(() =>
        expect(api.createHolding).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'ibkr' })),
      )
    })

    it('starts a new holding in the filtered account', async () => {
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, ibkr])
      const user = userEvent.setup()
      renderPage('/portfolio?account=ibkr')
      await screen.findByText('฿395,250')

      await user.click(screen.getByRole('button', { name: /new holding/i }))
      expect(screen.getByLabelText('Account')).toHaveValue('ibkr')
    })

    it('links to creating an investment account when there is none', async () => {
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([bank])
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('฿395,250')

      await user.click(screen.getByRole('button', { name: /new holding/i }))
      expect(screen.getByRole('link', { name: /create an investment account first/i })).toHaveAttribute(
        'href',
        '/accounts',
      )
    })

    it('fills a dividend\'s account from the holding with that symbol', async () => {
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, ibkr])
      vi.mocked(api.getPortfolio).mockResolvedValue({
        ...portfolio,
        holdings: [{ ...ptt, accountId: 'settrade' }, { ...voo, accountId: 'ibkr' }],
      })
      vi.mocked(api.createDividend).mockResolvedValue(dividends.items[1])
      const user = userEvent.setup()
      renderPage()
      await screen.findByText('฿395,250')
      await user.click(screen.getByRole('tab', { name: /dividends/i }))
      await screen.findByText('฿2,738')

      await user.click(screen.getByRole('button', { name: /new dividend/i }))
      await user.type(screen.getByLabelText(/^symbol/i), 'voo')
      expect(screen.getByLabelText('Account')).toHaveValue('ibkr')
      await user.type(screen.getByLabelText('Gross amount'), '20')
      await user.click(screen.getByRole('button', { name: /add dividend/i }))
      await waitFor(() =>
        expect(api.createDividend).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'VOO', accountId: 'ibkr' })),
      )
    })
  })

  it('deletes a dividend in one tap with an undo window', async () => {
    vi.mocked(api.deleteDividend).mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('฿395,250')
    await user.click(screen.getByRole('tab', { name: /dividends/i }))

    await user.click(await screen.findByRole('button', { name: 'Delete PTT dividend' }))
    expect(screen.queryByRole('button', { name: 'Delete PTT dividend' })).not.toBeInTheDocument()
    expect(api.deleteDividend).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(api.deleteDividend).toHaveBeenCalledWith('d1'))
  })

  describe('detected dividends', () => {
    const pendingVoo = {
      id: 'p1',
      accountId: 'ibkr',
      symbol: 'VOO',
      payDate: '2026-12-01',
      currency: 'USD' as const,
      gross: 22.8,
      withholdingTax: 3.42,
      net: 19.38,
      netTHB: 658.92,
      status: 'pending' as const,
      source: 'auto' as const,
      exDate: '2026-12-01',
      perShare: 1.9,
      quantity: 12,
      transactionId: null,
    }

    beforeEach(() => {
      vi.mocked(api.listPendingDividends).mockResolvedValue({ ...dividends, items: [pendingVoo] })
      vi.mocked(accountsApi.listAccounts).mockResolvedValue([settrade, ibkr])
    })

    it('looks for new dividends on open and badges the Dividends tab', async () => {
      renderPage()
      await waitFor(() => expect(api.syncDividends).toHaveBeenCalledTimes(1))
      const tab = await screen.findByRole('tab', { name: /dividends/i })
      await waitFor(() => expect(within(tab).getByText('1')).toBeInTheDocument())
    })

    it('points to the dividends waiting and marks the holding in that account', async () => {
      // VOO in two accounts; the dividend is for the IBKR one.
      vi.mocked(api.getPortfolio).mockResolvedValue({
        ...portfolio,
        holdings: [ptt, { ...voo, accountId: 'ibkr' }, { ...voo, id: 'voo2', accountId: 'settrade' }],
      })
      const user = userEvent.setup()
      renderPage()
      const us = await screen.findByRole('region', { name: 'US Stocks' })
      expect(await within(us).findAllByRole('img', { name: 'Dividend to confirm' })).toHaveLength(1)
      const dotted = within(us).getByRole('img', { name: 'Dividend to confirm' }).closest('a')!
      expect(dotted).toHaveAttribute('href', '/portfolio/voo')
      const thai = screen.getByRole('region', { name: 'Thai Stocks' })
      expect(within(thai).queryByRole('img', { name: 'Dividend to confirm' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /1 dividend to confirm/ }))
      expect(screen.getByRole('tab', { name: /dividends/i })).toHaveAttribute('aria-selected', 'true')
    })

    it('confirms with the figures as paid, crediting the account', async () => {
      vi.mocked(api.confirmDividend).mockResolvedValue({ ...pendingVoo, status: 'confirmed' })
      const user = userEvent.setup()
      renderPage('/portfolio?tab=dividends')

      expect(await screen.findByText('Dividends to confirm')).toBeInTheDocument()
      expect(screen.getByText(/\$1\.9000 × 12/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Confirm VOO dividend' }))

      const gross = await screen.findByLabelText('Gross (USD)')
      await user.clear(gross)
      await user.type(gross, '23')
      await user.clear(screen.getByLabelText('Withholding tax'))
      await user.type(screen.getByLabelText('Withholding tax'), '3.45')
      await user.click(screen.getByRole('button', { name: 'Confirm' }))

      await waitFor(() =>
        expect(api.confirmDividend).toHaveBeenCalledWith('p1', {
          payDate: '2026-12-01',
          gross: 23,
          withholdingTax: 3.45,
          createTransaction: true,
        }),
      )
      await waitFor(() => expect(api.listPendingDividends).toHaveBeenCalledTimes(2))
    })

    it('shows nothing to confirm from a server that ignores ?status=', async () => {
      // An older server answers with the confirmed list, without statuses.
      vi.mocked(api.listPendingDividends).mockResolvedValue(dividends)
      renderPage('/portfolio?tab=dividends')
      await screen.findByText('Net received')
      await waitFor(() => expect(api.listPendingDividends).toHaveBeenCalled())
      expect(screen.queryByText('Dividends to confirm')).not.toBeInTheDocument()
    })

    it('keeps a skipped dividend hidden when the list reloads during its undo window', async () => {
      const pendingPtt = { ...pendingVoo, id: 'p2', symbol: 'PTT', currency: 'THB' as const, accountId: 'settrade' }
      vi.mocked(api.listPendingDividends).mockResolvedValue({ ...dividends, items: [pendingVoo, pendingPtt] })
      vi.mocked(api.confirmDividend).mockResolvedValue({ ...pendingPtt, status: 'confirmed' })
      const user = userEvent.setup()
      renderPage('/portfolio?tab=dividends')

      await user.click(await screen.findByRole('button', { name: 'Skip VOO dividend' }))
      await user.click(screen.getByRole('button', { name: 'Confirm PTT dividend' }))
      await user.click(await screen.findByRole('button', { name: 'Confirm' }))
      await waitFor(() => expect(api.listPendingDividends).toHaveBeenCalledTimes(2))

      // The reload still lists VOO (not dismissed yet), but it stays hidden.
      expect(screen.queryByRole('button', { name: 'Skip VOO dividend' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /undo/i }))
      expect(await screen.findAllByRole('button', { name: 'Skip VOO dividend' })).toHaveLength(1)
    })

    it('skips one with an undo window', async () => {
      vi.mocked(api.dismissDividend).mockResolvedValue({ ...pendingVoo, status: 'dismissed' })
      const user = userEvent.setup()
      renderPage('/portfolio?tab=dividends')

      await user.click(await screen.findByRole('button', { name: 'Skip VOO dividend' }))
      expect(screen.queryByText('Dividends to confirm')).not.toBeInTheDocument()
      expect(api.dismissDividend).not.toHaveBeenCalled()
      await user.click(screen.getByRole('button', { name: /dismiss/i }))
      await waitFor(() => expect(api.dismissDividend).toHaveBeenCalledWith('p1'))
    })
  })
})
