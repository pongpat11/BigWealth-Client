import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Reports } from './Reports'
import * as api from '@/lib/reports'
import type { Report } from '@/lib/reports'

vi.mock('@/lib/reports', async (importOriginal) => ({
  // Keep the pure CSV helper and constants; stub only the network call.
  ...(await importOriginal<typeof import('@/lib/reports')>()),
  getReport: vi.fn(),
}))

const report: Report = {
  range: '3M',
  from: '2026-05-01',
  to: '2026-07-20',
  dataFrom: '2026-05-01',
  months: [
    { month: '2026-05', income: 65000, expense: 40000, netWorth: 900000, assets: 300000, investments: 700000, debts: 95000 },
    { month: '2026-06', income: 65000, expense: 45000, netWorth: 920000, assets: 310000, investments: 710000, debts: 95000 },
    { month: '2026-07', income: 67400, expense: 15000, netWorth: 972400, assets: 322400, investments: 740000, debts: 90000 },
  ],
  // Start of the range (end of April).
  opening: { assets: 300000, investments: 700000, debts: 100000, netWorth: 900000 },
  unconvertedCount: 0,
  debts: [
    { accountId: 'loan', name: 'Car loan', opening: 70000, closing: 70000, originalAmount: 100000, interestRate: 3 },
    { accountId: 'visa', name: 'Visa', opening: 30000, closing: 20000, originalAmount: null, interestRate: 16 },
  ],
  dividends: {
    count: 2, grossTHB: 3000, taxTHB: 300, netTHB: 2700, unconvertedCount: 0, fxRate: null,
    bySymbol: [{ symbol: 'PTT', count: 2, netTHB: 2700 }],
  },
  goals: [{ id: 'g1', name: 'Japan trip', target: 60000, saved: 15000, deadline: null }],
  totalIncome: 197400,
  totalExpense: 100000,
  previous: { from: '2026-02-01', to: '2026-04-20', totalIncome: 180000, totalExpense: 125000 },
  recurringExpense: 45000,
  spendingByCategory: [
    {
      categoryId: 'home', name: 'Home, Rent', icon: null, color: '#8b5cf6', amount: 75000, previousAmount: 60000,
      monthly: [25000, 25000, 25000],
      subcategories: [],
    },
    {
      categoryId: 'food', name: 'Food', icon: null, color: '#f59e0b', amount: 25000, previousAmount: 0,
      monthly: [10000, 9000, 6000],
      subcategories: [
        { categoryId: 'groceries', name: 'Groceries', amount: 16000 },
        { categoryId: null, name: null, amount: 9000 },
      ],
    },
  ],
  incomeByCategory: [
    { categoryId: 'salary', name: 'Salary', icon: null, color: '#10b981', amount: 195000, previousAmount: 180000, monthly: [65000, 65000, 65000], subcategories: [] },
    { categoryId: null, name: 'Uncategorized', icon: null, color: null, amount: 2400, previousAmount: 0, monthly: [0, 0, 2400], subcategories: [] },
  ],
  topExpenses: [
    { id: 'tx1', date: '2026-05-01T05:00:00Z', amount: 25000, note: 'May rent', categoryId: 'home', categoryName: 'Home, Rent', icon: 'Home', color: '#8b5cf6', accountName: 'KBank' },
    { id: 'tx2', date: '2026-06-03T05:00:00Z', amount: 3200, note: null, categoryId: 'food', categoryName: 'Food', icon: null, color: null, accountName: null },
  ],
  budgets: [
    { categoryId: 'food', name: 'Food budget', icon: null, color: null, months: 3, limit: 18000, spent: 25000 },
    // Created last month: two months of the range.
    { categoryId: 'home', name: 'Home budget', icon: null, color: null, months: 2, limit: 60000, spent: 50000 },
  ],
  spendingByAccount: [
    { accountId: 'kbank', name: 'KBank', type: 'bank', amount: 70000 },
    { accountId: 'card', name: 'Credit card', type: 'debt', amount: 29000 },
    { accountId: null, name: null, type: null, amount: 1000 },
  ],
  spendingByLabel: [
    { labelId: 'trip', name: 'Trip', color: '#3b82f6', amount: 4100, count: 2 },
    { labelId: 'gift', name: 'Gift', color: null, amount: 900, count: 1 },
  ],
}

