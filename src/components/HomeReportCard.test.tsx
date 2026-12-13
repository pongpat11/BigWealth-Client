import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HomeReportCard } from './HomeReportCard'
import * as reportsApi from '@/lib/reports'
import type { Report, ReportCategory } from '@/lib/reports'

vi.mock('@/lib/reports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/reports')>()),
  getReport: vi.fn(),
}))

const cat = (categoryId: string | null, name: string, amount: number): ReportCategory => ({
  categoryId,
  name,
  icon: null,
  color: '#f59e0b',
  amount,
  previousAmount: 0,
  monthly: [amount],
  subcategories: [],
})

function makeReport(overrides: Partial<Report> = {}): Report {
  return {
    range: '1M',
    from: '2026-12-01',
    to: '2026-12-13',
    dataFrom: '2026-12-01',
    months: [],
    totalIncome: 80000,
    totalExpense: 50000,
    recurringExpense: 0,
    previous: { from: '2026-11-01', to: '2026-11-13', totalIncome: 80000, totalExpense: 62500 },
    spendingByCategory: [
      cat('food', 'Food', 20000),
      cat('home', 'Home', 15000),
      cat('travel', 'Travel', 10000),
      cat('fun', 'Fun', 5000),
    ],
    incomeByCategory: [],
    topExpenses: [],
    budgets: [],
    spendingByAccount: [],
    spendingByLabel: [],
    opening: null,
    unconvertedCount: 0,
    debts: [],
    dividends: { count: 0, grossTHB: 0, taxTHB: 0, netTHB: 0, unconvertedCount: 0, fxRate: null, bySymbol: [] },
    goals: [],
    ...overrides,
  }
}

function renderCard() {
  return render(
    <MemoryRouter>
      <HomeReportCard />
    </MemoryRouter>,
  )
}

describe('HomeReportCard', () => {
  beforeEach(() => vi.clearAllMocks())

  it("shows this month's left over, savings rate and change in spending", async () => {
    vi.mocked(reportsApi.getReport).mockResolvedValue(makeReport())
    renderCard()
    expect(await screen.findByText('+฿30,000')).toBeInTheDocument()
    expect(screen.getByText('Saved 38%')).toBeInTheDocument()
    expect(screen.getByText('Spent 20% less than last month')).toBeInTheDocument()
    expect(screen.getByText('฿80,000')).toBeInTheDocument()
    expect(screen.getByText('฿50,000')).toBeInTheDocument()
    expect(reportsApi.getReport).toHaveBeenCalledWith('1M')
  })

  it('lists the top three spending categories, each linking to its transactions', async () => {
    vi.mocked(reportsApi.getReport).mockResolvedValue(makeReport())
    renderCard()
    const food = await screen.findByRole('link', { name: /Food/ })
    expect(food).toHaveAttribute('href', expect.stringContaining('category=food'))
    expect(food).toHaveAttribute('href', expect.stringContaining('from=2026-12-01'))
    expect(screen.getByRole('link', { name: /Travel/ })).toBeInTheDocument()
    expect(screen.queryByText('Fun')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /See report/ })).toHaveAttribute('href', '/reports')
  })

  it('leaves out the comparison when last month has nothing to compare with', async () => {
    vi.mocked(reportsApi.getReport).mockResolvedValue(
      makeReport({ previous: { from: '2026-11-01', to: '2026-11-13', totalIncome: 0, totalExpense: 0 } }),
    )
    renderCard()
    await screen.findByText('+฿30,000')
    expect(screen.queryByText(/than last month/)).not.toBeInTheDocument()
  })

  it("doesn't link the uncategorized row, as Transactions can't filter to it", async () => {
    vi.mocked(reportsApi.getReport).mockResolvedValue(
      makeReport({ spendingByCategory: [cat('food', 'Food', 20000), cat(null, 'Other', 9000)] }),
    )
    renderCard()
    expect(await screen.findByText('Uncategorized')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Uncategorized/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Food/ })).toBeInTheDocument()
  })

  it('holds its place while loading', () => {
    vi.mocked(reportsApi.getReport).mockReturnValue(new Promise(() => {}))
    renderCard()
    expect(screen.getByLabelText('Loading…')).toHaveAttribute('aria-busy', 'true')
  })

  it('is hidden when nothing is recorded this month', async () => {
    const report = makeReport({ totalIncome: 0, totalExpense: 0, spendingByCategory: [] })
    vi.mocked(reportsApi.getReport).mockResolvedValue(report)
    const { container } = renderCard()
    expect(screen.getByLabelText('Loading…')).toBeInTheDocument()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('is hidden when the report fails to load', async () => {
    vi.mocked(reportsApi.getReport).mockRejectedValue(new Error('offline'))
    const { container } = renderCard()
    expect(screen.getByLabelText('Loading…')).toBeInTheDocument()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})
