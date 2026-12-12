import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './api'
import { listAccounts } from './accounts'
import { listTransactions } from './transactions'
import { loadHomeScreen, resetHomeScreen } from './dashboard'

vi.mock('./api', () => ({ apiFetch: vi.fn() }))
vi.mock('./auth', () => ({ getAccessToken: () => 'token' }))
vi.mock('./accounts', () => ({ listAccounts: vi.fn() }))
vi.mock('./transactions', () => ({ listTransactions: vi.fn() }))

const summary = { netWorth: 1, totalAssets: 1, totalDebt: 0, monthDelta: 0, cashFlow: [] }
const account = { id: 'a1' }
const txs = [1, 2, 3, 4, 5].map((n) => ({ id: `t${n}` }))

describe('loadHomeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetHomeScreen()
    vi.mocked(listAccounts).mockResolvedValue([account] as never)
    vi.mocked(listTransactions).mockResolvedValue(txs as never)
  })

  it('loads in one request when the server sends the extras', async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ...summary,
      accounts: [account],
      recentTransactions: txs.slice(0, 4),
    })
    const home = await loadHomeScreen()
    expect(apiFetch).toHaveBeenCalledWith(
      '/dashboard/summary?accounts=true&recent=4',
      expect.anything(),
    )
    expect(home.accounts).toEqual([account])
    expect(home.recent.map((t) => t.id)).toEqual(['t1', 't2', 't3', 't4'])
    expect(listAccounts).not.toHaveBeenCalled()
    expect(listTransactions).not.toHaveBeenCalled()
  })

  it('asks an older server for the rest, then asks in parallel from the start', async () => {
    vi.mocked(apiFetch).mockResolvedValue(summary)
    const first = await loadHomeScreen()
    expect(first.accounts).toEqual([account])
    expect(first.recent).toHaveLength(4)
    expect(listTransactions).toHaveBeenCalledWith(4)

    vi.mocked(apiFetch).mockClear()
    let resolveSummary: (s: typeof summary) => void = () => {}
    vi.mocked(apiFetch).mockReturnValue(new Promise((r) => (resolveSummary = r)))
    const second = loadHomeScreen()
    // Accounts and transactions are already asked for while the summary loads.
    expect(apiFetch).toHaveBeenCalledWith('/dashboard/summary', expect.anything())
    expect(listAccounts).toHaveBeenCalledTimes(2)
    resolveSummary(summary)
    expect((await second).summary).toEqual(summary)
  })
})
