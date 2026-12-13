import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { categoryColor, categoryIconColor } from '@/lib/categoryColor'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, ListChecks, Plus, Repeat, Search, SlidersHorizontal, Tag, Trash2, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { DateInput, Input } from '@/components/ui/Input'
import { Icon } from '@/components/ui/Icon'
import { PageHeader } from '@/components/ui/PageHeader'
import { DeleteButton } from '@/components/ui/DeleteButton'
import { Sheet } from '@/components/ui/Sheet'
import { useQuickAdd } from '@/components/QuickAdd'
import { useUndoableDelete } from '@/lib/useUndoableDelete'
import { useTransactionChanges } from '@/lib/transactionEvents'
import {
  browserTimezone,
  formatDate,
  formatDayHeading,
  formatDateTime,
  nowDateTimeLocalValue,
  toDateTimeLocalValue,
} from '@/lib/format'
import { ApiError } from '@/lib/api'
import { listAccounts, type Account } from '@/lib/accounts'
import { listCategories, type Category } from '@/lib/categories'
import { t } from '@/lib/i18n'
import { listLabels, type Label } from '@/lib/labels'
import {
  createTransaction,
  deleteTransaction,
  deleteTransactions,
  listTransactionPage,
  transferRoute,
  updateTransaction,
  TRANSFER_COLOR,
  TRANSFER_ICON,
  TYPE_FILL,
  type Currency,
  type Transaction,
  type TransactionFilters,
  type TransactionInput,
  type TransactionKind,
} from '@/lib/transactions'
import { formatMoney, formatSignedMoney, totalsByCurrency } from '@/lib/transactionTotals'

const CURRENCIES: Currency[] = ['THB', 'USD']
const FALLBACK_COLOR = '#94a3b8'

const TYPE_OPTIONS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: t('Expense') },
  { value: 'income', label: t('Income') },
  { value: 'transfer', label: t('Transfer') },
]

const selectClass =
  'h-11 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-[15px] text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-brand-500'

