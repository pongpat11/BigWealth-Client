// A row of colour swatches from CATEGORY_PALETTE, shared by the category and
// account forms.
import { CATEGORY_PALETTE } from '@/lib/categoryColor'
import { t } from '@/lib/i18n'

/** Spoken names for `CATEGORY_PALETTE`, in the same order. */
const SWATCH_NAMES = [
  t('Red'),
  t('Orange'),
  t('Amber'),
  t('Yellow'),
  t('Lime'),
  t('Emerald'),
  t('Teal'),
  t('Cyan'),
  t('Blue'),
  t('Indigo'),
  t('Violet'),
  t('Fuchsia'),
  t('Pink'),
  t('Rose'),
  t('Brown'),
  t('Slate'),
]

/** A row of colour swatches; the picked one gets a ring. */
export function ColorSwatches({
  value,
  onPick,
  disabled = false,
}: {
  value: string
  onPick: (color: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Colour')}>
      {CATEGORY_PALETTE.map((color, i) => {
        const active = value.toLowerCase() === color
        return (
          <button
            key={color}
            type="button"
            aria-pressed={active}
            aria-label={SWATCH_NAMES[i]}
            title={SWATCH_NAMES[i]}
            disabled={disabled}
            onClick={() => onPick(color)}
            className={
              'size-7 rounded-full transition-transform hover:scale-110 disabled:opacity-50 ' +
              (active
                ? 'ring-2 ring-[var(--color-ink)] ring-offset-2 ring-offset-[var(--color-surface)]'
                : '')
            }
            style={{ backgroundColor: color }}
          />
        )
      })}
    </div>
  )
}
