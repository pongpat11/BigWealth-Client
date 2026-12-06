import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, CreditCard, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/PageHeader'
import { DeleteButton } from '@/components/ui/DeleteButton'
import { Sheet } from '@/components/ui/Sheet'
import { reinsert, useUndoableDelete } from '@/lib/useUndoableDelete'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { ApiError } from '@/lib/api'
import {
  createAccount,
  deleteAccount,
  listAccounts,
  updateAccount,
  type Account,
  type DebtKind,
} from '@/lib/accounts'
import { nextDueDate, toDateKey } from '@/lib/dueDate'
import { formatDate, formatTHB } from '@/lib/format'
import { t } from '@/lib/i18n'
import { monthsFromNow, simulatePayoff, type PayoffDebt } from '@/lib/payoff'

/** Annual rate at or above which a debt is flagged as expensive. */
const HIGH_RATE = 15

const KINDS: { value: DebtKind; label: string }[] = [
  { value: 'loan', label: t('Loan') },
  { value: 'credit_card', label: t('Credit card') },
]

function isCard(d: Account): boolean {
  return d.debtKind === 'credit_card'
}

/** A day-of-month field: '' → null; NaN unless a whole number 1–31. */
function optionalDay(value: string): number | null {
  const n = optionalNumber(value)
  return n === null || (Number.isInteger(n) && n >= 1 && n <= 31) ? n : NaN
}

type Strategy = 'snowball' | 'avalanche'
const STRATEGIES: { value: Strategy; label: string; hint: string }[] = [
  { value: 'snowball', label: t('Snowball'), hint: t('Smallest balance first — quick wins.') },
  { value: 'avalanche', label: t('Avalanche'), hint: t('Highest interest first — costs the least.') },
]

function money(amount: number, currency: string): string {
  return currency === 'THB'
    ? formatTHB(amount)
    : `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`
}

/** Payoff order: snowball = smallest balance, avalanche = highest rate. */
function sortDebts(debts: Account[], strategy: Strategy): Account[] {
  return [...debts].sort((a, b) =>
    strategy === 'snowball'
      ? a.currentBalance - b.currentBalance
      : (b.interestRate ?? 0) - (a.interestRate ?? 0) || a.currentBalance - b.currentBalance,
  )
}

/** THB debts with a minimum payment and a known rate (blank is unknown, not 0%). */
function plannable(d: Account): boolean {
  return d.currency === 'THB' && (d.minPayment ?? 0) > 0 && d.interestRate != null
}

function toPlan(list: Account[]): PayoffDebt[] {
  return list.filter(plannable).map((d) => ({
    id: d.id,
    balance: d.currentBalance,
    rate: d.interestRate ?? 0,
    minPayment: d.minPayment ?? 0,
  }))
}

/** '' → null (clear); otherwise the parsed number, or NaN when invalid. */
function optionalNumber(value: string): number | null {
  return value.trim() === '' ? null : Number(value)
}

