import { t } from '@/lib/i18n'

/** Percent changes above this are shown as ">+999%". */
const MAX_CHANGE = 999

/**
 * "+12%" against an earlier period, green when the move is good (income up,
 * spending down) and red when it is not.
 */
export function Change({
  pct,
  upIsGood,
  against = t('vs previous period'),
}: {
  pct: number
  upIsGood: boolean
  /** What the change is measured against, for the tooltip and screen readers. */
  against?: string
}) {
  const rounded = Math.round(pct)
  const color =
    rounded === 0
      ? 'text-[var(--color-muted)]'
      : rounded > 0 === upIsGood
        ? 'text-[var(--color-gain)]'
        : 'text-[var(--color-loss)]'
  // Against a tiny earlier amount the figure means little; cap the text.
  const text = rounded > MAX_CHANGE ? `>+${MAX_CHANGE}%` : `${rounded > 0 ? '+' : ''}${rounded}%`
  return (
    <span className={`tnum text-xs font-semibold ${color}`} title={against}>
      {text}
      <span className="sr-only"> {against}</span>
    </span>
  )
}
