import { cn } from '@/lib/utils'
import type { InputHTMLAttributes } from 'react'

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  /** Message shown under the field; marks it invalid. Validation is the caller's. */
  error?: string | null
}

const inputClass =
  'h-11 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-muted)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-500'

/**
 * Presentational labeled text input. Validation is handled by callers.
 * `type="date"` with a `placeholder` renders a DateInput (see below).
 */
export function Input({ label, id, className, error, ...props }: Props) {
  const errorId = error && id ? `${id}-error` : undefined
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={id}
          className="text-[13px] font-medium text-[var(--color-muted)]"
        >
          {label}
        </label>
      )}
      {props.type === 'date' && props.placeholder !== undefined ? (
        // A date with a placeholder: the shrinkable, iOS-safe date field.
        <DateInput
          {...props}
          id={id}
          value={String(props.value ?? '')}
          placeholder={props.placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          className={cn(inputClass, error && 'border-[var(--color-loss)]', className)}
        />
      ) : (
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          className={cn(inputClass, error && 'border-[var(--color-loss)]', className)}
          {...props}
        />
      )}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  )
}

interface DateInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'placeholder'> {
  value: string
  /** Shown while the field is empty and not being edited. */
  placeholder: string
}

/**
 * Bare date input that fits a half-width grid column. iOS Safari gives native
 * date inputs a minimum width that ignores w-full (two side by side overflowed
 * the Transactions filter card), and shows nothing at all when the value is
 * empty, so this resets the native look (`.date-field` in index.css) and draws
 * its own placeholder. Use it, or `Input type="date"` with a `placeholder`,
 * for date inputs that sit side by side.
 */
export function DateInput({ value, placeholder, className, ...props }: DateInputProps) {
  return (
    <div className="relative min-w-0">
      <input
        type="date"
        value={value}
        data-empty={value ? undefined : ''}
        className={cn('date-field peer', className)}
        {...props}
      />
      {!value && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[15px] text-[var(--color-muted)] peer-focus:hidden"
        >
          {placeholder}
        </span>
      )}
    </div>
  )
}

/** Error line under a form field. */
export function FieldError({ id, children }: { id?: string; children: string }) {
  return (
    <p id={id} role="alert" className="text-xs font-medium text-[var(--color-loss)]">
      {children}
    </p>
  )
}