function DebtForm({
  initial,
  onSaved,
  onDelete,
  onClose,
}: {
  initial?: Account
  onSaved: (a: Account) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [kind, setKind] = useState<DebtKind>(initial?.debtKind ?? 'loan')
  const card = kind === 'credit_card'
  const [name, setName] = useState(initial?.name ?? '')
  const [lender, setLender] = useState(initial?.institution ?? '')
  const [balance, setBalance] = useState(initial ? String(initial.balance) : '')
  const [original, setOriginal] = useState(
    initial?.originalAmount != null ? String(initial.originalAmount) : '',
  )
  const [rate, setRate] = useState(
    initial?.interestRate != null ? String(initial.interestRate) : '',
  )
  const [minPayment, setMinPayment] = useState(
    initial?.minPayment != null ? String(initial.minPayment) : '',
  )
  const [limit, setLimit] = useState(
    initial?.creditLimit != null ? String(initial.creditLimit) : '',
  )
  const [statementDay, setStatementDay] = useState(
    initial?.statementDay != null ? String(initial.statementDay) : '',
  )
  const [dueDay, setDueDay] = useState(initial?.dueDay != null ? String(initial.dueDay) : '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const owed = balance.trim() === '' ? 0 : Number(balance)
    // Only the fields this kind shows are sent; the other kind's details stay
    // stored (just hidden), so switching kinds by mistake loses nothing.
    const kindFields = card
      ? { creditLimit: optionalNumber(limit), statementDay: optionalDay(statementDay) }
      : { originalAmount: optionalNumber(original) }
    const loan = {
      interestRate: optionalNumber(rate),
      minPayment: optionalNumber(minPayment),
      debtKind: kind,
      dueDay: optionalDay(dueDay),
      ...kindFields,
    }
    if (!name.trim()) {
      setError(t('Enter a name.'))
      return
    }
    if (!Number.isFinite(owed) || owed < 0) {
      setError(t('Enter a valid amount owed.'))
      return
    }
    if (loan.interestRate !== null && !(loan.interestRate >= 0 && loan.interestRate <= 100)) {
      setError(t('Interest rate must be between 0 and 100.'))
      return
    }
    const nonNegative = (n: number | null | undefined) => n == null || n >= 0
    if (
      !nonNegative(loan.minPayment) ||
      !nonNegative(kindFields.originalAmount) ||
      !nonNegative(kindFields.creditLimit)
    ) {
      setError(t('Amounts cannot be negative.'))
      return
    }
    if (Number.isNaN(kindFields.statementDay) || Number.isNaN(loan.dueDay)) {
      setError(t('Enter a day of the month from 1 to 31.'))
      return
    }
    setError(null)
    setSaving(true)
    const payload = { name: name.trim(), institution: lender.trim(), balance: owed, ...loan }
    try {
      const saved = initial
        ? await updateAccount(initial.id, payload)
        : await createAccount({ ...payload, type: 'debt', currency: 'THB' })
      onSaved(saved)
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
            {initial ? t('Edit debt') : t('New debt')}
          </p>
          {error && (
            <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-[var(--color-loss)]">
              {error}
            </p>
          )}
          <div className="flex gap-2" role="group" aria-label={t('Debt type')}>
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => setKind(k.value)}
                className={
                  'flex-1 rounded-xl py-2 text-sm font-semibold transition-colors ' +
                  (kind === k.value
                    ? 'bg-brand-600 text-white'
                    : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
                }
              >
                {k.label}
              </button>
            ))}
          </div>
          <Input
            id="debt-name"
            label={t('Name')}
            placeholder={card ? t('e.g. KBank Platinum') : t('e.g. Car loan')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            id="debt-lender"
            label={t('Lender (optional)')}
            placeholder={t('e.g. TTB')}
            value={lender}
            onChange={(e) => setLender(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="debt-balance"
              label={initial ? t('Starting amount owed') : t('Amount owed')}
              inputMode="decimal"
              placeholder="0"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
            />
            {card ? (
              <Input
                id="debt-limit"
                label={t('Credit limit')}
                inputMode="decimal"
                placeholder={t('Optional')}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            ) : (
              <Input
                id="debt-original"
                label={t('Originally borrowed')}
                inputMode="decimal"
                placeholder={t('Optional')}
                value={original}
                onChange={(e) => setOriginal(e.target.value)}
              />
            )}
            <Input
              id="debt-rate"
              label={t('Interest rate (% / year)')}
              inputMode="decimal"
              placeholder={t('Optional')}
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
            <Input
              id="debt-min"
              label={t('Minimum payment / month')}
              inputMode="decimal"
              placeholder={t('Optional')}
              value={minPayment}
              onChange={(e) => setMinPayment(e.target.value)}
            />
            {card && (
              <Input
                id="debt-statement-day"
                label={t('Statement day')}
                inputMode="numeric"
                placeholder={t('e.g. 25')}
                value={statementDay}
                onChange={(e) => setStatementDay(e.target.value)}
              />
            )}
            <Input
              id="debt-due-day"
              label={t('Payment due day')}
              inputMode="numeric"
              placeholder={card ? t('e.g. 15') : t('Optional')}
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
            />
          </div>
          <p className="text-xs text-[var(--color-muted)]">
            {t('With a due day, Home reminds you a few days before each payment.')}
          </p>
          {initial && (
            <p className="text-xs text-[var(--color-muted)]">
              {t('Payments recorded as transactions on this account lower what you owe automatically.')}
            </p>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? t('Saving…') : initial ? t('Save changes') : t('Add debt')}
            </Button>
          </div>

          {initial && (
            <DeleteButton
              variant="block"
              label={t('Delete debt')}
              onClick={onDelete}
              disabled={saving}
            />
          )}
        </form>
      </CardBody>
    </Card>
  )
}

function DebtRow({
  debt,
  order,
  paidOffIn,
  onEdit,
}: {
  debt: Account
  order: number
  /** Months until cleared under the current plan, when known. */
  paidOffIn?: number
  onEdit: (a: Account) => void
}) {
  const owed = debt.currentBalance
  const card = isCard(debt)
  const original = card ? null : (debt.originalAmount ?? null)
  const paidPct =
    original && original > 0 ? Math.min(Math.max(((original - owed) / original) * 100, 0), 100) : null
  const limit = card && debt.creditLimit ? debt.creditLimit : null
  const usedPct = limit ? Math.max((owed / limit) * 100, 0) : null
  const highRate = (debt.interestRate ?? 0) >= HIGH_RATE
  const terms = [
    debt.interestRate != null ? `${debt.interestRate}%` : null,
    debt.minPayment != null ? t('{amount}/mo', { amount: money(debt.minPayment, debt.currency) }) : null,
    debt.dueDay != null && owed > 0
      ? t('Due {date}', { date: formatDate(toDateKey(nextDueDate(debt.dueDay))) })
      : null,
    paidOffIn !== undefined ? t('Paid off {month}', { month: monthsFromNow(paidOffIn) }) : null,
  ].filter(Boolean)

  return (
    <button
      type="button"
      onClick={() => onEdit(debt)}
      aria-label={t('Edit debt {name}', { name: debt.name })}
      className="flex w-full items-start gap-3 py-3.5 text-left transition-colors hover:bg-[var(--color-canvas)]"
    >
      <span className="tnum flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-canvas)] text-xs font-semibold text-[var(--color-muted)]">
        {order}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-sm font-semibold text-[var(--color-ink)]">
            {card && (
              <CreditCard
                size={14}
                className="mr-1.5 inline-block align-[-2px] text-[var(--color-muted)]"
                aria-label={t('Credit card')}
              />
            )}
            {debt.name}
            {debt.institution && (
              <span className="font-normal text-[var(--color-muted)]"> · {debt.institution}</span>
            )}
          </p>
          <span className="tnum shrink-0 text-sm font-semibold text-[var(--color-loss)]">
            {money(owed, debt.currency)}
          </span>
        </div>
        {usedPct !== null && limit !== null && (
          <>
            <ProgressBar value={Math.min(usedPct, 100)} max={100} />
            <p className="tnum text-xs text-[var(--color-muted)]">
              {t('{pct}% of {amount} limit used', {
                pct: Math.round(usedPct),
                amount: money(limit, debt.currency),
              })}
            </p>
          </>
        )}
        {paidPct !== null && original !== null && (
          <>
            <ProgressBar value={paidPct} max={100} tone="brand" />
            <p className="tnum text-xs text-[var(--color-muted)]">
              {t('{pct}% paid off · {amount} borrowed', {
                pct: Math.round(paidPct),
                amount: money(original, debt.currency),
              })}
            </p>
          </>
        )}
        {(terms.length > 0 || highRate) && (
          <p className="tnum flex flex-wrap items-center gap-x-2 text-xs text-[var(--color-muted)]">
            {terms.join(' · ')}
            {highRate && (
              <span className="flex items-center gap-1 font-medium text-[var(--color-loss)]">
                <AlertTriangle size={12} aria-hidden />
                {t('High interest')}
              </span>
            )}
          </p>
        )}
      </div>
    </button>
  )
}

export function Debts() {
  const [debts, setDebts] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [strategy, setStrategy] = useState<Strategy>('avalanche')
  const [extra, setExtra] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Account | null>(null)

  useEffect(() => {
    let active = true
    listAccounts()
      .then((rows) => active && setDebts(rows.filter((a) => a.type === 'debt')))
      .catch(
        (err) =>
          active && setError(err instanceof ApiError ? err.message : t('Could not load debts.')),
      )
    return () => {
      active = false
    }
  }, [])

  const ordered = useMemo(() => sortDebts(debts ?? [], strategy), [debts, strategy])
  // Totals are THB only — there's no FX conversion yet.
  const thb = ordered.filter((d) => d.currency === 'THB')
  const totalOwed = thb.reduce((s, d) => s + d.currentBalance, 0)
  const totalMin = thb.reduce((s, d) => s + (d.minPayment ?? 0), 0)
  const foreignCount = ordered.length - thb.length

  // The plan covers plannable debts (see `plannable`); others are listed as gaps.
  const extraValue = Math.max(Number(extra) || 0, 0)
  const plan = useMemo(() => simulatePayoff(toPlan(ordered), extraValue), [ordered, extraValue])
  const otherStrategy: Strategy = strategy === 'avalanche' ? 'snowball' : 'avalanche'
  const otherLabel = STRATEGIES.find((s) => s.value === otherStrategy)!.label
  const otherPlan = useMemo(
    () => simulatePayoff(toPlan(sortDebts(debts ?? [], otherStrategy)), extraValue),
    [debts, otherStrategy, extraValue],
  )
  const planned = toPlan(ordered)
  const unplanned = thb.filter((d) => !plannable(d) && d.currentBalance > 0)
  const interestDiff = otherPlan.totalInterest - plan.totalInterest

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
  }

  function handleSaved(saved: Account) {
    setDebts((prev) => {
      const list = prev ?? []
      return list.some((a) => a.id === saved.id)
        ? list.map((a) => (a.id === saved.id ? saved : a))
        : [...list, saved]
    })
    closeForm()
  }

  const undoable = useUndoableDelete()

  function handleDelete(debt: Account) {
    closeForm()
    const index = (debts ?? []).findIndex((a) => a.id === debt.id)
    undoable.remove({
      message: t('Deleted “{name}”', { name: debt.name }),
      hide: () => setDebts((prev) => (prev ?? []).filter((a) => a.id !== debt.id)),
      restore: () => setDebts((prev) => reinsert(prev ?? [], debt, index)),
      commit: () => deleteAccount(debt.id),
    })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Debts')}
        action={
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
        }
      />

      {formOpen && (
        <Sheet label={editing ? t('Edit debt') : t('New debt')} onClose={closeForm}>
          <DebtForm
            key={editing?.id ?? 'new'}
            initial={editing ?? undefined}
            onSaved={handleSaved}
            onDelete={() => editing && handleDelete(editing)}
            onClose={closeForm}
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

      {!error && debts === null && (
        <Card>
          <CardBody>
            <p className="text-sm text-[var(--color-muted)]">{t('Loading…')}</p>
          </CardBody>
        </Card>
      )}

      {debts !== null && debts.length === 0 && (
        <Card>
          <CardBody className="flex flex-col items-center gap-3 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-[var(--color-canvas)] text-[var(--color-muted)]">
              <CreditCard size={22} aria-hidden />
            </span>
            <p className="text-sm text-[var(--color-muted)]">
              {t('No debts tracked. Add a loan or credit card to plan paying it off.')}
            </p>
          </CardBody>
        </Card>
      )}

      {debts !== null && debts.length > 0 && (
        <>
          <Card>
            <CardBody className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-muted)]">
                {t('Total owed')}
              </p>
              <p className="tnum text-[22px] font-bold text-[var(--color-loss)]">
                {formatTHB(totalOwed)}
              </p>
              <p className="tnum text-xs text-[var(--color-muted)]">
                {totalMin > 0 && t('Minimum payments {amount}/mo', { amount: formatTHB(totalMin) })}
                {totalMin > 0 && foreignCount > 0 && ' · '}
                {foreignCount > 0 &&
                  (foreignCount === 1
                    ? t('Excludes 1 non-THB debt')
                    : t('Excludes {n} non-THB debts', { n: foreignCount }))}
              </p>
            </CardBody>
          </Card>

          <div className="space-y-1.5">
            <div className="flex gap-2" role="group" aria-label={t('Payoff strategy')}>
              {STRATEGIES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={strategy === s.value}
                  onClick={() => setStrategy(s.value)}
                  className={
                    'flex-1 rounded-xl py-2 text-sm font-semibold transition-colors ' +
                    (strategy === s.value
                      ? 'bg-brand-600 text-white'
                      : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)]')
                  }
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p className="px-1 text-xs text-[var(--color-muted)]">
              {STRATEGIES.find((s) => s.value === strategy)?.hint}{' '}
              {t('Pay extra toward #1, minimums on the rest.')}
            </p>
          </div>

          {(planned.length > 0 || unplanned.length > 0) && (
            <Card>
              <CardBody className="space-y-3">
                {planned.length > 0 && (
                  <>
                  <Input
                    id="payoff-extra"
                    label={t('Extra per month (฿)')}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="100"
                    placeholder="0"
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                  />
                  {plan.months === null ? (
                    <p role="status" className="text-sm text-[var(--color-loss)]">
                      {t("The payments don't cover the interest, so these debts never get paid off. Add an extra amount per month.")}
                    </p>
                  ) : (
                    <div role="status" className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-[var(--color-muted)]">
                          {unplanned.length > 0 ? t('Planned debts paid off by') : t('Debt-free by')}
                        </p>
                        <p className="tnum text-lg font-bold text-[var(--color-ink)]">
                          {monthsFromNow(plan.months)}
                        </p>
                        <p className="tnum text-xs text-[var(--color-muted)]">
                          {plan.months === 1 ? t('1 month') : t('{n} months', { n: plan.months })}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--color-muted)]">{t("Interest you'll pay")}</p>
                        <p className="tnum text-lg font-bold text-[var(--color-loss)]">
                          {formatTHB(plan.totalInterest)}
                        </p>
                        <p className="tnum text-xs text-[var(--color-muted)]">
                          {otherPlan.months === null
                            ? t('{strategy} never pays off', { strategy: otherLabel })
                            : interestDiff > 0.5
                              ? t('{amount} less than {strategy}', { amount: formatTHB(interestDiff), strategy: otherLabel })
                              : interestDiff < -0.5
                              ? t('{amount} more than {strategy}', { amount: formatTHB(-interestDiff), strategy: otherLabel })
                              : t('Same as {strategy}', { strategy: otherLabel })}
                        </p>
                      </div>
                    </div>
                  )}
                  </>
                )}
                {unplanned.length > 0 && (
                  <p className="text-xs text-[var(--color-muted)]">
                    {t('Not in the payoff plan yet (add a minimum payment and interest rate):')}{' '}
                    {unplanned.map((d) => d.name).join(', ')}
                  </p>
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardBody className="divide-y divide-[var(--color-line)] py-0">
              {ordered.map((debt, i) => (
                <DebtRow
                  key={debt.id}
                  debt={debt}
                  order={i + 1}
                  paidOffIn={plan.months === null ? undefined : plan.paidOffMonth[debt.id]}
                  onEdit={(a) => {
                    setEditing(a)
                    setFormOpen(true)
                  }}
                />
              ))}
            </CardBody>
          </Card>
        </>
      )}
    </div>
  )
}
