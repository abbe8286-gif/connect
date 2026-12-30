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
  Search,
  Settings,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router'
import { useData } from '../data/DataProvider'
import { taskBucket } from '../lib/analytics'
import { cn } from '../lib/cn'
import { ErrorBoundary } from './ErrorBoundary'
import { QuickAddProvider, useQuickAdd, type QuickAddRequest } from './QuickAdd'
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
  { to: '/dates', label: 'Dates & calendar', icon: CalendarDays },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare, subtitle: 'Follow-ups and reminders' },
  { to: '/pipeline', label: 'Pipeline', icon: Columns3, subtitle: 'Stages and moves' },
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

function useSearchPath() {
  const { pathname, search } = useLocation()
  const params = new URLSearchParams(pathname === '/connections' ? search : '')
  params.set('focus', 'search')
  return `/connections?${params}`
}

function useSearchShortcut() {
  const navigate = useNavigate()
  const searchPath = useSearchPath()
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.altKey || event.ctrlKey || event.defaultPrevented) return
      if (document.querySelector('dialog[open]')) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input,textarea,select'))) return
      event.preventDefault()
      void navigate(searchPath)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [navigate, searchPath])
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

export function WorkspaceActions({ placement }: { placement: 'mobile' | 'sidebar' | 'home' }) {
  const quickAdd = useQuickAdd()
  const searchPath = useSearchPath()
  const [menuOpen, setMenuOpen] = useState(false)
  const mobile = placement === 'mobile'
  const sidebar = placement === 'sidebar'
  return (
    <div className={cn('flex items-center', !mobile && 'gap-2', sidebar && 'max-lg:flex-col', placement === 'home' && 'ml-auto max-md:hidden')}>
      <Link
        to={searchPath}
        title="Find a connection (/)"
        aria-label="Find a connection"
        className={cn(
          'flex h-11 min-w-11 items-center justify-center gap-2 rounded-xl',
          !mobile && 'border border-stone-200 bg-white text-sm text-stone-500 hover:bg-stone-100',
          placement === 'home' && 'xl:w-60 xl:justify-start xl:px-3',
        )}
      >
        <Search className="h-5 w-5" />
        {placement === 'home' && <span className="hidden xl:inline">Find a connection</span>}
        {placement === 'home' && <kbd className="ml-auto hidden rounded border border-stone-200 px-1.5 text-xs xl:inline">/</kbd>}
      </Link>
      <button
        aria-label="Quick add"
        aria-haspopup="dialog"
        onClick={() => setMenuOpen(true)}
        className={cn(
          'inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-xl text-sm font-semibold whitespace-nowrap text-white',
          !mobile && 'bg-brand-700 px-4 hover:bg-brand-800',
          sidebar && 'w-full max-lg:px-0',
        )}
      >
        <Plus className="h-5 w-5" />
        {mobile ? 'Add' : <span className={cn(sidebar && 'max-lg:sr-only')}>Quick add</span>}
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
    </div>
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
      <span className="rounded-full border border-amber-300/70 bg-amber-200/20 px-2 py-1 text-[11px] font-semibold text-amber-100">Demo<span className="max-[370px]:hidden"> data</span></span>
    </NavLink>
  ) : (
    <span className="rounded-full border border-brand-200/50 px-2.5 py-1 text-[11px] font-medium text-brand-100">Private</span>
  )
}

function Brand() {
  return (
    <svg viewBox="0 0 38 30" fill="none" stroke="currentColor" strokeWidth="3.5" aria-hidden className="h-7 w-8 shrink-0">
      <circle cx="12" cy="15" r="9.5" />
      <circle cx="26" cy="15" r="9.5" />
    </svg>
  )
}

function MobileAppBar({ home }: { home: string }) {
  return (
    <header className="sticky top-0 z-20 bg-brand-800 pt-[env(safe-area-inset-top)] text-white md:hidden">
      <div className="flex h-14 items-center justify-between gap-1 px-4 max-[359px]:px-3">
        <NavLink to={home} className="flex min-h-11 items-center gap-1.5 text-lg font-bold tracking-tight">
          <Brand /> Connect
        </NavLink>
        <StatusChip />
        <WorkspaceActions placement="mobile" />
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
  useSearchShortcut()
  // Preserve the last Home view and range across drill-downs, only for this signed-in session.
  const [home, setHome] = useState('/')
  if (location.pathname === '/' && home !== '/' + location.search) setHome('/' + location.search)
  const activeMobile = MOBILE_NAV.find((item) => item.owns.some((prefix) => location.pathname.startsWith(prefix)))?.to ?? '/'

  return (
    <QuickAddProvider>
      <ScrollManager />
      <div className="min-h-dvh md:grid md:grid-cols-[4.75rem_minmax(0,1fr)] lg:grid-cols-[13.25rem_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r border-stone-200 bg-white p-3 md:flex lg:p-4" aria-label="Sidebar">
          <NavLink to={home} aria-label="Connect home" className="flex min-h-12 items-center justify-center gap-2 text-[23px] font-bold tracking-[-0.05em] lg:justify-start lg:px-2">
            <Brand /><span className="hidden lg:inline">Connect</span>
          </NavLink>
          {location.pathname !== '/' && <WorkspaceActions placement="sidebar" />}
          <nav className="flex min-h-0 flex-col gap-1 overflow-y-auto" aria-label="Main">
            {NAV.map(({ to, label, icon: Icon }) => (
              <div key={to}>
                {(to === '/' || to === '/activities') && (
                  <p className={cn('hidden px-3 pb-2 text-[11px] font-semibold tracking-widest text-stone-500 uppercase lg:block', to !== '/' && 'pt-4')}>
                    {to === '/' ? 'Workspace' : 'Review'}
                  </p>
                )}
                <NavLink
                  to={to === '/' ? home : to}
                  end={to === '/'}
                  title={label}
                  className={({ isActive }) => cn(
                    'relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium max-lg:justify-center',
                    isActive ? 'bg-brand-100 font-semibold text-brand-800' : 'text-stone-600 hover:bg-stone-100',
                  )}
                >
                  <Icon className="size-5 shrink-0" />
                  <span className="max-lg:sr-only">{label}</span>
                  {to === '/tasks' && (
                    <span className="max-lg:absolute max-lg:right-1 max-lg:top-1 lg:ml-auto">
                      <CountBadge count={dueTasks} />
                    </span>
                  )}
                </NavLink>
              </div>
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
          <MobileAppBar home={home} />
          <Banners />
          <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))] pt-4 max-[359px]:px-3 md:px-6 md:pb-10 md:pt-6 lg:px-8">
            <ErrorBoundary key={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </main>
        </div>

        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-[1fr_1.42fr_1fr_1fr_1fr] border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {MOBILE_NAV.map(({ to, label, icon: Icon }) => {
            const active = to === activeMobile
            return (
              <NavLink
                key={to}
                to={to === '/' ? home : to}
                aria-current={active ? 'page' : undefined}
                className={cn('relative flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium max-[359px]:text-[11px]', active ? 'font-semibold text-brand-800' : 'text-stone-500')}
              >
                {active && <span aria-hidden className="absolute top-0 h-0.5 w-9 rounded-full bg-brand-700" />}
                <span className="relative flex h-6 w-12 items-center justify-center">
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
