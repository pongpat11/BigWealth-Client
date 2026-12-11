import { Undo2 } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/Card'
import type { Account } from '@/lib/accounts'
import { formatDate } from '@/lib/format'
import { t } from '@/lib/i18n'
import {
  holdingQuantityText,
  latestEvent,
  splitRatioText,
  type HoldingDetail,
  type HoldingEvent,
} from '@/lib/portfolio'
import { gainTone, native, signedNative } from './format'

const KIND_LABEL: Record<HoldingEvent['kind'], string> = {
  buy: t('Buy'),
  sell: t('Sell'),
  adjust: t('Adjust'),
  split: t('Split'),
}

/** A reverse split: fewer units after than before. */
function isReverseSplit(e: Pick<HoldingEvent, 'kind' | 'quantity'>): boolean {
  return e.kind === 'split' && e.quantity < 0
}

/** The label an entry shows: a split that cut the units reads as a reverse split. */
function eventKindLabel(e: Pick<HoldingEvent, 'kind' | 'quantity'>): string {
  return isReverseSplit(e) ? t('Reverse split') : KIND_LABEL[e.kind]
}

const KIND_TONE: Record<HoldingEvent['kind'], string> = {
  buy: 'bg-brand-600/10 text-brand-600',
  sell: 'bg-amber-500/15 text-amber-600',
  adjust: 'bg-[var(--color-canvas)] text-[var(--color-muted)]',
  split: 'bg-sky-500/15 text-sky-600',
}

/**
 * A holding's buys, sales, adjustments and splits, newest first, with the cash each
 * moved and the gain a sale realised. The latest one can be undone.
 */
export function TradeHistory({
  holding,
  events,
  accounts,
  onUndo,
}: {
  holding: HoldingDetail
  events: HoldingEvent[]
  accounts: Account[] | null
  onUndo: (e: HoldingEvent) => void
}) {
  const latest = latestEvent(events)
  const qty = (quantity: number) => holdingQuantityText({ ...holding, quantity })
  return (
    <Card>
      <CardBody className="divide-y divide-[var(--color-line)] px-4 py-1">
        {events.map((e) => {
          const account = accounts?.find((a) => a.id === e.cashAccountId)
          const ratio =
            e.kind === 'split' && e.splitFrom && e.splitTo ? splitRatioText(e.splitFrom, e.splitTo) : null
          const what =
            e.kind === 'adjust' || e.kind === 'split'
              ? t('{from} → {to}', { from: qty(e.quantityBefore), to: qty(e.quantityAfter) })
              : t('{n} at {price}', { n: qty(e.quantity), price: native(e.price, e.currency) })
          return (
            <div key={e.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${KIND_TONE[e.kind]}`}>
                    {eventKindLabel(e)}
                  </span>
                  <span className="tnum truncate font-medium text-[var(--color-ink)]">{what}</span>
                </p>
                <p className="mt-0.5 truncate text-xs text-[var(--color-muted)]">
                  {[
                    formatDate(e.date),
                    ratio,
                    e.fee > 0 ? t('fee {amount}', { amount: native(e.fee, e.currency) }) : null,
                    account?.name,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="tnum shrink-0 text-right">
                {e.cashAmount !== 0 && (
                  <p className="text-sm font-semibold text-[var(--color-ink)]">
                    {signedNative(e.cashAmount, e.cashCurrency)}
                  </p>
                )}
                {e.realizedGain !== null && (
                  <p className={`text-xs ${gainTone(e.realizedGain)}`}>
                    {t('gain {amount}', { amount: signedNative(e.realizedGain, e.currency) })}
                  </p>
                )}
              </div>
              {e.id === latest?.id && (
                <button
                  type="button"
                  onClick={() => onUndo(e)}
                  aria-label={t('Undo this {kind}', { kind: eventKindLabel(e).toLowerCase() })}
                  title={t('Undo')}
                  className="grid size-9 shrink-0 place-items-center rounded-full text-[var(--color-muted)] transition-colors hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]"
                >
                  <Undo2 size={16} aria-hidden />
                </button>
              )}
            </div>
          )
        })}
      </CardBody>
    </Card>
  )
}
