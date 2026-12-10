import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, Landmark, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ColorSwatches } from '@/components/ui/ColorSwatches'
import { Card, CardBody } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/PageHeader'
import { DeleteButton } from '@/components/ui/DeleteButton'
import { Sheet } from '@/components/ui/Sheet'
import { reinsert, useUndoableDelete } from '@/lib/useUndoableDelete'
import { formatTHB } from '@/lib/format'
import { ApiError } from '@/lib/api'
import {
  createAccount,
  deleteAccount,
  listAccounts,
  reorderAccounts,
  updateAccount,
  type Account,
  type AccountType,
} from '@/lib/accounts'
import type { Currency } from '@/types'

import { ACCOUNT_TYPES, accountColor, formatMoney } from '@/lib/accountMeta'
import { t } from '@/lib/i18n'

const CURRENCIES: Currency[] = ['THB', 'USD']

const selectClass =
  'h-11 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-[15px] text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-brand-500'


/** A debt balance counts against net worth; everything else adds to it. */
function signedBalance(a: Account): number {
  return a.type === 'debt' ? -a.currentBalance : a.currentBalance
}

export function AccountForm({
  initial,
  onSaved,
  onDelete,
  onClose,
}: {
  initial?: Account
  onSaved: (a: Account, isEdit: boolean) => void
  onDelete?: () => void
  onClose: () => void
}) {
  const isEdit = Boolean(initial)
  const [name, setName] = useState(initial?.name ?? '')
  const [institution, setInstitution] = useState(initial?.institution ?? '')
  const [type, setType] = useState<AccountType>(initial?.type ?? 'bank')
  const [currency, setCurrency] = useState<Currency>(initial?.currency ?? 'THB')
  const [balance, setBalance] = useState(
    initial ? String(initial.balance) : '',
  )
  // null = not picked: the account shows its auto colour (see accountColor).
  const [color, setColor] = useState<string | null>(initial?.color ?? null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) {
      setError(t('Enter a name.'))
      return
    }
    const parsed = balance.trim() === '' ? 0 : Number(balance)
    if (!Number.isFinite(parsed)) {
      setError(t('Enter a valid balance.'))
      return
    }
    setError(null)
    setSaving(true)
    const payload = {
      name: name.trim(),
      type,
      institution: institution.trim(),
      currency,
      balance: parsed,
      color,
    }
    try {
      const saved = initial
        ? await updateAccount(initial.id, payload)
        : await createAccount(payload)
      onSaved(saved, isEdit)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not save. Try again.'))
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <p className="text-sm font-semibold text-[var(--color-ink)]">
            {isEdit ? t('Edit account') : t('New account')}
          </p>
          {error && (
            <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-[var(--color-loss)]">
              {error}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            {ACCOUNT_TYPES.map(({ value, label, icon: IconCmp }) => (
              <button
                key={value}
                type="button"
                onClick={() => setType(value)}
                className={
                  'flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold transition-colors ' +
                  (type === value
                    ? 'bg-brand-600 text-white'
                    : 'bg-[var(--color-canvas)] text-[var(--color-muted)]')
                }
              >
                <IconCmp size={15} aria-hidden />
                {label}
              </button>
            ))}
          </div>

          <Input
            id="account-name"
            label={t('Name')}
            placeholder={t('e.g. SCB Savings')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />

          <Input
            id="account-institution"
            label={t('Institution (optional)')}
            placeholder={t('e.g. SCB')}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
          />

          <div className="flex gap-3">
            <div className="flex-1">
              <Input
                id="account-balance"
                label={
                  type === 'debt'
                    ? t('Starting amount owed')
                    : type === 'investment'
                      ? t('Starting cash balance')
                      : t('Starting balance')
                }
                inputMode="decimal"
                placeholder="0"
                value={balance}
                onChange={(e) => setBalance(e.target.value)}
              />
            </div>
            <div className="w-28">
              <label htmlFor="account-currency" className="text-[13px] font-medium text-[var(--color-muted)]">
                {t('Currency')}
              </label>
              <select
                id="account-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className={selectClass + ' mt-1.5'}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-medium text-[var(--color-muted)]">{t('Colour')}</p>
            <ColorSwatches
              value={color ?? ''}
              onPick={setColor}
              onClear={() => setColor(null)}
              autoColor={initial ? accountColor({ id: initial.id }) : undefined}
            />
          </div>

          {type === 'investment' && (
            <p className="text-xs text-[var(--color-muted)]">
              {t('Only the uninvested cash. Holdings linked to this account in Portfolio are added to its value.')}
            </p>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? t('Saving…') : isEdit ? t('Save changes') : t('Add account')}
            </Button>
          </div>

          {isEdit && onDelete && (
            <DeleteButton
              variant="block"
              label={t('Delete account')}
              onClick={onDelete}
              disabled={saving}
            />
          )}
        </form>
      </CardBody>
    </Card>
  )
}

/** Round chip in the account's colour with its type icon. */
export function AccountChip({ account, size = 32 }: { account: Account; size?: number }) {
  const color = accountColor(account)
  const IconCmp = ACCOUNT_TYPES.find((x) => x.value === account.type)?.icon ?? Landmark
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, backgroundColor: color + '20', color }}
      aria-hidden
    >
      <IconCmp size={Math.round(size / 2)} />
    </span>
  )
}

const moveButtonClass =
  'flex size-10 items-center justify-center rounded-xl text-[var(--color-muted)] hover:text-[var(--color-ink)] disabled:opacity-30 disabled:hover:text-[var(--color-muted)]'

function AccountRow({
  account,
  onEdit,
  onDelete,
  reorder,
}: {
  account: Account
  onEdit: () => void
  onDelete: () => void
  /** Set in reorder mode: show move buttons instead of edit/delete. */
  reorder?: { onUp?: () => void; onDown?: () => void; disabled: boolean }
}) {
  const isDebt = account.type === 'debt'
  const shown = isDebt ? -account.currentBalance : account.currentBalance

  if (reorder) {
    return (
      <div className="flex items-center justify-between gap-3 py-2">
        <AccountChip account={account} />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--color-ink)]">
          {account.name}
        </p>
        <div className="-mr-2 flex shrink-0 items-center">
          <button
            type="button"
            onClick={reorder.onUp}
            disabled={reorder.disabled || !reorder.onUp}
            aria-label={t('Move {name} up', { name: account.name })}
            className={moveButtonClass}
          >
            <ArrowUp size={16} aria-hidden />
          </button>
          <button
            type="button"
            onClick={reorder.onDown}
            disabled={reorder.disabled || !reorder.onDown}
            aria-label={t('Move {name} down', { name: account.name })}
            className={moveButtonClass}
          >
            <ArrowDown size={16} aria-hidden />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <AccountChip account={account} />
      <Link to={`/accounts/${account.id}`} className="min-w-0 flex-1 text-left">
        <p className="truncate text-sm font-semibold text-[var(--color-ink)]">
          {account.name}
        </p>
        {account.institution && (
          <p className="truncate text-xs text-[var(--color-muted)]">
            {account.institution}
          </p>
        )}
      </Link>
      {/* Amount first, then the two icon buttons, so the icons line up in a
          column no matter how long each balance is. */}
      <span
        className={
          'tnum shrink-0 text-sm font-semibold ' +
          (isDebt ? 'text-[var(--color-loss)]' : 'text-[var(--color-ink)]')
        }
      >
        {formatMoney(shown, account.currency)}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onEdit}
          aria-label={t('Edit {name}', { name: account.name })}
          className="-my-1 flex size-10 items-center justify-center rounded-xl text-[var(--color-muted)] hover:text-[var(--color-ink)]"
        >
          <Pencil size={16} aria-hidden />
        </button>
        <DeleteButton label={t('Delete {name}', { name: account.name })} onClick={onDelete} className="-mr-2" />
      </div>
    </div>
  )
}

