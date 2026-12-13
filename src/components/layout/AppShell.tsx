import { Suspense, useEffect, useRef, useState, type PointerEvent } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LogOut, MoreHorizontal, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { logout } from '@/lib/auth'
import { t } from '@/lib/i18n'
import { navItem, useNavLayout, type NavItem } from '@/lib/nav'
import { runRecurring } from '@/lib/recurring'
import { resyncPush } from '@/lib/push'
import { QuickAddProvider, useQuickAdd } from '@/components/QuickAdd'
import { ErrorBoundary } from './ErrorBoundary'
import { PageFallback } from './PageFallback'
import { prefetchPages } from '@/pages/lazy'
import { NavCustomizerProvider, useNavCustomizer } from './NavCustomizer'
import { OfflineBanner } from './OfflineBanner'

function SidebarLink({
  to,
  label,
  icon: IconCmp,
  end,
}: Pick<NavItem, 'to' | 'label' | 'icon' | 'end'>) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
          isActive
            ? 'bg-brand-500/10 text-brand-700'
            : 'text-[var(--color-muted)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]',
        )
      }
    >
      <IconCmp size={18} aria-hidden />
      {label}
    </NavLink>
  )
}

function TabLink({
  to,
  label,
  icon: IconCmp,
  end,
}: Pick<NavItem, 'to' | 'label' | 'icon' | 'end'>) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 text-[10px] font-medium',
          isActive ? 'text-brand-600' : 'text-[var(--color-muted)]',
        )
      }
    >
      <IconCmp size={20} aria-hidden />
      {label}
    </NavLink>
  )
}

/** The raised + in the middle of the tab bar: opens the quick-add sheet. */
function AddTab() {
  const quickAdd = useQuickAdd()
  return (
    <div className="flex min-w-0 flex-1 justify-center">
      <button
        type="button"
        data-add-tab
        aria-label={t('Quick add')}
        onClick={() => quickAdd?.()}
        className="-mt-5 flex size-14 items-center justify-center rounded-full border-4 border-[var(--color-canvas)] bg-brand-600 text-white shadow-lg transition-transform hover:bg-brand-700 active:scale-95"
      >
        <Plus size={24} strokeWidth={2.5} aria-hidden />
      </button>
    </div>
  )
}

const LONG_PRESS_MS = 500

/**
 * Mobile bottom tab bar: the user's tabs with the quick-add + in the middle,
 * then More. A long press anywhere else on it opens the "Customize tab bar"
 * sheet (and swallows the tap that follows).
 */
function TabBar() {
  const { tabs } = useNavLayout()
  const customize = useNavCustomizer()
  // The + sits in the middle of the tabs plus More.
  const addAt = Math.ceil((tabs.length + 1) / 2)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const pressed = useRef(false)

  function cancel() {
    clearTimeout(timer.current)
    start.current = null
  }

  function onPointerDown(e: PointerEvent) {
    if (!customize || e.button !== 0) return
    if ((e.target as Element).closest('[data-add-tab]')) return
    pressed.current = false
    start.current = { x: e.clientX, y: e.clientY }
    timer.current = setTimeout(() => {
      pressed.current = true
      navigator.vibrate?.(10)
      customize()
    }, LONG_PRESS_MS)
  }

  function onPointerMove(e: PointerEvent) {
    const s = start.current
    if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel()
  }

  useEffect(() => cancel, [])

  return (
    <nav
      aria-label={t('Primary')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        if (pressed.current) {
          pressed.current = false
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      className="fixed inset-x-0 bottom-0 z-20 flex items-start select-none [-webkit-touch-callout:none] print:hidden border-t border-[var(--color-line)] bg-[var(--color-surface)] px-1 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-1 lg:hidden"
    >
      {tabs.slice(0, addAt).map((path) => (
        <TabLink key={path} {...navItem(path)} />
      ))}
      <AddTab />
      {tabs.slice(addAt).map((path) => (
        <TabLink key={path} {...navItem(path)} />
      ))}
      <TabLink to="/more" label={t('More')} icon={MoreHorizontal} />
    </nav>
  )
}

// Screens that show no transaction data: a quick add there needs no reload
// (which would also drop anything typed into their inline forms).
const NO_TRANSACTION_DATA = new Set(['/categories', '/labels', '/settings', '/more'])

/**
 * Authenticated app layout: desktop sidebar (lg+) and mobile bottom tab bar,
 * per docs/DESIGN_SPEC.md §6 "Navigation". Content renders via <Outlet/>.
 */
export function AppShell() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { tabs, more } = useNavLayout()
  // Bumped when opening the app created recurring entries, so the screen on
  // show reloads and includes them.
  const [dataVersion, setDataVersion] = useState(0)

  // Once signed in and on screen, fetch the other screens in the background
  // (production only: offline use needs them in the service worker's cache).
  useEffect(() => {
    if (import.meta.env.PROD) prefetchPages()
  }, [])

  useEffect(() => {
    let live = true
    runRecurring()
      .then((created) => {
        if (live && created > 0) setDataVersion((v) => v + 1)
      })
      .catch(() => undefined) // offline or older server: nothing to add
    // Keep the server's copy of this device's push subscription current
    // (language, timezone, still registered).
    void resyncPush()
    return () => {
      live = false
    }
  }, [])

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <NavCustomizerProvider>
      <div className="min-h-full lg:flex">
        {/* Desktop sidebar */}
        <aside className="hidden print:!hidden w-60 shrink-0 flex-col gap-6 border-r border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-5 lg:flex">
          <div className="flex items-center gap-2.5 px-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">
              ฿
            </div>
            <span className="text-lg font-bold tracking-tight text-[var(--color-ink)]">
              BigWealth
            </span>
          </div>
          <nav className="flex flex-col gap-1" aria-label={t('Primary')}>
            {tabs.map((path) => (
              <SidebarLink key={path} {...navItem(path)} />
            ))}
            <div className="mx-3 my-2 h-px bg-[var(--color-line)]" />
            {more.map((path) => (
              <SidebarLink key={path} {...navItem(path)} />
            ))}
          </nav>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-auto flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[var(--color-muted)] transition-colors hover:bg-[var(--color-canvas)] hover:text-[var(--color-loss)]"
          >
            <LogOut size={18} aria-hidden />
            {t('Log out')}
          </button>
        </aside>

        {/* Content. After a quick add, a screen showing transaction data
            reloads unless it updated itself in place. */}
        <QuickAddProvider
          onChange={() => {
            if (!NO_TRANSACTION_DATA.has(pathname)) setDataVersion((v) => v + 1)
          }}
        >
          <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-40 pt-4 lg:px-8 lg:pb-28 lg:pt-6 print:max-w-none print:p-0">
            <OfflineBanner />
            {/* Keyed by path so a crashed screen clears when you navigate away. */}
            <ErrorBoundary key={`${pathname}#${dataVersion}`}>
              <Suspense fallback={<PageFallback />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </main>

          {/* Mobile bottom tab bar (inside the provider for its + button) */}
          <TabBar />
        </QuickAddProvider>
      </div>
    </NavCustomizerProvider>
  )
}
