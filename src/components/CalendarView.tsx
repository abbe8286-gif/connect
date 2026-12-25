import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useDataset } from '../data/DataProvider'
import { dateDay } from '../lib/analytics'
import { cn } from '../lib/cn'
import { addMonths, firstOfMonth, lastOfMonth } from '../lib/period'
import type { DateRecord, DateStatus } from '../lib/types'
import { useQuickAdd } from './QuickAdd'
import { Button } from './ui'

export const STATUS_COLORS: Record<DateStatus, string> = {
  planned: '#0ea5e9',
  completed: '#16a34a',
  cancelled: '#a3a3a3',
  postponed: '#f59e0b',
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Monday of the week containing the day. */
function startOfWeek(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7
  return addDays(day, -weekday)
}

export function calendarDays(mode: 'month' | 'week', anchor: string): string[] {
  if (mode === 'week') return Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i))
  const start = startOfWeek(firstOfMonth(anchor))
  const end = addDays(startOfWeek(lastOfMonth(anchor)), 6)
  const days: string[] = []
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day)
  return days
}

export function shiftAnchor(mode: 'month' | 'week', anchor: string, direction: 1 | -1): string {
  return mode === 'week' ? addDays(anchor, 7 * direction) : addMonths(anchor, direction)
}

function EventChip({ date, needsUpdate }: { date: DateRecord; needsUpdate: boolean }) {
  const { data, lookups } = useDataset()
  const quickAdd = useQuickAdd()
  const name = lookups.connectionById.get(date.connection_id)?.display_name ?? 'Unknown'
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: data.profile.timezone }).format(new Date(date.starts_at))
  return (
    <button
      onClick={() => quickAdd({ kind: 'date', date })}
      className={cn(
        'flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[11px] leading-tight hover:bg-stone-100',
        date.status === 'cancelled' && 'text-stone-400 line-through',
      )}
      title={`${name} · ${date.status}${needsUpdate ? ' · needs status update' : ''}${date.venue ? ` · ${date.venue}` : ''}`}
    >
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[date.status] }} />
      <span className="tabular-nums text-stone-500">{time}</span>
      <span className="truncate font-medium">{name}</span>
      <span className="sr-only">, {date.status}</span>
      {needsUpdate && <span className="text-amber-600">!</span>}
    </button>
  )
}

/** Phone month grid: day numbers with status dots; tapping a day selects it for the list below. */
function CompactMonth({ days, anchor, today, byDay, selected, onSelect }: {
  days: string[]
  anchor: string
  today: string
  byDay: Map<string, DateRecord[]>
  selected: string | null
  onSelect: (day: string | null) => void
}) {
  return (
    <div role="grid" aria-label="Month" className="grid grid-cols-7 gap-y-1 px-1 pb-2">
      {days.map((day) => {
        const inMonth = day.slice(0, 7) === anchor.slice(0, 7)
        const events = byDay.get(day) ?? []
        const isSelected = day === selected
        const label = `${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))}${events.length ? `, ${events.length} date${events.length === 1 ? '' : 's'}` : ''}${day === today ? ', today' : ''}`
        return (
          <button
            key={day}
            role="gridcell"
            aria-selected={isSelected}
            aria-label={label}
            onClick={() => onSelect(isSelected ? null : day)}
            className={cn(
              'mx-auto flex h-11 w-11 flex-col items-center justify-center rounded-xl text-sm tabular-nums',
              !inMonth && 'text-stone-400',
              events.length > 0 && !isSelected && 'bg-brand-50 font-semibold',
              isSelected && 'bg-brand-800 font-semibold text-white',
              day === today && !isSelected && 'ring-2 ring-brand-600',
            )}
          >
            {Number(day.slice(8))}
            <span className="mt-0.5 flex h-1.5 gap-0.5">
              {events.slice(0, 3).map((d) => (
                <span key={d.id} aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: isSelected ? '#fff' : STATUS_COLORS[d.status] }} />
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function CalendarView({
  mode,
  anchor,
  dates,
  today,
  onAnchorChange,
  compact = false,
  selectedDay = null,
  onSelectDay,
}: {
  mode: 'month' | 'week'
  anchor: string
  dates: DateRecord[]
  today: string
  onAnchorChange: (anchor: string) => void
  compact?: boolean
  selectedDay?: string | null
  onSelectDay?: (day: string | null) => void
}) {
  const { data } = useDataset()
  const tz = data.profile.timezone
  const now = new Date().toISOString()
  const days = calendarDays(mode, anchor)
  const byDay = new Map<string, DateRecord[]>()
  for (const d of [...dates].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    const day = dateDay(d, tz)
    byDay.set(day, [...(byDay.get(day) ?? []), d])
  }
  const title =
    mode === 'month'
      ? new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${firstOfMonth(anchor)}T00:00:00Z`))
      : `${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${days[0]}T00:00:00Z`))} – ${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${days[6]}T00:00:00Z`))}`

  if (compact && mode === 'month') {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex items-center justify-between gap-2 px-2 py-2">
          <Button variant="ghost" size="sm" className="h-10 w-10 px-0" aria-label="Previous month" onClick={() => onAnchorChange(shiftAnchor(mode, anchor, -1))}>
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <button className="min-h-10 px-2 font-semibold" onClick={() => onAnchorChange(today)} aria-label={`${title}. Go to today`}>
            {title}
          </button>
          <Button variant="ghost" size="sm" className="h-10 w-10 px-0" aria-label="Next month" onClick={() => onAnchorChange(shiftAnchor(mode, anchor, 1))}>
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>
        <div className="grid grid-cols-7 px-1 text-center text-[11px] font-medium uppercase text-stone-500">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-1">
              {d.slice(0, 1)}
              <span className="sr-only">{d.slice(1)}</span>
            </div>
          ))}
        </div>
        <CompactMonth days={days} anchor={anchor} today={today} byDay={byDay} selected={selectedDay} onSelect={(day) => onSelectDay?.(day)} />
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-stone-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-stone-200 px-3 py-2">
        <h2 className="font-semibold">{title}</h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label={`Previous ${mode}`} onClick={() => onAnchorChange(shiftAnchor(mode, anchor, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onAnchorChange(today)}>
            Today
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Next ${mode}`} onClick={() => onAnchorChange(shiftAnchor(mode, anchor, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 border-b border-stone-200 text-center text-[11px] font-medium uppercase tracking-wide text-stone-500">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1.5">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const inMonth = mode === 'week' || day.slice(0, 7) === anchor.slice(0, 7)
          const events = byDay.get(day) ?? []
          return (
            <div
              key={day}
              className={cn(
                'min-w-0 border-b border-r border-stone-100 p-1',
                mode === 'week' ? 'min-h-48' : 'min-h-20 sm:min-h-24',
                !inMonth && 'bg-stone-50 text-stone-400',
              )}
            >
              <div
                className={cn(
                  'mb-0.5 flex h-6 w-6 items-center justify-center rounded-full text-xs tabular-nums',
                  day === today && 'bg-brand-700 font-semibold text-white',
                )}
                aria-label={day === today ? 'Today' : undefined}
              >
                {Number(day.slice(8))}
              </div>
              <div className="flex flex-col gap-0.5">
                {events.map((d) => (
                  <EventChip key={d.id} date={d} needsUpdate={d.status === 'planned' && d.starts_at < now} />
                ))}
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap gap-3 px-3 py-2 text-xs text-stone-500">
        {(Object.keys(STATUS_COLORS) as DateStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: STATUS_COLORS[s] }} />
            {s}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="text-amber-600">!</span> past date still marked planned
        </span>
      </div>
    </div>
  )
}