export function Accounts() {
  const [items, setItems] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [reordering, setReordering] = useState(false)
  const [savingOrder, setSavingOrder] = useState(false)
  const [orderError, setOrderError] = useState<string | null>(null)
  const undoable = useUndoableDelete()

  // The detail screen deletes by coming back here with the account id in
  // router state, so the delete gets the same Undo window as one made here.
  const location = useLocation()
  const navigate = useNavigate()
  const handedOverId = useRef(
    (location.state as { deleteAccountId?: string } | null)?.deleteAccountId,
  )

  useEffect(() => {
    let active = true
    listAccounts()
      .then((rows) => {
        if (!active) return
        setItems(rows)
        const toDelete = handedOverId.current
        if (!toDelete) return
        handedOverId.current = undefined
        // Drop the state so a reload or back/forward doesn't delete again.
        navigate('.', { replace: true, state: null })
        const index = rows.findIndex((a) => a.id === toDelete)
        if (index >= 0) handleDelete(rows[index], index)
      })
      .catch(
        (err) =>
          active &&
          setError(err instanceof ApiError ? err.message : t('Could not load accounts.')),
      )
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, [])

  const netWorth = useMemo(
    () => (items ?? []).reduce((sum, a) => sum + signedBalance(a), 0),
    [items],
  )

  const grouped = useMemo(() => {
    const all = items ?? []
    return ACCOUNT_TYPES.map((t) => ({
      ...t,
      accounts: all.filter((a) => a.type === t.value),
    })).filter((g) => g.accounts.length > 0)
  }, [items])

  /** Swap an account with its neighbour in its type group, then save the group's order. */
  async function move(group: Account[], index: number, by: -1 | 1) {
    const to = index + by
    if (to < 0 || to >= group.length || !items) return
    const ids = group.map((a) => a.id)
    ;[ids[index], ids[to]] = [ids[to], ids[index]]
    // Put the group's accounts back in the slots they held, in the given
    // order. Applied to the current list rather than replacing it with the
    // server's reply, which would bring back an account whose delete is still
    // waiting out its Undo window.
    const arrange = (order: string[]) => (list: Account[] | null) => {
      if (!list) return list
      const byId = new Map(list.map((a) => [a.id, a]))
      const slots = new Set(order.filter((x) => byId.has(x)))
      const queue = order.filter((x) => slots.has(x))
      let next = 0
      return list.map((a) => (slots.has(a.id) ? byId.get(queue[next++])! : a))
    }
    const previous = group.map((a) => a.id)
    setItems(arrange(ids))
    setOrderError(null)
    setSavingOrder(true)
    try {
      await reorderAccounts(ids)
    } catch (err) {
      setItems(arrange(previous))
      setOrderError(err instanceof ApiError ? err.message : t('Could not save the order. Try again.'))
    } finally {
      setSavingOrder(false)
    }
  }

  function upsert(saved: Account) {
    setItems((prev) => {
      const list = prev ?? []
      const old = list.find((a) => a.id === saved.id)
      // The server puts an account that changes type at the end of its new
      // group, so move it to the end here too.
      if (!old || old.type !== saved.type) {
        return [...list.filter((a) => a.id !== saved.id), saved]
      }
      return list.map((a) => (a.id === saved.id ? saved : a))
    })
  }

  function handleDelete(
    account: Account,
    index = (items ?? []).findIndex((a) => a.id === account.id),
  ) {
    setEditingId(null)
    undoable.remove({
      message: t('Deleted “{name}”', { name: account.name }),
      hide: () => setItems((list) => (list ?? []).filter((a) => a.id !== account.id)),
      restore: () => setItems((list) => reinsert(list ?? [], account, index)),
      commit: () => deleteAccount(account.id),
    })
  }

  const editingAccount = items?.find((a) => a.id === editingId)
  // Order is kept per type group, so there's only something to reorder when a
  // group holds two or more accounts.
  const canReorder = grouped.some((g) => g.accounts.length > 1)

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Accounts')}
        subtitle={t('Cash, bank, investments & debts')}
        action={
          reordering ? (
            <Button size="sm" onClick={() => setReordering(false)}>
              {t('Done')}
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              {canReorder && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setReordering(true)
                    setAdding(false)
                    setEditingId(null)
                    setOrderError(null)
                  }}
                >
                  <ArrowUpDown size={16} aria-hidden />
                  {t('Reorder')}
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => {
                  setAdding((v) => !v)
                  setEditingId(null)
                }}
              >
                <Plus size={16} aria-hidden />
                {t('New')}
              </Button>
            </div>
          )
        }
      />

      {items !== null && items.length > 0 && (
        <Card>
          <CardBody className="flex items-center justify-between">
            <span className="text-sm font-medium text-[var(--color-muted)]">{t('Net worth')}</span>
            <span
              className={
                'tnum text-xl font-bold ' +
                (netWorth < 0 ? 'text-[var(--color-loss)]' : 'text-[var(--color-ink)]')
              }
            >
              {formatTHB(netWorth)}
            </span>
          </CardBody>
        </Card>
      )}

      {adding && (
        <Sheet label={t('New account')} onClose={() => setAdding(false)}>
          <AccountForm
            onSaved={(a) => {
              upsert(a)
              setAdding(false)
            }}
            onClose={() => setAdding(false)}
          />
        </Sheet>
      )}
      {editingAccount && (
        <Sheet label={t('Edit account')} onClose={() => setEditingId(null)}>
          <AccountForm
            key={editingAccount.id}
            initial={editingAccount}
            onSaved={(a) => {
              upsert(a)
              setEditingId(null)
            }}
            onDelete={() => handleDelete(editingAccount)}
            onClose={() => setEditingId(null)}
          />
        </Sheet>
      )}
      {undoable.toast}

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

      {items !== null && items.length === 0 && !adding && (
        <Card>
          <CardBody className="flex flex-col items-center gap-3 py-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-[var(--color-canvas)] text-[var(--color-muted)]">
              <Landmark size={22} aria-hidden />
            </span>
            <p className="text-sm text-[var(--color-muted)]">{t('No accounts yet.')}</p>
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus size={16} aria-hidden />
              {t('Add your first account')}
            </Button>
          </CardBody>
        </Card>
      )}

      {reordering && orderError && (
        <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-[var(--color-loss)]">
          {orderError}
        </p>
      )}

      {grouped.map((group) => {
        const GroupIcon = group.icon
        return (
          <div key={group.value} className="space-y-2">
            <div className="flex items-center gap-2 px-1">
              <GroupIcon size={14} className="text-[var(--color-muted)]" aria-hidden />
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                {group.label}
              </p>
            </div>
            <Card>
              <CardBody className="divide-y divide-[var(--color-line)] p-0 px-4">
                {group.accounts.map((account, index) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    reorder={
                      reordering
                        ? {
                            onUp: index > 0 ? () => move(group.accounts, index, -1) : undefined,
                            onDown:
                              index < group.accounts.length - 1
                                ? () => move(group.accounts, index, 1)
                                : undefined,
                            disabled: savingOrder,
                          }
                        : undefined
                    }
                    onEdit={() => {
                      setEditingId(account.id)
                      setAdding(false)
                    }}
                    onDelete={() => handleDelete(account)}
                  />
                ))}
              </CardBody>
            </Card>
          </div>
        )
      })}
    </div>
  )
}