function renderReports(search = '') {
  return render(
    <MemoryRouter initialEntries={[`/reports${search}`]}>
      <Reports />
    </MemoryRouter>,
  )
}

describe('reportToCsv', () => {
  it('writes the monthly table then the category breakdown, quoting commas', () => {
    expect(api.reportToCsv(report).split('\n')).toEqual([
      'Month,Income (THB),Expense (THB),Net (THB),Net worth (THB)',
      '2026-05,65000,40000,25000,900000',
      '2026-06,65000,45000,20000,920000',
      '2026-07,67400,15000,52400,972400',
      '',
      'Category,Spent (THB)',
      '"Home, Rent",75000',
      'Food,25000',
      '',
      'Category,Earned (THB)',
      'Salary,195000',
      'Uncategorized,2400',
    ])
  })

  it('labels months a custom range only partly covers with their dates', () => {
    const custom = { ...report, range: 'custom' as const, from: '2026-05-15', to: '2026-07-10' }
    const lines = api.reportToCsv(custom).split('\n')
    expect(lines.slice(1, 4).map((l) => l.split(',')[0])).toEqual([
      '2026-05-15 – 2026-05-31',
      '2026-06',
      '2026-07-01 – 2026-07-10',
    ])
  })
})

describe('Reports page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('opens on this month: what was left over, income, spending and the top categories', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports()

    expect(await screen.findByText('฿197,400')).toBeInTheDocument() // income
    expect(screen.getByText('฿100,000')).toBeInTheDocument() // expense
    expect(screen.getByText('+฿97,400')).toBeInTheDocument() // left over
    expect(screen.getAllByText('Home, Rent').length).toBeGreaterThan(0)
    expect(screen.getByText(/· 75%/)).toBeInTheDocument()
    expect(screen.getByText(/· 25%/)).toBeInTheDocument()
    // Net worth has a view of its own.
    expect(screen.queryByText('฿972,400')).not.toBeInTheDocument()

    // The chart has a table alternative for assistive tech.
    const table = screen.getByRole('table', { name: /income and expense by month/i })
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    expect(api.getReport).toHaveBeenCalledWith('1M')
    expect(screen.getByRole('button', { name: 'Month', pressed: true })).toBeInTheDocument()
  })

  describe('stepping through months and years', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 6, 20, 12))
    })
    afterEach(() => vi.useRealTimers())

    it('loads the month picked, and the six months to it for the chart', async () => {
      vi.mocked(api.getReport).mockResolvedValue(report)
      const user = userEvent.setup()
      renderReports()
      expect(await screen.findByRole('heading', { name: 'July 2026' })).toBeInTheDocument()
      expect(api.getReport).toHaveBeenCalledWith('1M')
      expect(api.getReport).toHaveBeenCalledWith({ from: '2026-02-01', to: '2026-07-20' })
      // Nothing after this month.
      expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()

      await user.click(screen.getByRole('button', { name: 'Previous month' }))
      expect(screen.getByRole('heading', { name: 'June 2026' })).toBeInTheDocument()
      await waitFor(() => expect(api.getReport).toHaveBeenCalledWith({ from: '2026-06-01', to: '2026-06-30' }))
      expect(api.getReport).toHaveBeenCalledWith({ from: '2026-01-01', to: '2026-06-30' })
      expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled()
    })

    it('switches to years, keeping the place', async () => {
      vi.mocked(api.getReport).mockResolvedValue(report)
      const user = userEvent.setup()
      renderReports('?at=2025-03')
      expect(await screen.findByRole('heading', { name: 'March 2025' })).toBeInTheDocument()

      // A month opens its year; a past year is asked for by its dates.
      await user.click(screen.getByRole('button', { name: 'Year' }))
      expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument()
      await waitFor(() => expect(api.getReport).toHaveBeenLastCalledWith({ from: '2025-01-01', to: '2025-12-31' }))

      // This year goes by its preset, compared with the same days last year.
      await user.click(screen.getByRole('button', { name: 'Next year' }))
      await waitFor(() => expect(api.getReport).toHaveBeenLastCalledWith('YTD'))
      expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled()

      // Back to months: this month.
      await user.click(screen.getByRole('button', { name: 'Month' }))
      expect(screen.getByRole('heading', { name: 'July 2026' })).toBeInTheDocument()
    })

    it('says when the six months fail to load, and tries again', async () => {
      // This month loads; the six months for the chart fail once.
      vi.mocked(api.getReport).mockImplementation(async (p) => {
        if (typeof p !== 'string' && vi.mocked(api.getReport).mock.calls.length <= 2) throw new Error('offline')
        return report
      })
      const user = userEvent.setup()
      renderReports()
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the last 6 months.')
      expect(screen.getByText('฿197,400')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await screen.findByRole('table', { name: /income and expense by month/i })).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(api.getReport).toHaveBeenLastCalledWith({ from: '2026-02-01', to: '2026-07-20' })
    })

    it('draws the spending trend over the six months in month view', async () => {
      const oneMonth: Report = { ...report, range: '1M', months: [report.months[2]] }
      vi.mocked(api.getReport).mockImplementation(async (p) => (typeof p === 'string' ? oneMonth : report))
      renderReports('?view=categories')
      expect(await screen.findByText('Spending trend')).toBeInTheDocument()
      expect(api.getReport).toHaveBeenCalledWith({ from: '2026-02-01', to: '2026-07-20' })
    })

    it('opens a link from before months and years on its dates', async () => {
      vi.mocked(api.getReport).mockResolvedValue(report)
      renderReports('?range=custom&from=2026-05-01&to=2026-06-15')
      await waitFor(() => expect(api.getReport).toHaveBeenCalledWith({ from: '2026-05-01', to: '2026-06-15' }))
      expect(screen.getByRole('button', { name: 'Custom range', pressed: true })).toBeInTheDocument()
    })
  })

  it('reports on the dates picked', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports()
    await screen.findByText('฿197,400')

    // Custom starts from the dates on screen, and asks for nothing new yet.
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    expect(screen.getByLabelText('From')).toHaveValue('2026-05-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-07-20')
    await waitFor(() =>
      expect(api.getReport).toHaveBeenLastCalledWith({ from: '2026-05-01', to: '2026-07-20' }),
    )

    vi.mocked(api.getReport).mockResolvedValue({
      ...report,
      range: 'custom',
      from: '2026-06-15',
      to: '2026-07-20',
    })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-06-15' } })
    await waitFor(() =>
      expect(api.getReport).toHaveBeenLastCalledWith({ from: '2026-06-15', to: '2026-07-20' }),
    )
    expect(await screen.findByText(/15 Jun/)).toBeInTheDocument()
  })

  it('waits for a start date on or before the end date', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports()
    await screen.findByText('฿197,400')
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(3))

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-08-01' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a start date on or before the end date.')
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(api.getReport).toHaveBeenCalledTimes(3)
  })

  it('asks for both dates when one is cleared', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports()
    await screen.findByText('฿197,400')
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(3))

    fireEvent.change(screen.getByLabelText('To'), { target: { value: '' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Pick both dates.')
    expect(api.getReport).toHaveBeenCalledTimes(3)
  })

  it('keeps a custom range to 10 years without asking the server', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports()
    await screen.findByText('฿197,400')
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(3))

    // The picker stops at the earliest start allowed: 120 months back to Aug 2016.
    expect(screen.getByLabelText('From')).toHaveAttribute('min', '2016-08-01')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2016-07-31' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a range of 10 years or less.')
    expect(api.getReport).toHaveBeenCalledTimes(3)
  })

  it('loads typed dates once, after typing pauses', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports()
    await screen.findByText('฿197,400')
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(3))

    // A year typed digit by digit passes through these values.
    const from = screen.getByLabelText('From')
    for (const year of ['0002', '0020', '0202', '2026']) {
      fireEvent.change(from, { target: { value: `${year}-06-01` } })
    }
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(4))
    expect(api.getReport).toHaveBeenLastCalledWith({ from: '2026-06-01', to: '2026-07-20' })
  })

  it('clears an error once the period loads', async () => {
    vi.mocked(api.getReport).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the report.')

    // Away and back: the retry succeeds and the old error goes.
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    await screen.findByText('฿197,400')
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    await screen.findByText('฿197,400')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says so when nothing was recorded in the period', async () => {
    vi.mocked(api.getReport).mockResolvedValue({
      range: '1M',
      from: '2026-07-01',
      to: '2026-07-20',
      dataFrom: null,
      months: [{ month: '2026-07', income: 0, expense: 0, netWorth: 50000, assets: 50000, investments: 0, debts: 0 }],
      opening: null,
      unconvertedCount: 0,
      debts: [],
      dividends: { count: 0, grossTHB: 0, taxTHB: 0, netTHB: 0, unconvertedCount: 0, fxRate: null, bySymbol: [] },
      goals: [],
      totalIncome: 0,
      totalExpense: 0,
      previous: { from: '2026-06-01', to: '2026-06-20', totalIncome: 0, totalExpense: 0 },
      recurringExpense: 0,
      spendingByCategory: [],
      incomeByCategory: [],
      topExpenses: [],
      budgets: [],
      spendingByAccount: [],
      spendingByLabel: [],
    })
    renderReports()

    expect(await screen.findByText(/no income or spending recorded/i)).toBeInTheDocument()
    expect(screen.queryByText('Top spending')).not.toBeInTheDocument()
    expect(screen.queryByText(/a day/)).not.toBeInTheDocument()
    expect(screen.queryByText(/changes are against/i)).not.toBeInTheDocument()
  })

  it('compares with the previous period and shows the savings rate and averages', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports()
    await screen.findByText('฿197,400')

    // Income 197,400 vs 180,000 → +10% (good); expense 100,000 vs 125,000 → −20% (good).
    const income = screen.getByText('+10%')
    expect(income).toHaveClass('text-[var(--color-gain)]')
    expect(screen.getByText('-20%')).toHaveClass('text-[var(--color-gain)]')
    expect(screen.getByText(/changes are against/i)).toBeInTheDocument()
    // Left over 97,400 vs 55,000 before.
    expect(screen.getByText('▲ ฿42,400')).toHaveClass('text-[var(--color-gain)]')

    // 97,400 / 197,400 ≈ 49%.
    expect(screen.getByText('49%')).toBeInTheDocument()
    // 1 May – 20 Jul is 81 days: 100,000 / 81 ≈ ฿1,235 a day.
    expect(screen.getByText(/฿1,235 a day/)).toBeInTheDocument()
  })

  it('marks category changes, with spending up shown as bad', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=categories')
    await screen.findByText('Spending by category')

    // Home: 75,000 vs 60,000 → +25%, a rise in spending.
    expect(screen.getByText('+25%')).toHaveClass('text-[var(--color-loss)]')
    // Food had nothing last period; so did the uncategorized income.
    expect(screen.getAllByText('First time')).toHaveLength(2)
    // Income: salary up 8% is good.
    expect(screen.getByText('+8%')).toHaveClass('text-[var(--color-gain)]')
    expect(screen.getByText('Income by category')).toBeInTheDocument()
    expect(screen.getByText('Uncategorized')).toBeInTheDocument()
  })

  it('lists the largest expenses, falling back to the category name', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=categories')
    await screen.findByText('Largest expenses')

    expect(screen.getByText('May rent')).toBeInTheDocument()
    expect(screen.getByText(/Home, Rent · KBank ·/)).toBeInTheDocument()
    expect(screen.getAllByText('Food').length).toBeGreaterThan(1) // breakdown + row title
    expect(screen.getByText('฿3,200')).toBeInTheDocument()
  })

  it('exports CSV without revoking the download URL before the browser reads it', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const create = vi.fn(() => 'blob:report')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    try {
      renderReports()
      await user.click(await screen.findByRole('button', { name: /export csv/i }))

      expect(click).toHaveBeenCalledTimes(1)
      expect(revoke).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60_000)
      expect(revoke).toHaveBeenCalledWith('blob:report')
    } finally {
      vi.useRealTimers()
      click.mockRestore()
    }
  })

  it('averages from the first record, not the start of the range', async () => {
    // 1 Jul – 20 Jul is 20 days: 100,000 / 20 = ฿5,000 a day.
    vi.mocked(api.getReport).mockResolvedValue({ ...report, dataFrom: '2026-07-01' })
    renderReports()
    expect(await screen.findByText(/฿5,000 a day/)).toBeInTheDocument()
  })

  it('caps the change against a tiny previous amount', async () => {
    vi.mocked(api.getReport).mockResolvedValue({
      ...report,
      spendingByCategory: [{ ...report.spendingByCategory[0], previousAmount: 20 }],
      spendingByLabel: [],
    })
    renderReports()
    expect(await screen.findByText('>+999%')).toBeInTheDocument()
  })

  it('still renders a report from a server without comparisons', async () => {
    vi.mocked(api.getReport).mockResolvedValue(
      api.normalizeReport({
        range: '3M',
        months: report.months,
        totalIncome: report.totalIncome,
        totalExpense: report.totalExpense,
        spendingByCategory: [{ categoryId: 'food', name: 'Food', icon: null, color: null, amount: 100000 }],
      }),
    )
    renderReports()
    expect(await screen.findByText('฿197,400')).toBeInTheDocument()
    expect(screen.getByText('Food')).toBeInTheDocument()
    expect(screen.queryByText(/changes are against/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Largest expenses')).not.toBeInTheDocument()
  })

  it('opens a category to its sub-categories and transactions', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports('?view=categories')
    const card = (await screen.findByText('Spending by category')).closest('section, div')!.parentElement!

    const food = within(card).getByRole('button', { name: /^Food/ })
    expect(food).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Groceries')).not.toBeInTheDocument()

    await user.click(food)
    expect(food).toHaveAttribute('aria-expanded', 'true')
    const range = 'from=2026-05-01&to=2026-07-20'
    expect(screen.getByRole('link', { name: /Groceries/ })).toHaveAttribute(
      'href',
      `/transactions?type=expense&currency=THB&category=groceries&${range}`,
    )
    // The part with no sub-category can't be filtered for: plain text.
    expect(screen.getByText('No sub-category').closest('a')).toBeNull()
    expect(screen.getByRole('link', { name: 'View transactions' })).toHaveAttribute(
      'href',
      `/transactions?type=expense&currency=THB&category=food&${range}`,
    )
  })

  it('draws the spending trend with a table alternative', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=categories')
    await screen.findByText('Spending trend')
    const table = screen.getByRole('table', { name: /spending by category by month/i })
    expect(within(table).getAllByRole('row')).toHaveLength(3) // header + 2 categories
  })

  it('leaves out the trend for a single month or rows without monthly data', async () => {
    vi.mocked(api.getReport).mockResolvedValue({
      ...report,
      spendingByCategory: report.spendingByCategory.map((c) => ({ ...c, monthly: [0, 0, 0] })),
    })
    renderReports('?view=categories')
    await screen.findByText('Spending by category')
    expect(screen.queryByText('Spending trend')).not.toBeInTheDocument()
  })

  it('shows budgets over the range, flagging overspending', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=categories')
    await screen.findByText('Budgets')
    expect(screen.getByText(/counts from the month it was created/)).toBeInTheDocument()
    expect(screen.getByText(/139% · ฿7,000 over/)).toHaveClass('text-[var(--color-loss)]')
    expect(screen.getByText(/83% · ฿10,000 left/)).toBeInTheDocument()
    expect(screen.getByText('3 months')).toBeInTheDocument()
    expect(screen.getByText('2 months')).toBeInTheDocument()
  })

  it('splits recurring from one-off spending', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=categories')
    const title = await screen.findByText('Recurring vs one-off')
    const card = title.closest('div')!.parentElement!
    expect(within(card).getByText('฿45,000')).toBeInTheDocument()
    expect(within(card).getByText('฿55,000')).toBeInTheDocument()
  })

  it('links account and label rows to their transactions', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=categories')
    await screen.findByText('Spending by account')
    const range = 'from=2026-05-01&to=2026-07-20'
    expect(screen.getByRole('link', { name: /KBank/ })).toHaveAttribute(
      'href',
      `/transactions?type=expense&currency=THB&account=kbank&${range}`,
    )
    // Spending with no account is listed but has nothing to filter by.
    expect(screen.getByText('No account').closest('a')).toBeNull()
    expect(screen.getByRole('link', { name: /Trip/ })).toHaveAttribute(
      'href',
      `/transactions?type=expense&currency=THB&label=trip&${range}`,
    )
    expect(screen.getByText('2 items')).toBeInTheDocument()
    expect(screen.getByText('1 item')).toBeInTheDocument()
  })

  it('breaks net worth into cash, investments and debts with their change', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=wealth')
    const card = (await screen.findByText('Net worth breakdown')).closest('div')!.parentElement!
    // The visible rows (the chart's sr-only table repeats the month-end values).
    const rows = card.querySelector('ul')!
    expect(within(rows).getByText('฿322,400')).toBeInTheDocument()
    expect(within(rows).getByText('+฿22,400')).toHaveClass('text-[var(--color-gain)]')
    expect(within(rows).getByText('+฿40,000')).toHaveClass('text-[var(--color-gain)]')
    // Debts went down: shown as a fall, and good.
    expect(within(rows).getByText('-฿10,000')).toHaveClass('text-[var(--color-gain)]')
  })

  it('measures the net worth change from the start of the range', async () => {
    vi.mocked(api.getReport).mockResolvedValue({
      ...report,
      range: '1M',
      months: [report.months[2]],
      opening: { assets: 320000, investments: 640000, debts: 90000, netWorth: 870000 },
    })
    renderReports('?view=wealth')
    // One month, but still a change: 972,400 − 870,000.
    expect(await screen.findByText('+฿102,400')).toBeInTheDocument()
  })

  it('shows debt paid down, with progress against the original amount', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=wealth')
    expect(await screen.findByText('฿10,000 paid')).toBeInTheDocument()
    expect(screen.getByText('30% of ฿100,000 paid off')).toBeInTheDocument()
    // The Visa had no original amount: no progress bar for it.
    expect(screen.getAllByText(/paid off/)).toHaveLength(1)
  })

  it('totals dividends and lists goals', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports('?view=wealth')
    const dividends = (await screen.findByText('Dividends')).closest('div')!.parentElement!
    expect(within(dividends).getAllByText('฿2,700')).toHaveLength(2) // total and PTT
    expect(within(dividends).getByText('2 payments')).toBeInTheDocument()

    expect(screen.getByText('Japan trip')).toBeInTheDocument()
    expect(screen.getByText('฿45,000 to go')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View all' })).toHaveAttribute('href', '/goals')
  })

  it('gives the breakdown chart a table and flags what could not be converted', async () => {
    vi.mocked(api.getReport).mockResolvedValue({ ...report, unconvertedCount: 2 })
    renderReports('?view=wealth')
    const table = await screen.findByRole('table', { name: /net worth breakdown by month/i })
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header + 3 months
    expect(screen.getByText(/2 foreign accounts or holdings left out/)).toBeInTheDocument()
  })

  it('shows a dash, not ฿0, for dividends that could not be converted', async () => {
    vi.mocked(api.getReport).mockResolvedValue({
      ...report,
      dividends: {
        ...report.dividends,
        unconvertedCount: 1,
        bySymbol: [...report.dividends.bySymbol, { symbol: 'VOO', count: 1, netTHB: null }],
      },
    })
    renderReports('?view=wealth')
    const voo = (await screen.findByText('VOO')).closest('li')!
    expect(within(voo).getByText('—')).toBeInTheDocument()
    expect(screen.getByText(/From your Portfolio dividend records/)).toHaveTextContent(
      /1 in another currency left out/,
    )
  })

  it('leaves out the wealth cards for an older server', async () => {
    vi.mocked(api.getReport).mockResolvedValue(
      api.normalizeReport({
        range: '3M',
        months: report.months.map(({ month, income, expense, netWorth }) => ({ month, income, expense, netWorth })),
        totalIncome: report.totalIncome,
        totalExpense: report.totalExpense,
        spendingByCategory: [],
      }),
    )
    renderReports('?view=wealth')
    await screen.findByText('฿972,400')
    expect(screen.queryByText('Net worth breakdown')).not.toBeInTheDocument()
    expect(screen.queryByText('Debt paydown')).not.toBeInTheDocument()
    expect(screen.queryByText('Dividends')).not.toBeInTheDocument()
  })

  it('links "More reports" to their place in the categories view, keeping the period', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    const user = userEvent.setup()
    renderReports('?at=2026-05')
    await screen.findByText('More reports')
    expect(screen.getByRole('link', { name: 'Largest expenses' })).toHaveAttribute(
      'href',
      '/reports?at=2026-05&view=categories#largest-expenses',
    )
    expect(screen.getByRole('link', { name: /All categories/ })).toHaveAttribute(
      'href',
      '/reports?at=2026-05&view=categories',
    )

    await user.click(screen.getByRole('link', { name: 'Spending by account' }))
    expect(await screen.findByText('Spending by category')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Categories & budgets', pressed: true })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Wealth' }))
    expect(await screen.findByText('Net worth')).toBeInTheDocument()
  })

  it('shows the API error', async () => {
    vi.mocked(api.getReport).mockRejectedValue(new Error('boom'))
    renderReports()
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load the report/i)
  })
})

