import { useState, type FormEvent } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { ApiError } from '@/lib/api'
import type { Account } from '@/lib/accounts'
import { t } from '@/lib/i18n'
import {
  createHoldingEvent,
  holdingQuantityText,
  canSplit,
  previewSplit,
  previewTrade,
  splitRatioText,
  splitScaledPrice,
  type HoldingDetail,
  type HoldingEventInput,
  type HoldingEventKind,
} from '@/lib/portfolio'
import type { Currency } from '@/types'
import { Message } from './shared'
import { accountLabel, labelClass, native, selectClass, signedNative, type FormError } from './format'

const KINDS: { value: HoldingEventKind; label: string }[] = [
  { value: 'buy', label: t('Buy') },
  { value: 'sell', label: t('Sell') },
  { value: 'adjust', label: t('Adjust') },
  { value: 'split', label: t('Split') },
]

/** Select value for "move no cash". */
const NO_CASH = 'none'

/** `amount` in `from` expressed in `to` at the THB-per-USD rate; null without one. */
function convert(amount: number, from: Currency, to: Currency, usdThb: number | null): number | null {
  if (from === to) return amount
  if (usdThb === null) return null
  return from === 'USD' ? amount * usdThb : amount / usdThb
}

/**
 * Buy more of a holding, sell some, correct its quantity, or record a split
 * (or reverse split) by its ratio. A buy or sale
 * moves cash in an account (the holding's own by default); the server keeps
 * the record and works out the new average cost and any gain.
 */
