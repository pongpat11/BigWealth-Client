// A chart box whose tooltip reads out in a strip above the plot instead of
// floating over it. On a phone a floating tooltip covers most of a narrow
// chart and stays put after the finger lifts; here the numbers sit in their
// own line, and they clear when the page scrolls or the user taps elsewhere.

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ResponsiveContainer, Tooltip } from 'recharts'
import { formatTHB } from '@/lib/format'
import { t } from '@/lib/i18n'

interface FrameState {
  /** Where the tooltip renders: the readout strip. */
  portal: HTMLElement | null
  /** True once the page scrolled or the user tapped outside the chart. */
  dismissed: boolean
}

const FrameContext = createContext<FrameState>({ portal: null, dismissed: false })

/**
 * The readout strip, then the chart at the height `className` gives it
 * (h-40 and so on). Pass the chart (BarChart, AreaChart…) as the child.
 */
export function ChartFrame({ className, children }: { className: string; children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [portal, setPortal] = useState<HTMLDivElement | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setDismissed(true)
    }
    const onScroll = () => setDismissed(true)
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [])

  const wake = () => setDismissed(false)

  return (
    <FrameContext.Provider value={{ portal, dismissed }}>
      <div ref={boxRef} aria-hidden onPointerDown={wake} onPointerMove={wake}>
        <div className="relative min-h-8">
          <p className="absolute inset-0 text-[11px] leading-4 text-[var(--color-muted)]">
            {t('Tap the chart to see the numbers.')}
          </p>
          <div ref={setPortal} className="relative" />
        </div>
        {/* The chart is hidden from screen readers, so drop the focus ring a tap leaves. */}
        <div className={`${className} [&_*:focus]:outline-none`}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      </div>
    </FrameContext.Provider>
  )
}

interface ReadoutEntry {
  name?: string | number
  value?: unknown
  color?: string
  dataKey?: unknown
}

function Readout({
  active,
  payload,
  label,
  format,
  showNames,
}: {
  active?: boolean
  payload?: ReadonlyArray<ReadoutEntry>
  label?: string | number
  format: (value: number) => string
  showNames: boolean
}) {
  if (!active || !payload?.length) return null
  // Skip empty series when there are several, so the line stays short.
  const rows = payload.length > 1 ? payload.filter((p) => Number(p.value) !== 0) : payload
  return (
    <div className="tnum flex flex-wrap items-center gap-x-3 bg-[var(--color-surface)] text-[11px] leading-4">
      <span className="font-semibold text-[var(--color-ink)]">{label}</span>
      {rows.map((p, i) => (
        <span key={String(p.dataKey ?? i)} className="flex items-center gap-1 text-[var(--color-ink)]">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: p.color }} />
          {showNames && <span className="text-[var(--color-muted)]">{p.name}</span>}
          <span className="font-semibold">{format(Number(p.value))}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * The chart's tooltip, read out in the ChartFrame strip. Put it inside the
 * chart in place of recharts' Tooltip.
 */
export function ChartTooltip({
  format = formatTHB,
  showNames = true,
  cursor = true,
}: {
  format?: (value: number) => string
  /** Leave the series names out when a legend already names the colours. */
  showNames?: boolean
  /** Shade the hovered bar; false for line and area charts. */
  cursor?: boolean
}) {
  const { portal, dismissed } = useContext(FrameContext)
  return (
    <Tooltip
      portal={portal}
      active={dismissed ? false : undefined}
      isAnimationActive={false}
      cursor={cursor ? { fill: 'rgba(15,23,42,0.04)' } : undefined}
      content={(props) => (
        <Readout
          active={props.active}
          payload={props.payload as ReadonlyArray<ReadoutEntry> | undefined}
          label={props.label as string | number | undefined}
          format={format}
          showNames={showNames}
        />
      )}
    />
  )
}