function TransactionForm({
  initial,
  onSaved,
  onDelete,
  onClose,
}: {
  initial?: Transaction
  onSaved: (t: Transaction, isEdit: boolean) => void
  onDelete: () => void
  onClose: () => void
}) {
  const isEdit = Boolean(initial)
  const [type, setType] = useState<TransactionKind>(initial?.type ?? 'expense')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  const [currency, setCurrency] = useState<Currency>(
    (initial?.currency as Currency) ?? 'THB',
  )
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '')
  const [subCategoryId, setSubCategoryId] = useState(initial?.subCategoryId ?? '')
  const [accountId, setAccountId] = useState(initial?.accountId ?? '')
  const [toAccountId, setToAccountId] = useState(initial?.toAccountId ?? '')
  const isTransfer = type === 'transfer'
  const [dateTime, setDateTime] = useState(
    initial ? toDateTimeLocalValue(initial.date) : nowDateTimeLocalValue(),
  )
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [labels, setLabels] = useState<Label[]>([])
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>(
    initial?.labels.map((l) => l.id) ?? [],
  )
  const timezone = browserTimezone()

  useEffect(() => {
    let active = true
    listCategories()
      .then((rows) => active && setCategories(rows))
      .catch(() => undefined)
    listAccounts()
      .then((rows) => active && setAccounts(rows))
      .catch(() => undefined)
    listLabels()
      .then((rows) => active && setLabels(rows))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  const topLevel = useMemo(
    () => categories.filter((c) => !c.parentId && c.kind === type),
    [categories, type],
  )
  const subOptions = useMemo(
    () => categories.filter((c) => c.parentId === categoryId),
    [categories, categoryId],
  )
  // Balances don't convert currencies, so a transfer stays within one currency.
  const fromAccount = accounts.find((a) => a.id === accountId)
  const toAccount = accounts.find((a) => a.id === toAccountId)
  // The chosen destination always stays listed, even if it no longer fits (its
  // currency changed since), so the form never shows "Nowhere" for it.
  const toOptions = accounts.filter(
    (a) =>
      a.id === toAccountId ||
      (a.id !== accountId && (!fromAccount || a.currency === fromAccount.currency)),
  )
  // A transfer's currency follows its account(s); it can't be picked separately.
  const currencyLocked = isTransfer && Boolean(fromAccount || toAccount)

  // '' on either side means "Nowhere": money from / to outside your accounts.
  function matchCurrency(account: Account | undefined) {
    if (account && CURRENCIES.includes(account.currency as Currency)) {
      setCurrency(account.currency as Currency)
    }
  }

  function pickFromAccount(id: string) {
    setAccountId(id)
    const from = accounts.find((a) => a.id === id)
    if (!from) return
    matchCurrency(from)
    const to = accounts.find((a) => a.id === toAccountId)
    if (to && (to.id === from.id || to.currency !== from.currency)) setToAccountId('')
  }

  function pickToAccount(id: string) {
    setToAccountId(id)
    if (!fromAccount) matchCurrency(accounts.find((a) => a.id === id))
  }

  function toggleLabel(id: string) {
    setSelectedLabelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError(t('Enter an amount greater than 0.'))
      return
    }
    if (isTransfer) {
      if (!accountId && !toAccountId) {
        setError(t('Pick an account on at least one side.'))
        return
      }
      if (accountId === toAccountId) {
        setError(t('Pick two different accounts.'))
        return
      }
      if ([fromAccount, toAccount].some((a) => a && a.currency !== currency)) {
        setError(t('Both accounts must be in the same currency.'))
        return
      }
    } else if (!categoryId) {
      setError(t('Pick a category.'))
      return
    }
    setSaving(true)
    const common = {
      type,
      amount: value,
      currency,
      note: note.trim() || undefined,
      date: new Date(dateTime).toISOString(),
      timezone,
      labelIds: selectedLabelIds,
    }
    const input: TransactionInput = isTransfer
      ? { ...common, accountId: accountId || undefined, toAccountId: toAccountId || undefined }
      : {
          ...common,
          categoryId,
          subCategoryId: subCategoryId || undefined,
          accountId: accountId || undefined,
        }
    try {
      const saved = initial
        ? await updateTransaction(initial.id, input)
        : await createTransaction(input)
      onSaved(saved, isEdit)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not save. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <p className="text-sm font-semibold text-[var(--color-ink)]">
            {isEdit ? t('Edit transaction') : t('New transaction')}
          </p>
          {error && (
            <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-[var(--color-loss)]">
              {error}
            </p>
          )}

          <div className="flex gap-2" role="group" aria-label={t('Transaction type')}>
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={type === opt.value}
                onClick={() => {
                  setType(opt.value)
                  setCategoryId('')
                  setSubCategoryId('')
                  if (opt.value !== 'transfer') setToAccountId('')
                  // An account carried over from income/expense sets the currency.
                  else matchCurrency(fromAccount)
                }}
                style={type === opt.value ? { backgroundColor: TYPE_FILL[opt.value] } : undefined}
                className={
                  'flex-1 rounded-xl py-2 text-sm font-semibold transition-colors ' +
                  (type === opt.value
                    ? 'text-white'
                    : 'bg-[var(--color-canvas)] text-[var(--color-muted)]')
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex gap-3">
            <div className="flex-1">
              <Input
                id="amount"
                label={t('Amount')}
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="w-28">
              <label htmlFor="currency" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Currency')}
              </label>
              <select
                id="currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                disabled={currencyLocked}
                className={selectClass + ' mt-1.5 disabled:opacity-60'}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isTransfer && (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="from-account" className="text-[13px] font-medium text-[var(--color-muted)]">
                  {t('From account')}
                </label>
                <select
                  id="from-account"
                  value={accountId}
                  onChange={(e) => pickFromAccount(e.target.value)}
                  className={selectClass}
                >
                  <option value="">{t('Nowhere (outside your accounts)')}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.institution ? ` · ${a.institution}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="to-account" className="text-[13px] font-medium text-[var(--color-muted)]">
                  {t('To account')}
                </label>
                <select
                  id="to-account"
                  value={toAccountId}
                  onChange={(e) => pickToAccount(e.target.value)}
                  className={selectClass}
                >
                  <option value="">{t('Nowhere (outside your accounts)')}</option>
                  {toOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.institution ? ` · ${a.institution}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {!isTransfer && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="category" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Category')}
              </label>
              <select
                id="category"
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value)
                  setSubCategoryId('')
                }}
                className={selectClass}
              >
                <option value="">{t('Select…')}</option>
                {topLevel.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isTransfer && subOptions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="subcategory" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Sub-category (optional)')}
              </label>
              <select
                id="subcategory"
                value={subCategoryId}
                onChange={(e) => setSubCategoryId(e.target.value)}
                className={selectClass}
              >
                <option value="">{t('None')}</option>
                {subOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isTransfer && accounts.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="account" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Account (optional)')}
              </label>
              <select
                id="account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className={selectClass}
              >
                <option value="">{t('None')}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.institution ? ` · ${a.institution}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {labels.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-[var(--color-muted)]">{t('Labels')}</span>
              <div className="flex flex-wrap gap-2">
                {labels.map((l) => {
                  const active = selectedLabelIds.includes(l.id)
                  const color = l.color ?? FALLBACK_COLOR
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => toggleLabel(l.id)}
                      style={active ? { backgroundColor: color + '20', color } : undefined}
                      className={
                        'rounded-full px-3 py-1 text-xs font-medium transition-colors ' +
                        (active ? '' : 'bg-[var(--color-canvas)] text-[var(--color-muted)]')
                      }
                    >
                      {l.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="datetime" className="text-[13px] font-medium text-[var(--color-muted)]">
              {t('Date & time')}
            </label>
            <input
              id="datetime"
              type="datetime-local"
              value={dateTime}
              onChange={(e) => setDateTime(e.target.value)}
              className={selectClass}
            />
            <span className="text-xs text-[var(--color-muted)]">
              {t('Saved with your timezone · {timezone}', { timezone })}
            </span>
          </div>

          <Input
            id="note"
            label={t('Note (optional)')}
            type="text"
            placeholder={t('e.g. Lunch with team')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? t('Saving…') : isEdit ? t('Save changes') : t('Add transaction')}
            </Button>
          </div>

          {isEdit && (
            <DeleteButton
              variant="block"
              label={t('Delete transaction')}
              onClick={onDelete}
              disabled={saving}
            />
          )}
        </form>
      </CardBody>
    </Card>
  )
}

function TransactionRow({
  tx,
  onEdit,
  viewAccountId,
  selecting = false,
  selected = false,
}: {
  tx: Transaction
  /** Tapping the row: opens the editor, or toggles the row in select mode. */
  onEdit: (t: Transaction) => void
  /** Multi-select mode: rows show a checkbox instead of opening the editor. */
  selecting?: boolean
  selected?: boolean
  /** The account the list is filtered to, if any: gives a transfer its direction. */
  viewAccountId?: string
}) {
  const cat = tx.category
  const isTransfer = tx.type === 'transfer'
  // Seen from one account, a transfer is money in (destination) or out (source).
  const transferIn = isTransfer && !!viewAccountId && tx.toAccountId === viewAccountId
  const transferOut = isTransfer && !!viewAccountId && tx.accountId === viewAccountId
  const directional = !isTransfer || transferIn || transferOut
  const positive = tx.type === 'income' || transferIn
  const categoryLabel = isTransfer
    ? t('Transfer')
    : tx.subCategory
      ? `${cat?.name ?? ''} · ${tx.subCategory.name}`
      : (cat?.name ?? t('Uncategorized'))
  const color = isTransfer ? TRANSFER_COLOR : categoryColor(cat)
  const iconColor = isTransfer ? TRANSFER_COLOR : categoryIconColor(cat)
  const accountText = isTransfer ? transferRoute(tx) : tx.account?.name
  return (
    <button
      type="button"
      onClick={() => onEdit(tx)}
      {...(selecting && { role: 'checkbox', 'aria-checked': selected })}
      className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-[var(--color-canvas)]"
    >
      {selecting && (
        <span
          aria-hidden
          className={
            'flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors ' +
            (selected
              ? 'border-brand-600 bg-brand-600 text-white'
              : 'border-[var(--color-line)] bg-[var(--color-surface)]')
          }
        >
          {selected && <Check size={14} strokeWidth={3} />}
        </span>
      )}
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: color + '20', color: iconColor }}
      >
        <Icon name={isTransfer ? TRANSFER_ICON : (cat?.icon ?? 'Circle')} size={16} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate text-sm font-semibold text-[var(--color-ink)]">
          <span className="truncate">{tx.note || categoryLabel}</span>
          {tx.recurringRuleId && (
            <Repeat
              size={12}
              className="shrink-0 text-[var(--color-muted)]"
              aria-label={t('Recurring')}
            />
          )}
          {/* Labels show in full in the editor; the row only says it has some. */}
          {tx.labels.length > 0 && (
            <Tag
              size={12}
              className="shrink-0 text-[var(--color-muted)]"
              aria-label={t('Labels: {names}', { names: tx.labels.map((l) => l.name).join(', ') })}
            />
          )}
        </p>
        <p className="truncate text-xs text-[var(--color-muted)]">
          {categoryLabel}
          {accountText ? ` · ${accountText}` : ''}
          {/* Rows sit under a day heading worked out in the browser's zone. A
              row whose own zone shows another calendar date keeps its date. */}
          {toDateTimeLocalValue(tx.date, tx.timezone ?? undefined).slice(0, 10) !==
          toDateTimeLocalValue(tx.date).slice(0, 10)
            ? ` · ${formatDateTime(tx.date, tx.timezone)}`
            : ''}
        </p>
      </div>
      <span
        className={
          'tnum shrink-0 text-sm font-semibold ' +
          // Income stands out; spending stays calm ink; a transfer is grey.
          (positive
            ? 'text-[var(--color-gain)]'
            : directional
              ? 'text-[var(--color-ink)]'
              : 'text-[var(--color-muted)]')
        }
      >
        {!directional ? '' : positive ? '+' : '−'}
        {formatMoney(tx.amount, tx.currency)}
      </span>
    </button>
  )
}

const TYPE_TABS = [
  { value: '', label: t('All') },
  { value: 'income', label: t('Income') },
  { value: 'expense', label: t('Expense') },
  { value: 'transfer', label: t('Transfer') },
] as const

/** Local midnight of a 'YYYY-MM-DD' date, shifted by `addDays`, as an ISO instant. */
function dayStartIso(date: string, addDays = 0): string | undefined {
  const [y, m, d] = date.split('-').map(Number)
  const at = new Date(y, m - 1, d + addDays)
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString()
}

/**
 * Client-side mirror of the API filters, so a row added or edited in place only
 * stays in the list when the server would have returned it for this view.
 */
function matchesFilters(tx: Transaction, f: TransactionFilters): boolean {
  if (f.type && tx.type !== f.type) return false
  if (f.accountId && tx.accountId !== f.accountId && tx.toAccountId !== f.accountId) {
    return false
  }
  if (f.categoryId && tx.categoryId !== f.categoryId && tx.subCategoryId !== f.categoryId) {
    return false
  }
  if (f.labelId && !tx.labels.some((l) => l.id === f.labelId)) return false
  if (f.currency && tx.currency !== f.currency) return false
  const at = new Date(tx.date).getTime()
  if (f.from && at < new Date(f.from).getTime()) return false
  if (f.to && at >= new Date(f.to).getTime()) return false
  if (f.q && !(tx.note ?? '').toLowerCase().includes(f.q.toLowerCase())) return false
  return true
}

/** Group consecutive rows (already newest-first) under a per-day heading. */
function groupByDay(items: Transaction[]): { heading: string; rows: Transaction[] }[] {
  const groups: { heading: string; rows: Transaction[] }[] = []
  for (const tx of items) {
    const heading = formatDayHeading(tx.date)
    const last = groups[groups.length - 1]
    if (last && last.heading === heading) last.rows.push(tx)
    else groups.push({ heading, rows: [tx] })
  }
  return groups
}

export function Transactions() {
  // Filters live in the URL so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams()
  const type = params.get('type') ?? ''
  const accountId = params.get('account') ?? ''
  const categoryId = params.get('category') ?? ''
  const labelId = params.get('label') ?? ''
  const currency = params.get('currency') ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const q = params.get('q') ?? ''

  const [items, setItems] = useState<Transaction[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Adding goes through the app-wide quick-add sheet; the full form below is
  // for editing (and for adding when the page renders outside the app shell).
  const quickAdd = useQuickAdd()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [search, setSearch] = useState(q)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [labels, setLabels] = useState<Label[]>([])
  // Multi-select: pick several rows, then delete them in one go.
  const [selecting, setSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const filters = useMemo<TransactionFilters>(
    () => ({
      type:
        type === 'income' || type === 'expense' || type === 'transfer' ? type : undefined,
      accountId: accountId || undefined,
      categoryId: categoryId || undefined,
      labelId: labelId || undefined,
      currency: currency || undefined,
      from: from ? dayStartIso(from) : undefined,
      // `to` is inclusive in the UI, exclusive in the API: use the next midnight.
      to: to ? dayStartIso(to, 1) : undefined,
      q: q || undefined,
    }),
    [type, accountId, categoryId, labelId, currency, from, to, q],
  )
  const panelFilterCount = [type, accountId, categoryId, labelId, currency, from, to].filter(Boolean).length
  const isFiltered = Boolean(q || panelFilterCount)

  function setParam(key: string, value: string) {
    // A new view: drop the selection so hidden rows can't be deleted by accident.
    setSelectedIds(new Set())
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  }

  // iOS's date picker ignores min/max, so a From after To can be picked; keep
  // the range in order by swapping the ends instead of showing nothing.
  function setDateRange(end: 'from' | 'to', value: string) {
    const other = end === 'from' ? to : from
    const reversed = value && other && (end === 'from' ? value > other : value < other)
    if (!reversed) return setParam(end, value)
    setSelectedIds(new Set())
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('from', end === 'from' ? other : value)
        next.set('to', end === 'from' ? value : other)
        return next
      },
      { replace: true },
    )
  }

  // Debounce typing in the search box before it hits the URL / API.
  useEffect(() => {
    if (search === q) return
    const timer = setTimeout(() => setParam('q', search.trim()), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // The filters the list currently shows; lets an in-flight "Load more" tell
  // that the view changed underneath it.
  const shownFilters = useRef(filters)
  // Rows deleted on screen whose delete may not have reached the server yet
  // (Undo window). A page fetched meanwhile would still contain them.
  const pendingDeleteIds = useRef(new Set<string>())
  const withoutPending = (rows: Transaction[]) =>
    rows.filter((tx) => !pendingDeleteIds.current.has(tx.id))

  useEffect(() => {
    shownFilters.current = filters
    let active = true
    listTransactionPage(filters)
      .then((page) => {
        if (!active) return
        setItems(withoutPending(page.items))
        setNextCursor(page.nextCursor)
        setError(null)
      })
      .catch(
        (err) =>
          active &&
          setError(err instanceof ApiError ? err.message : t('Could not load transactions.')),
      )
    return () => {
      active = false
    }
  }, [filters])

  // Filter options (and the names on the active-filter chips) load only once
  // the panel is opened or a filter is on.
  const needOptions = filtersOpen || panelFilterCount > 0
  useEffect(() => {
    if (!needOptions) return
    let active = true
    listAccounts()
      .then((rows) => active && setAccounts(rows))
      .catch(() => undefined)
    listCategories()
      .then((rows) => active && setCategories(rows))
      .catch(() => undefined)
    listLabels()
      .then((rows) => active && setLabels(rows))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [needOptions])

  async function loadMore() {
    if (!nextCursor) return
    const requested = filters
    setLoadingMore(true)
    try {
      const page = await listTransactionPage(requested, nextCursor)
      // Filters changed while this page was loading: it belongs to the old view.
      if (shownFilters.current !== requested) return
      setItems((prev) => [...(prev ?? []), ...withoutPending(page.items)])
      setNextCursor(page.nextCursor)
    } catch (err) {
      if (shownFilters.current !== requested) return
      setError(err instanceof ApiError ? err.message : t('Could not load more.'))
    } finally {
      setLoadingMore(false)
    }
  }

  function clearFilters() {
    setSearch('')
    setSelectedIds(new Set())
    setParams({}, { replace: true })
  }

  /** Drop the given filters from the URL, keeping the rest (the search too). */
  function clearParams(keys: string[]) {
    setSelectedIds(new Set())
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        keys.forEach((k) => next.delete(k))
        return next
      },
      { replace: true },
    )
  }

  const clearDates = () => clearParams(['from', 'to'])
  // The filter chips and the filter sheet clear only what they show: the
  // search box keeps its text.
  const clearPanelFilters = () =>
    clearParams(['type', 'account', 'category', 'label', 'currency', 'from', 'to'])

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
  }

  function handleSaved(saved: Transaction) {
    const visible = matchesFilters(saved, filters)
    setItems((prev) => {
      const list = (prev ?? []).filter((t) => t.id !== saved.id)
      // A row that no longer fits the active filters drops out of the view.
      const next = visible ? [saved, ...list] : list
      // Keep newest-first so the row lands under the right day.
      return [...next].sort((a, b) => b.date.localeCompare(a.date))
    })
    closeForm()
  }

  // Quick add (and its Undo) update the list in place, keeping loaded pages
  // and the scroll position.
  useTransactionChanges((change) => {
    if (change.kind === 'created') handleSaved(change.tx)
    else setItems((prev) => prev && prev.filter((t) => t.id !== change.tx.id))
  })

  const undoable = useUndoableDelete()

  /**
   * Take `rows` off the list with the Undo toast. Undo puts back only the rows
   * the current view still shows (the filters may have changed meanwhile).
   */
  function removeRows(rows: Transaction[], message: string, commit: () => Promise<unknown>) {
    const ids = new Set(rows.map((tx) => tx.id))
    undoable.remove({
      message,
      hide: () => {
        ids.forEach((id) => pendingDeleteIds.current.add(id))
        const remaining = (items ?? []).filter((tx) => !ids.has(tx.id))
        setItems(remaining)
        // Emptied the loaded rows while more exist: fetch the next page rather
        // than claim there are no transactions.
        if (remaining.length === 0 && nextCursor) void loadMore()
      },
      restore: () => {
        ids.forEach((id) => pendingDeleteIds.current.delete(id))
        const back = rows.filter((tx) => matchesFilters(tx, shownFilters.current))
        setItems((prev) =>
          [...(prev ?? []).filter((tx) => !ids.has(tx.id)), ...back].sort((a, b) =>
            b.date.localeCompare(a.date),
          ),
        )
      },
      commit,
    })
  }

  function handleDelete(tx: Transaction) {
    closeForm()
    removeRows([tx], t('Transaction deleted'), () => deleteTransaction(tx.id))
  }

  function exitSelecting() {
    setSelecting(false)
    setSelectedIds(new Set())
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Only rows still on screen count (one may have been deleted elsewhere).
  const selectedRows = (items ?? []).filter((tx) => selectedIds.has(tx.id))
  const allSelected = items !== null && items.length > 0 && selectedRows.length === items.length

  function handleDeleteSelected() {
    const rows = selectedRows
    if (rows.length === 0) return
    exitSelecting()
    removeRows(
      rows,
      rows.length === 1
        ? t('Transaction deleted')
        : t('{count} transactions deleted', { count: rows.length }),
      () => deleteTransactions(rows.map((tx) => tx.id)),
    )
  }

  const topLevelCategories = categories.filter((c) => !c.parentId)

  // Each active filter as a chip that removes it.
  const activeFilters: { key: string; label: string; clear: () => void }[] = []
  if (type) {
    activeFilters.push({
      key: 'type',
      label: TYPE_TABS.find((tab) => tab.value === type)?.label ?? type,
      clear: () => setParam('type', ''),
    })
  }
  if (accountId) {
    activeFilters.push({
      key: 'account',
      label: accounts.find((a) => a.id === accountId)?.name ?? t('Account'),
      clear: () => setParam('account', ''),
    })
  }
  if (categoryId) {
    activeFilters.push({
      key: 'category',
      label: categories.find((c) => c.id === categoryId)?.name ?? t('Category'),
      clear: () => setParam('category', ''),
    })
  }
  if (labelId) {
    activeFilters.push({
      key: 'label',
      label: labels.find((l) => l.id === labelId)?.name ?? t('Label'),
      clear: () => setParam('label', ''),
    })
  }
  if (currency) {
    activeFilters.push({
      key: 'currency',
      label: t('{currency} only', { currency }),
      clear: () => setParam('currency', ''),
    })
  }
  if (from || to) {
    activeFilters.push({
      key: 'dates',
      label:
        from && to
          ? `${formatDate(from)} – ${formatDate(to)}`
          : from
            ? t('From {date}', { date: formatDate(from) })
            : t('Until {date}', { date: formatDate(to) }),
      clear: clearDates,
    })
  }

  // Money in and out for a filtered view, once every matching row is loaded
  // (a partial sum would mislead).
  const filteredTotals =
    isFiltered && items !== null && items.length > 0 && !nextCursor
      ? totalsByCurrency(items, accountId || undefined)
      : null

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Transactions')}
        action={
          <div className="flex gap-2">
            {selecting ? (
              <Button size="sm" variant="secondary" onClick={exitSelecting}>
                {t('Done')}
              </Button>
            ) : (
              <button
                type="button"
                onClick={() => setSelecting(true)}
                disabled={!items || items.length === 0}
                aria-label={t('Select transactions')}
                title={t('Select transactions')}
                className="inline-flex h-8 items-center justify-center rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)] px-2.5 text-[var(--color-ink)] hover:bg-[var(--color-line)] disabled:opacity-40"
              >
                <ListChecks size={16} aria-hidden />
              </button>
            )}
            <Link
              to="/transactions/import"
              aria-label={t('Import')}
              title={t('Import')}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)] px-2.5 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-line)] sm:px-3"
            >
              <Upload size={16} aria-hidden />
              {/* Icon-only on phones so the header fits next to a long title. */}
              <span className="hidden sm:inline">{t('Import')}</span>
            </Link>
            {/* In the app shell the + lives in the tab bar (desktop: the
                floating button), so the header doesn't repeat it. */}
            {!quickAdd && (
              <Button
                size="sm"
                onClick={() => {
                  if (formOpen && editing === null) {
                    closeForm()
                  } else {
                    setEditing(null)
                    setFormOpen(true)
                  }
                }}
              >
                <Plus size={16} aria-hidden />
                {t('Add')}
              </Button>
            )}
          </div>
        }
      />

      {formOpen && (
        <Sheet label={editing ? t('Edit transaction') : t('New transaction')} onClose={closeForm}>
          <TransactionForm
            key={editing?.id ?? 'new'}
            initial={editing ?? undefined}
            onSaved={handleSaved}
            onDelete={() => editing && handleDelete(editing)}
            onClose={closeForm}
          />
        </Sheet>
      )}
      {undoable.toast}

      {/* Search + filters */}
      <div className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              size={16}
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-muted)]"
            />
            <input
              type="search"
              aria-label={t('Search notes')}
              placeholder={t('Search notes')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={selectClass + ' pl-9'}
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-haspopup="dialog"
            className={
              'flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors ' +
              (panelFilterCount > 0
                ? 'border-brand-600 bg-brand-500/10 text-brand-700'
                : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
            }
          >
            <SlidersHorizontal size={16} aria-hidden />
            {t('Filters')}
            {panelFilterCount > 0 && <span className="tnum">({panelFilterCount})</span>}
          </button>
        </div>

        {(activeFilters.length > 0 || filteredTotals) && (
          <div className="flex flex-wrap items-center gap-2">
            {activeFilters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={f.clear}
                aria-label={t('Remove filter: {name}', { name: f.label })}
                className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-brand-500/10 pl-3 pr-2 text-[13px] font-semibold text-brand-700 hover:bg-brand-500/20"
              >
                <span className="truncate">{f.label}</span>
                <X size={14} aria-hidden className="shrink-0" />
              </button>
            ))}
            {activeFilters.length > 1 && (
              <button
                type="button"
                onClick={clearPanelFilters}
                className="h-8 px-1 text-[13px] font-medium text-[var(--color-muted)] hover:text-[var(--color-ink)]"
              >
                {t('Clear all')}
              </button>
            )}
            {filteredTotals && (
              <p className="tnum ml-auto text-xs text-[var(--color-muted)]">
                {t('{count} transactions', { count: items?.length ?? 0 })}
                {filteredTotals.map((total) => (
                  <span key={total.currency}>
                    {total.inflow > 0 && (
                      <>
                        {' · '}
                        {t('In')}{' '}
                        <span className="font-semibold text-[var(--color-gain)]">
                          {formatSignedMoney(total.inflow, total.currency)}
                        </span>
                      </>
                    )}
                    {total.outflow > 0 && (
                      <>
                        {' · '}
                        {t('Out')}{' '}
                        <span className="font-semibold text-[var(--color-ink)]">
                          {formatSignedMoney(-total.outflow, total.currency)}
                        </span>
                      </>
                    )}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}

        {filtersOpen && (
          <Sheet label={t('Filters')} onClose={() => setFiltersOpen(false)}>
            <Card>
              <CardBody className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-[var(--color-ink)]">{t('Filters')}</p>
                  {panelFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={clearPanelFilters}
                      className="text-sm font-medium text-brand-600 hover:text-brand-700"
                    >
                      {t('Clear filters')}
                    </button>
                  )}
                </div>
                <div
                  className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--color-canvas)] p-1"
                  role="group"
                  aria-label={t('Transaction type')}
                >
                  {TYPE_TABS.map((tab) => (
                    <button
                      key={tab.label}
                      type="button"
                      aria-pressed={type === tab.value}
                      onClick={() => setParam('type', tab.value)}
                      className={
                        'h-9 rounded-lg text-sm font-semibold transition-colors ' +
                        (type === tab.value
                          ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                          : 'text-[var(--color-muted)]')
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
                <label htmlFor="filter-account" className="text-[13px] font-medium text-[var(--color-muted)]">
                  {t('In account')}
                </label>
                <select
                  id="filter-account"
                  value={accountId}
                  onChange={(e) => setParam('account', e.target.value)}
                  className={selectClass}
                >
                  <option value="">{t('Any')}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
                <label htmlFor="filter-category" className="text-[13px] font-medium text-[var(--color-muted)]">
                  {t('In category')}
                </label>
                <select
                  id="filter-category"
                  value={categoryId}
                  onChange={(e) => setParam('category', e.target.value)}
                  className={selectClass}
                >
                  <option value="">{t('Any')}</option>
                  {topLevelCategories.map((c) => (
                    <optgroup key={c.id} label={c.name}>
                      <option value={c.id}>{t('All {name}', { name: c.name })}</option>
                      {categories
                        .filter((sub) => sub.parentId === c.id)
                        .map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              {/* Shown once labels exist, or while a label link (e.g. from Reports) filters the list. */}
              {(labels.length > 0 || labelId) && (
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label htmlFor="filter-label" className="text-[13px] font-medium text-[var(--color-muted)]">
                    {t('With label')}
                  </label>
                  <select
                    id="filter-label"
                    value={labelId}
                    onChange={(e) => setParam('label', e.target.value)}
                    className={selectClass}
                  >
                    <option value="">{t('Any')}</option>
                    {labels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                    {/* A link can name a label that is gone: show that it still filters. */}
                    {labelId && !labels.some((l) => l.id === labelId) && (
                      <option value={labelId}>{t('Unknown label')}</option>
                    )}
                  </select>
                </div>
              )}
              {/* Set by Reports links, which count THB only. */}
              {currency && (
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label htmlFor="filter-currency" className="text-[13px] font-medium text-[var(--color-muted)]">
                    {t('Currency')}
                  </label>
                  <select
                    id="filter-currency"
                    value={currency}
                    onChange={(e) => setParam('currency', e.target.value)}
                    className={selectClass}
                  >
                    <option value="">{t('Any')}</option>
                    <option value="THB">THB</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-from" className="text-[13px] font-medium text-[var(--color-muted)]">
                  {t('From')}
                </label>
                <DateInput
                  id="filter-from"
                  value={from}
                  placeholder={t('Any')}
                  max={to || undefined}
                  onChange={(e) => setDateRange('from', e.target.value)}
                  className={selectClass}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-to" className="text-[13px] font-medium text-[var(--color-muted)]">
                  {t('To')}
                </label>
                <DateInput
                  id="filter-to"
                  value={to}
                  placeholder={t('Any')}
                  min={from || undefined}
                  onChange={(e) => setDateRange('to', e.target.value)}
                  className={selectClass}
                />
              </div>
                </div>
                <Button className="w-full" onClick={() => setFiltersOpen(false)}>
                  {t('Show results')}
                </Button>
              </CardBody>
            </Card>
          </Sheet>
        )}
      </div>

      {selecting && items !== null && items.length > 0 && (
        <div
          role="toolbar"
          aria-label={t('Select transactions')}
          className="sticky top-2 z-20 flex items-center gap-2 rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-2 pl-4 shadow-md"
        >
          <p className="tnum min-w-0 flex-1 text-sm font-semibold text-[var(--color-ink)]" aria-live="polite">
            {t('{count} selected', { count: selectedRows.length })}
          </p>
          <button
            type="button"
            onClick={() =>
              setSelectedIds(allSelected ? new Set() : new Set(items.map((tx) => tx.id)))
            }
            className="h-9 shrink-0 rounded-xl px-3 text-sm font-medium text-brand-600 hover:bg-brand-500/10"
          >
            {allSelected ? t('Clear selection') : t('Select all')}
          </button>
          <button
            type="button"
            onClick={handleDeleteSelected}
            disabled={selectedRows.length === 0}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--color-loss)] px-3 text-sm font-semibold text-white disabled:opacity-40"
          >
            <Trash2 size={16} aria-hidden />
            {t('Delete selected')}
          </button>
        </div>
      )}

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-[var(--color-loss)]">
              {error}
            </p>
          </CardBody>
        </Card>
      )}

      {!error && items === null && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>
          </CardBody>
        </Card>
      )}

      {items !== null && items.length === 0 && !nextCursor && (
        <Card>
          <CardBody className="space-y-2">
            <p className="text-sm text-[var(--color-muted)]">
              {isFiltered
                ? t('No transactions match these filters.')
                : t('No transactions yet. Add your first one.')}
            </p>
            {isFiltered ? (
              <button
                type="button"
                onClick={clearFilters}
                className="text-sm font-medium text-brand-600 hover:text-brand-700"
              >
                {t('Clear filters')}
              </button>
            ) : (
              quickAdd && (
                <Button size="sm" onClick={quickAdd}>
                  <Plus size={16} aria-hidden />
                  {t('Add transaction')}
                </Button>
              )
            )}
          </CardBody>
        </Card>
      )}

      {items !== null &&
        items.length > 0 &&
        groupByDay(items).map((group, index, groups) => {
          // The oldest day shown may go on in the next page: no partial net.
          const net =
            nextCursor && index === groups.length - 1
              ? []
              : totalsByCurrency(group.rows, accountId || undefined)
          return (
          <section key={group.heading} aria-label={group.heading} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <h2 className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
                {group.heading}
              </h2>
              {net.length > 0 && (
                <p className="tnum text-xs font-semibold text-[var(--color-muted)]">
                  <span className="sr-only">{t('Net')} </span>
                  {net.map((n) => formatSignedMoney(n.net, n.currency)).join(' · ')}
                </p>
              )}
            </div>
            <Card>
              <CardBody className="divide-y divide-[var(--color-line)] py-0">
                {group.rows.map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    tx={tx}
                    viewAccountId={accountId || undefined}
                    selecting={selecting}
                    selected={selectedIds.has(tx.id)}
                    onEdit={(t) => {
                      if (selecting) {
                        toggleSelected(t.id)
                        return
                      }
                      setEditing(t)
                      setFormOpen(true)
                    }}
                  />
                ))}
              </CardBody>
            </Card>
          </section>
          )
        })}

      {items !== null && nextCursor && (
        <Button
          variant="secondary"
          className="w-full"
          onClick={loadMore}
          disabled={loadingMore}
        >
          {loadingMore ? t('Loading…') : t('Load more')}
        </Button>
      )}
    </div>
  )
}
