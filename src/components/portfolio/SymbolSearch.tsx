import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { Search } from 'lucide-react'
import { FieldError } from '@/components/ui/Input'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { ASSET_CLASS_META, searchSymbols, type SymbolMatch } from '@/lib/portfolio'
import { AssetLogo } from './AssetLogo'

const DEBOUNCE_MS = 300

type Status = 'idle' | 'loading' | 'done' | 'failed'

/**
 * The symbol field of the add-holding form: type a ticker or a company name
 * and pick from what the market knows. Typing a symbol by hand still works.
 */
export function SymbolSearch({
  id,
  label,
  placeholder,
  value,
  error,
  enabled,
  onChange,
  onPick,
}: {
  id: string
  label: string
  placeholder: string
  value: string
  error?: string
  /** Off: a plain text field (editing, or a class the lookup doesn't cover). */
  enabled: boolean
  onChange: (text: string) => void
  onPick: (match: SymbolMatch) => void
}) {
  const listId = useId()
  // The last answer and highlighted row, each for the query they belong to, so
  // a newer query never shows (or lets Enter pick) an older one's results.
  const [answer, setAnswer] = useState<{ query: string; items: SymbolMatch[]; failed: boolean } | null>(null)
  const [highlight, setHighlight] = useState<{ query: string; index: number } | null>(null)
  const [open, setOpen] = useState(false)
  // The text a pick put in the field: no need to search it again.
  const [picked, setPicked] = useState<string | null>(null)

  const query = value.trim()
  const searching = enabled && query !== '' && picked !== value
  const current = searching && answer?.query === query ? answer : null
  const status: Status = !searching ? 'idle' : !current ? 'loading' : current.failed ? 'failed' : 'done'
  const results = current?.items ?? []
  const active = highlight?.query === query ? highlight.index : -1

  useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchSymbols(query, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) setAnswer({ query, items, failed: false })
        })
        .catch(() => {
          if (!controller.signal.aborted) setAnswer({ query, items: [], failed: true })
        })
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [searching, query])

  const showList = open && status !== 'idle'

  function pick(match: SymbolMatch) {
    setPicked(match.symbol)
    setOpen(false)
    onPick(match)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (showList && e.key === 'Escape') {
      // Close the list only: the sheet around the form closes on Escape too.
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      return
    }
    if (!showList || status !== 'done' || results.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      const n = results.length
      const next = active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n
      setHighlight({ query, index: next })
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      pick(results[active])
    }
  }

  const errorId = error ? `${id}-error` : undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-[var(--color-muted)]">
        {label}
      </label>
      <div className="relative">
        {enabled && (
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-muted)]"
          />
        )}
        <input
          id={id}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          {...(enabled && {
            role: 'combobox',
            'aria-autocomplete': 'list' as const,
            'aria-expanded': showList,
            'aria-controls': listId,
            'aria-activedescendant': showList && active >= 0 ? `${listId}-${active}` : undefined,
          })}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => {
            setPicked(null)
            setOpen(true)
            onChange(e.target.value)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={cn(
            'h-11 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-muted)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-500',
            enabled && 'pl-10',
            error && 'border-[var(--color-loss)]',
          )}
        />
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
      {showList && (
        <div className="overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)]">
          {results.length > 0 ? (
            <ul id={listId} role="listbox" aria-label={t('Matching symbols')} className="max-h-64 overflow-y-auto py-1">
              {results.map((m, i) => (
                <li
                  key={`${m.assetClass}:${m.symbol}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // Keep focus in the field so the list doesn't close before the click lands.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m)}
                  onMouseEnter={() => setHighlight({ query, index: i })}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 px-3 py-2',
                    i === active && 'bg-[var(--color-canvas)]',
                  )}
                >
                  <AssetLogo assetClass={m.assetClass} symbol={m.symbol} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--color-ink)]">{m.symbol}</span>
                    {m.name && (
                      <span className="block truncate text-xs text-[var(--color-muted)]">{m.name}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-right text-[11px] text-[var(--color-muted)]">
                    {ASSET_CLASS_META[m.assetClass].label}
                    {m.exchange && m.assetClass === 'us' && <span className="block">{m.exchange}</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p id={listId} role="status" className="px-3 py-2.5 text-xs text-[var(--color-muted)]">
              {status === 'loading'
                ? t('Searching…')
                : status === 'failed'
                  ? t("Search isn't available right now. You can still type the symbol.")
                  : t('No matches. You can still type the symbol.')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
