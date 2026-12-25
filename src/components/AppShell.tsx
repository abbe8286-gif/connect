import {
  Activity as ActivityIcon,
  BarChart3,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  Columns3,
  Home,
  LineChart,
  ListPlus,
  LogOut,
  Menu,
  MessageSquarePlus,
  Plus,
  Receipt,
  Settings,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router'
import { useData } from '../data/DataProvider'
import { taskBucket } from '../lib/analytics'
import { cn } from '../lib/cn'
import { ErrorBoundary } from './ErrorBoundary'
import { QuickAddProvider, useQuickAdd, useQuickAddIsOpen, type QuickAddRequest } from './QuickAdd'
import { UpdateBanner } from './UpdateBanner'
import { Button, ListRow, Modal } from './ui'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  subtitle?: string
}

const NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/connections', label: 'Connections', icon: Users },
  { to: '/pipeline', label: 'Pipeline', icon: Columns3, subtitle: 'Stages and moves' },
  { to: '/dates', label: 'Dates & calendar', icon: CalendarDays },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare, subtitle: 'Follow-ups and reminders' },
  { to: '/activities', label: 'Activities', icon: ActivityIcon, subtitle: 'Interaction timeline' },
  { to: '/budget', label: 'Budget', icon: Wallet },
  { to: '/analytics', label: 'Analytics', icon: LineChart, subtitle: 'Trends and insights' },
  { to: '/reports', label: 'Reports', icon: BarChart3, subtitle: 'Predefined and saved reports' },
  { to: '/settings', label: 'Settings', icon: Settings, subtitle: 'Preferences, security and backup' },
]

/** Five fixed phone destinations; each owns the routes listed so nested screens keep their tab active. */
const MOBILE_NAV: (NavItem & { owns: string[] })[] = [
  { to: '/', label: 'Home', icon: Home, owns: [] },
  { to: '/connections', label: 'Connections', icon: Users, owns: ['/connections', '/pipeline'] },
  { to: '/dates', label: 'Dates', icon: CalendarDays, owns: ['/dates'] },
  { to: '/budget', label: 'Budget', icon: Wallet, owns: ['/budget'] },
  { to: '/more', label: 'More', icon: Menu, owns: ['/more', '/analytics', '/reports', '/tasks', '/activities', '/settings'] },
]

const MORE_ORDER = ['/analytics', '/reports', '/pipeline', '/activities', '/tasks', '/settings']

const QUICK_ADD: { kind: Extract<QuickAddRequest['kind'], 'connection' | 'date' | 'expense' | 'activity' | 'task'>; label: string; subtitle: string; icon: LucideIcon }[] = [
  { kind: 'connection', label: 'New connection', subtitle: 'Add someone you met', icon: UserPlus },
  { kind: 'date', label: 'Plan a date', subtitle: 'Schedule a meeting', icon: CalendarPlus },
  { kind: 'expense', label: 'Log expense', subtitle: 'Record actual spending', icon: Receipt },
  { kind: 'activity', label: 'Log activity', subtitle: 'Record an interaction', icon: MessageSquarePlus },
  { kind: 'task', label: 'Create task', subtitle: 'Set a follow-up', icon: ListPlus },
]

/** Open tasks that are overdue or due today: the in-app reminder count. */
function useDueTaskCount(): number {
  const { data } = useData()
  if (!data) return 0
  const now = new Date().toISOString()
  return data.tasks.filter((t) => {
    const bucket = taskBucket(t, now, data.profile.timezone)
    return bucket === 'overdue' || bucket === 'today'
  }).length
}

function dueLabel(count: number) {
  return `${count} ${count === 1 ? 'task' : 'tasks'} due or overdue`
}

function CountBadge({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <span aria-label={dueLabel(count)} className="ml-auto rounded-full bg-warning px-1.5 text-[11px] font-semibold leading-5 text-white">
      {count}
    </span>
  )
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

/** True while the page is being scrolled down, so the floating button stops covering content. */
function useScrollingDown(): boolean {
  const [down, setDown] = useState(false)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (Math.abs(y - last) > 8) {
        setDown(y > last && y > 80)
        last = y
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return down
}

/** True while a text field has focus, i.e. the on-screen keyboard is likely showing. */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    const isField = (el: EventTarget | null) => el instanceof HTMLElement && el.matches('input, textarea, select, [contenteditable="true"]')
    const onIn = (event: FocusEvent) => isField(event.target) && setTyping(true)
    const onOut = () => setTyping(false)
    document.addEventListener('focusin', onIn)
    document.addEventListener('focusout', onOut)
    return () => {
      document.removeEventListener('focusin', onIn)
      document.removeEventListener('focusout', onOut)
    }
  }, [])
  return typing
}