export function TradeForm({
  holding,
  accounts,
  initialKind,
  onDone,
  onClose,
}: {
  holding: HoldingDetail
  /** Every account of the user's; null while loading or after a failed load. */
  accounts: Account[] | null
  initialKind: HoldingEventKind
  onDone: () => void
  onClose: () => void
}) {
  const [kind, setKind] = useState<HoldingEventKind>(initialKind)
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [quantity, setQuantity] = useState(initialKind === 'adjust' ? String(holding.quantity) : '')
  const [price, setPrice] = useState(String(holding.price))
  const [fee, setFee] = useState('')
  const [avgCost, setAvgCost] = useState(String(holding.avgCost))
  const [splitFrom, setSplitFrom] = useState('1')
  const [splitTo, setSplitTo] = useState('2')
  // Cash goes in and out of accounts that hold money: not debts.
  const cashAccounts = (accounts ?? []).filter((a) => a.type !== 'debt')
  const ownAccount = cashAccounts.some((a) => a.id === holding.accountId) ? holding.accountId! : NO_CASH
  const [pickedCash, setPickedCash] = useState<string | null>(null)
  const cashAccountId = pickedCash ?? ownAccount
  const cashAccount = cashAccounts.find((a) => a.id === cashAccountId)
  const [cashAmount, setCashAmount] = useState('')
  const [error, setError] = useState<FormError>(null)
  const fieldError = (field: string) => (error?.field === field ? error.message : undefined)
  const fail = (field: string, message: string) => setError({ field, message })
  const [saving, setSaving] = useState(false)

  const trading = kind === 'buy' || kind === 'sell'
  const fromValue = Number(splitFrom)
  const toValue = Number(splitTo)
  const splitPreview =
    kind === 'split' && splitFrom.trim() !== '' && splitTo.trim() !== ''
      ? previewSplit(holding, fromValue, toValue)
      : null
  const reverse = splitPreview !== null && fromValue > toValue
  const priceAfterSplit = splitPreview && date ? splitScaledPrice(holding, date, fromValue, toValue) : null
  const qty = Number(quantity)
  const priceValue = Number(price)
  const feeValue = fee.trim() === '' ? 0 : Number(fee)
  const preview =
    trading && quantity.trim() !== '' && price.trim() !== ''
      ? previewTrade(holding, kind, qty, priceValue, feeValue)
      : null
  // A foreign cash account: the amount is converted at today's rate unless entered.
  const foreignCash = trading && cashAccount !== undefined && cashAccount.currency !== holding.currency
  const enteredCash = cashAmount.trim() === '' ? null : Number(cashAmount)
  const cashInAccount =
    preview && cashAccount
      ? enteredCash !== null && Number.isFinite(enteredCash)
        ? Math.sign(preview.cash) * enteredCash
        : convert(preview.cash, holding.currency, cashAccount.currency, holding.fx.usdThb)
      : null

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!date) return fail('date', t('Pick a date.'))
    if (kind === 'split') {
      if (!(holding.quantity > 0)) return fail('splitFrom', t('Nothing to split: you hold no units.'))
      const ratioOk = (v: number, raw: string) => raw.trim() !== '' && Number.isFinite(v) && v > 0
      if (!ratioOk(fromValue, splitFrom)) return fail('splitFrom', t('Enter a number greater than 0.'))
      if (!ratioOk(toValue, splitTo)) return fail('splitTo', t('Enter a number greater than 0.'))
      if (fromValue === toValue) {
        return fail('splitTo', t('A split changes the number of units: enter two different numbers.'))
      }
    } else if (kind === 'adjust') {
      const cost = Number(avgCost)
      if (quantity.trim() === '' || !Number.isFinite(qty) || qty < 0) {
        return fail('quantity', t('Enter the quantity you hold now (0 or more).'))
      }
      if (avgCost.trim() === '' || !Number.isFinite(cost) || cost < 0) {
        return fail('avgCost', t('Enter the average cost per unit.'))
      }
      if (qty === holding.quantity && cost === holding.avgCost) {
        return fail('quantity', t('Nothing to change: enter a different quantity or average cost.'))
      }
    } else {
      if (!Number.isFinite(qty) || qty <= 0) return fail('quantity', t('Enter a quantity greater than 0.'))
      if (kind === 'sell' && qty > holding.quantity) {
        return fail('quantity', t('You hold {n}: you can’t sell more than that.', { n: holdingQuantityText(holding) }))
      }
      if (price.trim() === '' || !Number.isFinite(priceValue) || priceValue < 0) {
        return fail('price', t('Enter the price per unit.'))
      }
      if (!Number.isFinite(feeValue) || feeValue < 0) return fail('fee', t('Enter a fee of 0 or more.'))
      if (enteredCash !== null && (!Number.isFinite(enteredCash) || enteredCash <= 0)) {
        return fail('cashAmount', t('Enter an amount greater than 0, or leave it blank.'))
      }
      if (foreignCash && enteredCash === null && holding.fx.usdThb === null) {
        return fail('cashAmount', t('No exchange rate right now: enter the amount in {currency}.', {
          currency: cashAccount!.currency,
        }))
      }
    }
    setError(null)
    setSaving(true)
    const input: HoldingEventInput =
      kind === 'split'
        ? { kind, date, splitFrom: fromValue, splitTo: toValue }
        : kind === 'adjust'
        ? { kind, date, quantity: qty, avgCost: Number(avgCost) }
        : {
            kind,
            date,
            quantity: qty,
            price: priceValue,
            ...(feeValue > 0 && { fee: feeValue }),
            // Accounts didn't load: leave it to the server (the holding's account).
            ...(accounts !== null && { cashAccountId: cashAccountId === NO_CASH ? null : cashAccountId }),
            ...(foreignCash && enteredCash !== null && { cashAmount: enteredCash }),
          }
    try {
      await createHoldingEvent(holding.id, input)
      onDone()
    } catch (err) {
      setError({ message: err instanceof ApiError ? err.message : t('Could not save. Try again.') })
      setSaving(false)
    }
  }

  const cashText =
    preview && cashInAccount !== null && cashAccount
      ? preview.cash < 0
        ? t('Pays {amount} from {account}', {
            amount: native(Math.abs(cashInAccount), cashAccount.currency),
            account: cashAccount.name,
          })
        : t('Puts {amount} into {account}', {
            amount: native(Math.abs(cashInAccount), cashAccount.currency),
            account: cashAccount.name,
          })
      : preview && cashAccountId === NO_CASH
        ? t('No cash is moved.')
        : null

  return (
    <Card>
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <p className="text-sm font-semibold text-[var(--color-ink)]">{holding.symbol}</p>
          <div className="flex gap-2" role="group" aria-label={t('Entry type')}>
            {KINDS.filter((k) => k.value !== 'split' || canSplit(holding) || kind === 'split').map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => {
                  if (kind === k.value) return
                  setKind(k.value)
                  setError(null)
                  setQuantity(k.value === 'adjust' ? String(holding.quantity) : '')
                }}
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
          {error && !error.field && <Message>{error.message}</Message>}

          <Input
            id="trade-date"
            label={t('Date')}
            type="date"
            error={fieldError('date')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />

          {trading ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Input
                    id="trade-quantity"
                    label={kind === 'buy' ? t('Units bought') : t('Units sold')}
                    inputMode="decimal"
                    placeholder="0"
                    error={fieldError('quantity')}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                  {kind === 'sell' && holding.quantity > 0 && (
                    <button
                      type="button"
                      onClick={() => setQuantity(String(holding.quantity))}
                      className="tnum self-start rounded-full bg-brand-600/10 px-2.5 py-1 text-xs font-semibold text-brand-600"
                    >
                      {t('Sell all ({n})', { n: holdingQuantityText(holding) })}
                    </button>
                  )}
                </div>
                <Input
                  id="trade-price"
                  label={t('Price / unit ({currency})', { currency: holding.currency })}
                  inputMode="decimal"
                  placeholder="0"
                  error={fieldError('price')}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
              <Input
                id="trade-fee"
                label={t('Fees ({currency}, optional)', { currency: holding.currency })}
                inputMode="decimal"
                placeholder="0"
                error={fieldError('fee')}
                value={fee}
                onChange={(e) => setFee(e.target.value)}
              />
              {accounts === null ? (
                <p className="text-xs text-[var(--color-muted)]">
                  {t("The cash moves in the holding's account.")}
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="trade-cash-account" className={labelClass}>
                    {kind === 'buy' ? t('Paid from') : t('Paid into')}
                  </label>
                  <select
                    id="trade-cash-account"
                    value={cashAccountId}
                    onChange={(e) => {
                      setPickedCash(e.target.value)
                      setCashAmount('')
                    }}
                    className={selectClass}
                  >
                    {cashAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {accountLabel(a)}
                        {a.currency !== holding.currency ? ` (${a.currency})` : ''}
                      </option>
                    ))}
                    <option value={NO_CASH}>{t("Don't move any cash")}</option>
                  </select>
                </div>
              )}
              {foreignCash && (
                <Input
                  id="trade-cash-amount"
                  label={t('Amount in {currency} (optional)', { currency: cashAccount!.currency })}
                  inputMode="decimal"
                  placeholder={
                    holding.fx.usdThb !== null ? t("Today's rate") : t('Required: no exchange rate')
                  }
                  error={fieldError('cashAmount')}
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                />
              )}
              {preview && (
                <div role="status" className="tnum space-y-1 rounded-xl bg-[var(--color-canvas)] px-3 py-2.5 text-sm">
                  {cashText && <p className="font-medium text-[var(--color-ink)]">{cashText}</p>}
                  {preview.realizedGain !== null ? (
                    <p className={preview.realizedGain >= 0 ? 'text-[var(--color-gain)]' : 'text-[var(--color-loss)]'}>
                      {t('Realised gain {amount}', {
                        amount: signedNative(preview.realizedGain, holding.currency),
                      })}
                    </p>
                  ) : (
                    <p className="text-[var(--color-muted)]">
                      {t('New average cost {cost}', { cost: native(preview.avgCostAfter, holding.currency) })}
                    </p>
                  )}
                  <p className="text-[var(--color-muted)]">
                    {t('You will hold {n}', {
                      n: holdingQuantityText({ ...holding, quantity: preview.quantityAfter }),
                    })}
                  </p>
                </div>
              )}
            </>
          ) : kind === 'split' ? (
            <>
              <div className="flex items-start gap-2">
                <div className="flex-1">
                  <Input
                    id="trade-split-from"
                    label={t('Units before')}
                    inputMode="decimal"
                    placeholder="1"
                    error={fieldError('splitFrom')}
                    value={splitFrom}
                    onChange={(e) => setSplitFrom(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSplitFrom(splitTo)
                    setSplitTo(splitFrom)
                    setError(null)
                  }}
                  aria-label={t('Swap: split or reverse split')}
                  title={t('Swap: split or reverse split')}
                  className="mt-7 grid size-10 shrink-0 place-items-center rounded-full border border-[var(--color-line)] text-[var(--color-muted)] transition-colors hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]"
                >
                  <ArrowLeftRight size={16} aria-hidden />
                </button>
                <div className="flex-1">
                  <Input
                    id="trade-split-to"
                    label={t('Units after')}
                    inputMode="decimal"
                    placeholder="2"
                    error={fieldError('splitTo')}
                    value={splitTo}
                    onChange={(e) => setSplitTo(e.target.value)}
                  />
                </div>
              </div>
              <p className="text-xs text-[var(--color-muted)]">
                {t('Every "before" units become "after" units: 1 → 2 for a 2-for-1 split, 10 → 1 for a 1-for-10 reverse split. No cash is moved and the cost stays the same.')}
              </p>
              {splitPreview && (
                <div role="status" className="tnum space-y-1 rounded-xl bg-[var(--color-canvas)] px-3 py-2.5 text-sm">
                  <p className="font-medium text-[var(--color-ink)]">
                    {reverse
                      ? t('Reverse split {ratio}', { ratio: splitRatioText(fromValue, toValue) })
                      : t('Split {ratio}', { ratio: splitRatioText(fromValue, toValue) })}
                  </p>
                  <p className="text-[var(--color-muted)]">
                    {t('New average cost {cost}', { cost: native(splitPreview.avgCostAfter, holding.currency) })}
                  </p>
                  <p className="text-[var(--color-muted)]">
                    {t('You will hold {n}', {
                      n: holdingQuantityText({ ...holding, quantity: splitPreview.quantityAfter }),
                    })}
                  </p>
                  {priceAfterSplit !== null && (
                    <p className="text-[var(--color-muted)]">
                      {t('Price {from} → {to}', {
                        from: native(holding.price, holding.currency),
                        to: native(priceAfterSplit, holding.currency),
                      })}
                    </p>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  id="trade-quantity"
                  label={t('Quantity held now')}
                  inputMode="decimal"
                  placeholder="0"
                  error={fieldError('quantity')}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
                <Input
                  id="trade-avg-cost"
                  label={t('Average cost / unit')}
                  inputMode="decimal"
                  placeholder="0"
                  error={fieldError('avgCost')}
                  value={avgCost}
                  onChange={(e) => setAvgCost(e.target.value)}
                />
              </div>
              <p className="text-xs text-[var(--color-muted)]">
                {t("Match your broker's numbers. No cash is moved, and it's kept in the history.")}
              </p>
            </>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving
                ? t('Saving…')
                : kind === 'buy'
                  ? t('Record buy')
                  : kind === 'sell'
                    ? t('Record sale')
                    : kind === 'split'
                      ? reverse
                        ? t('Save reverse split')
                        : t('Save split')
                      : t('Save adjustment')}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}
