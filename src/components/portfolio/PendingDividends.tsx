import { useState, type FormEvent } from 'react'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { ApiError } from '@/lib/api'
import type { Account } from '@/lib/accounts'
import { formatDate } from '@/lib/format'
import { t } from '@/lib/i18n'
import { confirmDividend, type Dividend } from '@/lib/portfolio'
import { Message } from './shared'
import { native, type FormError } from './format'

/**
 * Dividends the server detected on SET and US holdings, waiting for the user:
 * confirm (with the figures as paid) or skip each one.
 */
export function PendingDividends({
  items,
  onConfirm,
  onDismiss,
}: {
  items: Dividend[]
  onConfirm: (d: Dividend) => void
  onDismiss: (d: Dividend) => void
}) {
  if (items.length === 0) return null
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-center gap-2">
          <BellRing size={16} aria-hidden className="text-brand-600" />
          <h2 className="text-sm font-semibold text-[var(--color-ink)]">
            {t('Dividends to confirm')}
          </h2>
          <span className="tnum rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">
            {items.length}
          </span>
        </div>
        <p className="text-xs text-[var(--color-muted)]">
          {t('Found from your holdings. Check the amount against your broker, then confirm to add it to the account.')}
        </p>
        <ul className="divide-y divide-[var(--color-line)]">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--color-ink)]">
                  {d.symbol}
                  <span className="tnum ml-2 text-sm font-semibold text-[var(--color-gain)]">
                    {native(d.net, d.currency)}
                  </span>
                </p>
                <p className="tnum text-xs text-[var(--color-muted)]">
                  {d.exDate && t('XD {date}', { date: formatDate(d.exDate) })}
                  {d.perShare != null && d.quantity != null && (
                    <>
                      {' · '}
                      {native(d.perShare, d.currency, 4)} × {d.quantity.toLocaleString('en-US')}
                    </>
                  )}
                  {d.withholdingTax > 0 &&
                    ` · ${t('tax {amount}', { amount: native(d.withholdingTax, d.currency) })}`}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => onDismiss(d)}
                  aria-label={t('Skip {name} dividend', { name: d.symbol })}
                >
                  {t('Skip')}
                </Button>
                <Button
                  type="button"
                  onClick={() => onConfirm(d)}
                  aria-label={t('Confirm {name} dividend', { name: d.symbol })}
                >
                  {t('Confirm')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

/** Confirm a detected dividend: the figures as paid, and whether to credit the account. */
export function ConfirmDividendForm({
  dividend,
  accounts,
  onDone,
  onClose,
}: {
  dividend: Dividend
  /** To name the account and see its currency; null while loading. */
  accounts: Account[] | null
  onDone: () => void
  onClose: () => void
}) {
  const account = accounts?.find((a) => a.id === dividend.accountId) ?? null
  const foreign = account !== null && account.currency !== dividend.currency
  const [payDate, setPayDate] = useState(dividend.payDate)
  const [gross, setGross] = useState(String(dividend.gross))
  const [tax, setTax] = useState(String(dividend.withholdingTax))
  const [amount, setAmount] = useState('')
  const [credit, setCredit] = useState(true)
  const [error, setError] = useState<FormError>(null)
  const [saving, setSaving] = useState(false)
  const fieldError = (field: string) => (error?.field === field ? error.message : undefined)
  const net = Math.round((Number(gross) - Number(tax || 0)) * 100) / 100

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const grossValue = Number(gross)
    const taxValue = tax.trim() === '' ? 0 : Number(tax)
    const amountValue = amount.trim() === '' ? undefined : Number(amount)
    if (!payDate) return setError({ field: 'payDate', message: t('Pick the pay date.') })
    if (!Number.isFinite(grossValue) || grossValue <= 0) {
      return setError({ field: 'gross', message: t('Enter a gross amount greater than 0.') })
    }
    if (!Number.isFinite(taxValue) || taxValue < 0 || taxValue > grossValue) {
      return setError({ field: 'tax', message: t('Withholding tax must be between 0 and the gross amount.') })
    }
    if (amountValue !== undefined && !(Number.isFinite(amountValue) && amountValue > 0)) {
      return setError({ field: 'amount', message: t('Enter an amount greater than 0.') })
    }
    setError(null)
    setSaving(true)
    try {
      await confirmDividend(dividend.id, {
        payDate,
        gross: grossValue,
        withholdingTax: taxValue,
        createTransaction: credit,
        ...(credit && foreign && amountValue !== undefined && { amount: amountValue }),
      })
      onDone()
    } catch (err) {
      setError({ message: err instanceof ApiError ? err.message : t('Could not save. Try again.') })
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardBody>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <p className="text-sm font-semibold text-[var(--color-ink)]">
            {t('Confirm {name} dividend', { name: dividend.symbol })}
          </p>
          {dividend.exDate && dividend.perShare != null && dividend.quantity != null && (
            <p className="tnum text-xs text-[var(--color-muted)]">
              {t('XD {date}: {perShare} × {units} units held', {
                date: formatDate(dividend.exDate),
                perShare: native(dividend.perShare, dividend.currency, 4),
                units: dividend.quantity.toLocaleString('en-US'),
              })}
            </p>
          )}
          {error && !error.field && <Message>{error.message}</Message>}
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="confirm-dividend-date"
              label={t('Pay date')}
              type="date"
              error={fieldError('payDate')}
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
            />
            <Input
              id="confirm-dividend-gross"
              label={t('Gross ({currency})', { currency: dividend.currency })}
              inputMode="decimal"
              error={fieldError('gross')}
              value={gross}
              onChange={(e) => setGross(e.target.value)}
            />
            <Input
              id="confirm-dividend-tax"
              label={t('Withholding tax')}
              inputMode="decimal"
              error={fieldError('tax')}
              value={tax}
              onChange={(e) => setTax(e.target.value)}
            />
            <div className="flex flex-col justify-end pb-2">
              <p className="text-xs text-[var(--color-muted)]">{t('Net')}</p>
              <p className="tnum text-base font-bold text-[var(--color-gain)]">
                {Number.isFinite(net) ? native(net, dividend.currency) : '—'}
              </p>
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm text-[var(--color-ink)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={credit}
              onChange={(e) => setCredit(e.target.checked)}
            />
            <span>
              {account
                ? t('Add the net amount to {account} as income', { account: account.name })
                : t('Record the net amount as income')}
            </span>
          </label>
          {credit && foreign && (
            <Input
              id="confirm-dividend-amount"
              label={t('Amount received ({currency})', { currency: account!.currency })}
              inputMode="decimal"
              placeholder={t("Today's rate")}
              error={fieldError('amount')}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? t('Saving…') : t('Confirm')}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}