/** New screens start at the top; going back returns to where you were. Filter changes (replace) keep position. */
function ScrollManager() {
  const location = useLocation()
  const type = useNavigationType()
  const positions = useRef(new Map<string, number>())

  useEffect(() => {
    const key = location.key
    const save = () => positions.current.set(key, window.scrollY)
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [location.key])

  useLayoutEffect(() => {
    if (type === 'PUSH') window.scrollTo(0, 0)
    if (type === 'POP') {
      const y = positions.current.get(location.key) ?? 0
      // Wait a frame so the restored screen has rendered its content.
      requestAnimationFrame(() => window.scrollTo(0, y))
    }
  }, [location.key, type])
  return null
}

function SidebarQuickAdd({ compact }: { compact: boolean }) {
  const quickAdd = useQuickAdd()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <Button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu" aria-label="Quick add" className={cn('w-full', compact && 'px-0')}>
        <Plus className="h-4 w-4" />
        <span className={cn(compact && 'sr-only')}>Quick add</span>
      </Button>
      {open && (
        <div role="menu" className="absolute left-0 top-12 z-40 w-56 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 shadow-lg">
          {QUICK_ADD.map(({ kind, label, icon: Icon }) => (
            <button
              key={kind}
              role="menuitem"
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-stone-100"
              onClick={() => {
                setOpen(false)
                quickAdd({ kind })
              }}
            >
              <Icon className="h-4 w-4 text-stone-500" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Phone quick-add: a floating button that opens a bottom sheet with the five create actions. */
function FloatingQuickAdd() {
  const quickAdd = useQuickAdd()
  const sheetOpen = useQuickAddIsOpen()
  const [menuOpen, setMenuOpen] = useState(false)
  const scrollingDown = useScrollingDown()
  const typing = useTyping()
  const hidden = scrollingDown || typing || sheetOpen || menuOpen

  return (
    <>
      <button
        aria-label="Quick add"
        aria-haspopup="dialog"
        onClick={() => setMenuOpen(true)}
        className={cn(
          'fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition-transform duration-200 active:bg-brand-800 md:hidden',
          'bottom-[calc(5rem+env(safe-area-inset-bottom))]',
          hidden && 'pointer-events-none translate-y-40',
        )}
      >
        <Plus className="h-6 w-6" />
      </button>
      <Modal title="Quick add" open={menuOpen} onClose={() => setMenuOpen(false)}>
        <ul className="flex flex-col gap-2 pb-1">
          {QUICK_ADD.map(({ kind, label, subtitle, icon: Icon }) => (
            <li key={kind}>
              <ListRow
                icon={<Icon className="h-5 w-5" />}
                title={label}
                subtitle={subtitle}
                onClick={() => {
                  setMenuOpen(false)
                  quickAdd({ kind })
                }}
              />
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}

function StatusChip() {
  const { store } = useData()
  return store.mode === 'demo' ? (
    <NavLink
      to="/settings/demo"
      className="inline-flex min-h-11 items-center"
      aria-label="Demo mode: fictitious data stored only in this browser"
    >
      <span className="rounded-full border border-amber-300/70 bg-amber-200/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100">Demo data</span>
    </NavLink>
  ) : (
    <span className="rounded-full border border-brand-200/50 px-2.5 py-1 text-[11px] font-medium text-brand-100">Private</span>
  )
}

/** Phone app bar: compact brand mark and environment status; contextual back links live in each screen header. */
function MobileAppBar() {
  return (
    <header className="sticky top-0 z-20 bg-brand-800 pt-[env(safe-area-inset-top)] text-white md:hidden">
      <div className="flex h-14 items-center justify-between px-4">
        <NavLink to="/" className="flex min-h-11 items-center gap-2 text-lg font-bold tracking-tight">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-7 w-7 rounded-lg" />
          Connect.
        </NavLink>
        <StatusChip />
      </div>
    </header>
  )
}

function Banners() {
  const { store } = useData()
  const online = useOnline()
  return (
    <>
      {store.mode === 'demo' && (
        <div className="hidden bg-amber-100 px-4 py-2 text-center text-xs font-medium text-amber-900 md:block">
          Demo mode · fictitious data stored only in this browser · connect Supabase to use real data
        </div>
      )}
      {!online && (
        <div role="status" className="bg-stone-800 px-4 py-2 text-center text-xs font-medium text-white">
          You are offline. Changes cannot be saved until you reconnect.
        </div>
      )}
      <UpdateBanner />
    </>
  )
}

export function AppShell() {
  const { store, user } = useData()
  const dueTasks = useDueTaskCount()
  const location = useLocation()
  const activeMobile = MOBILE_NAV.find((item) => item.owns.some((prefix) => location.pathname.startsWith(prefix)))?.to ?? '/'

  return (
    <QuickAddProvider>
      <ScrollManager />
      <div className="min-h-dvh md:grid md:grid-cols-[4.75rem_1fr] lg:grid-cols-[15rem_1fr]">
        <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r border-stone-200 bg-white p-3 md:flex lg:p-4" aria-label="Sidebar">
          <div className="flex items-center justify-center gap-2 pt-1 lg:justify-start lg:px-2">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-8 w-8 lg:h-7 lg:w-7" />
            <span className="hidden text-lg font-semibold tracking-tight lg:inline">Connect</span>
          </div>
          <div className="lg:hidden">
            <SidebarQuickAdd compact />
          </div>
          <div className="hidden lg:block">
            <SidebarQuickAdd compact={false} />
          </div>
          <nav className="flex flex-col gap-0.5 overflow-y-auto" aria-label="Main">
            {NAV.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                title={label}
                className={({ isActive }) =>
                  cn(
                    'relative flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium max-lg:justify-center',
                    isActive ? 'bg-brand-50 text-brand-800' : 'text-stone-600 hover:bg-stone-100',
                  )
                }
              >
                <Icon className="h-5 w-5 shrink-0 lg:h-4 lg:w-4" />
                <span className="max-lg:sr-only">{label}</span>
                {to === '/tasks' && (
                  <span className="max-lg:absolute max-lg:right-1 max-lg:top-1 lg:ml-auto">
                    <CountBadge count={dueTasks} />
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          {store.mode === 'supabase' && (
            <div className="mt-auto border-t border-stone-200 pt-3">
              <p className="hidden truncate px-2 text-xs text-stone-500 lg:block">{user?.email}</p>
              <Button variant="ghost" size="sm" className="mt-1 w-full lg:justify-start" onClick={() => void store.signOut()} aria-label="Sign out">
                <LogOut className="h-4 w-4" />
                <span className="max-lg:sr-only">Sign out</span>
              </Button>
            </div>
          )}
        </aside>

        <div className="flex min-w-0 flex-col">
          <MobileAppBar />
          <Banners />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-4 max-[359px]:px-3 md:px-6 md:pb-10 md:pt-6 lg:px-8 lg:pt-8">
            <ErrorBoundary key={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </main>
        </div>

        <FloatingQuickAdd />
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        >
          {MOBILE_NAV.map(({ to, label, icon: Icon }) => {
            const active = to === activeMobile
            return (
              <NavLink
                key={to}
                to={to}
                aria-current={active ? 'page' : undefined}
                className={cn('flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', active ? 'text-brand-800' : 'text-stone-500')}
              >
                <span className={cn('relative flex h-7 w-12 items-center justify-center rounded-full', active && 'bg-brand-100')}>
                  <Icon className="h-5 w-5" />
                  {to === '/more' && dueTasks > 0 && (
                    <span aria-label={dueLabel(dueTasks)} className="absolute right-1.5 top-0 h-2.5 w-2.5 rounded-full bg-warning ring-2 ring-white" />
                  )}
                </span>
                {label}
              </NavLink>
            )
          })}
        </nav>
      </div>
    </QuickAddProvider>
  )
}

export function MoreMenu() {
  const { store } = useData()
  const dueTasks = useDueTaskCount()
  const items = MORE_ORDER.map((to) => NAV.find((item) => item.to === to)!)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-stone-500">More</p>
      <h1 className="mb-2 text-[26px] font-semibold leading-tight tracking-tight">Workspace</h1>
      <ul className="flex flex-col gap-2">
        {items.map(({ to, label, icon: Icon, subtitle }) => (
          <li key={to}>
            <ListRow to={to} icon={<Icon className="h-5 w-5" />} title={label} subtitle={subtitle} trailing={to === '/tasks' ? <CountBadge count={dueTasks} /> : undefined} />
          </li>
        ))}
      </ul>
      {store.mode === 'supabase' && (
        <Button variant="secondary" className="mt-2" onClick={() => void store.signOut()}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      )}
    </div>
  )
}