describe('Reports page, year vs year', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 6, 20, 12))
  })
  afterEach(() => vi.useRealTimers())

  // Two years cut at 20 Jul: food up, a gym membership dropped, travel new.
  const thisYear: Report = {
    ...report,
    range: 'custom',
    from: '2026-01-01',
    to: '2026-07-20',
    dataFrom: '2026-01-01',
    months: report.months.map((m, i) => ({ ...m, month: `2026-0${5 + i}` })),
    totalExpense: 100000,
    recurringExpense: 45000,
    spendingByCategory: [
      { ...report.spendingByCategory[0], amount: 60000, monthly: [20000, 20000, 20000] },
      { ...report.spendingByCategory[1], amount: 30000, monthly: [10000, 10000, 10000] },
      { categoryId: 'travel', name: 'Travel', icon: null, color: null, amount: 10000, previousAmount: 0, monthly: [0, 0, 10000], subcategories: [] },
    ],
  }
  const lastYear: Report = {
    ...thisYear,
    from: '2025-01-01',
    to: '2025-07-20',
    dataFrom: '2025-03-01',
    months: thisYear.months.map((m) => ({ ...m, month: m.month.replace('2026', '2025') })),
    totalIncome: 150000,
    totalExpense: 80000,
    recurringExpense: 40000,
    spendingByCategory: [
      { ...report.spendingByCategory[0], amount: 60000, monthly: [20000, 20000, 20000] },
      { ...report.spendingByCategory[1], amount: 15000, monthly: [5000, 5000, 5000], subcategories: [] },
      { categoryId: 'gym', name: 'Gym', icon: null, color: null, amount: 5000, previousAmount: 0, monthly: [5000, 0, 0], subcategories: [] },
    ],
  }

  function renderYears(search = '?view=years') {
    // Each year's figures, over the dates asked for (capped at today, as the server does).
    vi.mocked(api.getReport).mockImplementation(async (p) => {
      if (typeof p === 'string') return thisYear
      const to = p.to > '2026-07-20' ? '2026-07-20' : p.to
      return { ...(p.from.startsWith('2025') ? lastYear : thisYear), from: p.from, to }
    })
    return render(
      <MemoryRouter initialEntries={[`/reports${search}`]}>
        <Reports />
      </MemoryRouter>,
    )
  }

  it('compares this year with last, to the same date', async () => {
    renderYears()
    expect(await screen.findByText('What changed')).toBeInTheDocument()
    expect(api.getReport).toHaveBeenCalledWith({ from: '2026-01-01', to: '2026-07-20' })
    expect(api.getReport).toHaveBeenCalledWith({ from: '2025-01-01', to: '2025-07-20' })
    expect(screen.getByText(/you spent ฿20,000 more \(\+25%\) in 2026 than in 2025/i)).toBeInTheDocument()
    // Records for 2025 begin in March.
    expect(screen.getByText(/records for 2025 start on/i)).toBeInTheDocument()
    expect(screen.getByText(/new in 2026:/i).parentElement).toHaveTextContent('Travel (฿10,000)')
    expect(screen.getByText(/not in 2026:/i).parentElement).toHaveTextContent('Gym (฿5,000)')
    expect(screen.getByText(/at this pace you will spend about/i)).toBeInTheDocument()
  })

  it('opens a category to its sub-categories and both years of transactions', async () => {
    renderYears()
    await screen.findByText('Spending by category')
    await userEvent.click(screen.getByRole('button', { name: /^Food/ }))
    expect(screen.getByText('Groceries')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View 2025 transactions' })).toHaveAttribute(
      'href',
      expect.stringContaining('from=2025-01-01&to=2025-07-20'),
    )
  })

  it('switches to whole years and to income', async () => {
    renderYears()
    await screen.findByText('What changed')
    await userEvent.click(screen.getByRole('button', { name: 'Full year' }))
    await waitFor(() =>
      expect(api.getReport).toHaveBeenCalledWith({ from: '2025-01-01', to: '2025-12-31' }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Income' }))
    expect(await screen.findByText('Income by category')).toBeInTheDocument()
  })

  it('swaps the years', async () => {
    renderYears('?view=years&y=2026&vs=2024')
    await screen.findByText('What changed')
    await userEvent.click(screen.getByRole('button', { name: 'Swap years' }))
    expect(screen.getByLabelText('Year')).toHaveValue('2024')
    expect(screen.getByLabelText('Compared with')).toHaveValue('2026')
  })

  it('sets this year so far against all of last year without calling it a fall', async () => {
    renderYears('?view=years&basis=full')
    expect(await screen.findByText(/part of a year is set against a whole one/i)).toBeInTheDocument()
    expect(screen.getByText(/2026 so far: ฿100,000, 125% of all of 2025/i)).toBeInTheDocument()
    expect(screen.queryByText('Rose the most')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^compare .* instead$/i }))
    expect(await screen.findByText(/you spent ฿20,000 more/i)).toBeInTheDocument()
  })

  it('projects only this year, not a past year cut at today', async () => {
    renderYears('?view=years&y=2025&vs=2026')
    await screen.findByText('What changed')
    expect(screen.queryByText(/at this pace/i)).not.toBeInTheDocument()
  })

  it('loads nothing for the same year twice', async () => {
    renderYears('?view=years&y=2025&vs=2025')
    expect(screen.getByText('Pick two different years to compare.')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(api.getReport).not.toHaveBeenCalled()
  })

  it('clears the hidden period choice when neither year is this year', async () => {
    renderYears('?view=years&basis=full')
    await screen.findByText('What changed')
    await userEvent.selectOptions(screen.getByLabelText('Year'), '2024')
    await userEvent.selectOptions(screen.getByLabelText('Year'), '2026')
    expect(await screen.findByRole('button', { name: /^1 Jan/, pressed: true })).toBeInTheDocument()
  })

  it('opens from "More reports"', async () => {
    vi.mocked(api.getReport).mockResolvedValue(report)
    renderReports()
    await screen.findByText('฿197,400')
    vi.mocked(api.getReport).mockImplementation(async (p) =>
      typeof p !== 'string' && p.from.startsWith('2025') ? lastYear : thisYear,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Year vs year' }))
    expect(await screen.findByText('What changed')).toBeInTheDocument()
  })
})
