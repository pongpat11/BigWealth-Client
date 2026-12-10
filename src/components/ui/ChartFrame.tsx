// A chart box whose tooltip reads out in a strip above the plot instead of
// floating over it. On a phone a floating tooltip covers most of a narrow
// chart and stays put after the finger lifts; here the numbers sit in their
// own line, and they clear when the page scrolls or the user taps elsewhere.
//
// The chart is visual only: the frame is aria-hidden and the chart is kept
// out of the tab order, so every chart needs a text alternative next to it
// (an sr-only table, say).

import {
  cloneElement,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react'
import { ResponsiveContainer, Tooltip } from 'recharts'
import { formatTHB } from '@/lib/format'
import { t } from '@/lib/i18n'

interface FrameState {
  /** Where the tooltip renders: the readout strip. */
  portal: HTMLElement | null
  /** True until the user taps or hovers the chart, and again after a scroll or a tap elsewhere. */
  dismissed: boolean
}

const FrameContext = createContext<FrameState>({ portal: null, dismissed: true })

/**
 * The readout strip, then the chart at the height `className` gives it
 * (h-40 and so on). Pass the chart (BarChart, AreaChart…) as the only child.
 */
export function ChartFrame({
  className,
  children,
}: {
  className: string
  children: ReactElement<{ accessibilityLayer?: boolean }>
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [portal, setPortal] = useState<HTMLDivElement | null>(null)
  const [dismissed, setDismissed] = useState(true)

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setDismissed(true)
    }
    const onScroll = (e: Event) => {
      // The readout strip scrolls sideways when it's long; that's not leaving the chart.
      if (!boxRef.current?.contains(e.target as Node)) setDismissed(true)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [])

  // Show the readout only for a real tap (a click, which a scroll swipe never
  // makes) or a mouse hover, so a finger resting on the chart to scroll doesn't
  // bring back the last month tapped.
  const onMouseHover = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') setDismissed(false)
  }
  // A mouse leaving clears the readout. A finger "leaves" right after every
  // tap, so touch keeps it until a scroll or a tap elsewhere.
  const onMouseLeave = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') setDismissed(true)
  }

  return (
    <FrameContext.Provider value={{ portal, dismissed }}>
      <div ref={boxRef} aria-hidden>
        <div className="relative mb-1 h-5">
          <p className="absolute inset-0 truncate text-[11px] leading-5 text-[var(--color-muted)]">
            {t('Tap or hover over the chart to see the numbers.')}
          </p>
          <div ref={setPortal} className="relative h-5 overflow-x-auto overflow-y-hidden" />
        </div>
        {/* recharts' layers are tabindex=-1: a tap focuses them, Tab never does, so no ring. */}
        <div className={`${className} [&_[tabindex='-1']:focus]:outline-none`} onClick={() => setDismissed(false)} onPointerMove={onMouseHover}
          onPointerLeave={onMouseLeave}
        >
          <ResponsiveContainer width="100%" height="100%">
            {cloneElement(children, { accessibilityLayer: false })}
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
    <div className="tnum flex h-5 min-w-full w-max items-center gap-x-3 whitespace-nowrap bg-[var(--color-surface)] text-[11px] leading-5">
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
  barCursor = true,
}: {
  format?: (value: number) => string
  /** Leave the series names out when a legend already names the colours. */
  showNames?: boolean
  /** Shade the hovered bar. False keeps recharts' vertical line, for line and area charts. */
  barCursor?: boolean
}) {
  const { portal, dismissed } = useContext(FrameContext)
  return (
    <Tooltip
      portal={portal}
      active={dismissed ? false : undefined}
      isAnimationActive={false}
      cursor={barCursor ? { fill: 'rgba(15,23,42,0.04)' } : true}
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
