import { CalendarPlus, SlidersHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarView } from '../components/CalendarView'
import { DateRow } from '../components/DateRow'
import { useQuickAdd } from '../components/QuickAdd'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { Button, EmptyState, Field, Modal, PageHeader, Segmented, Select } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { dateDay } from '../lib/analytics'
import { formatDay, inRange } from '../lib/period'
import { DATE_STATUSES, type DateRecord } from '../lib/types'
import { useIsMobile } from '../lib/useMediaQuery'

type View = 'agenda' | 'month' | 'week'
const DAY = /^\d{4}-\d{2}-\d{2}$/

function DayGroups({ groups }: { groups: [string, DateRecord[]][] }) {
  return (
    <div className="flex flex-col gap-4">
      {groups.map(([day, dates]) => (
        <section key={day}>
          <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{formatDay(day)}</h2>
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white">
            {dates.map((d) => (
              <DateRow key={d.id} date={d} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function groupByDay(dates: DateRecord[], timeZone: string): [string, DateRecord[]][] {
  const byDay = new Map<string, DateRecord[]>()
  for (const d of dates) {
    const day = dateDay(d, timeZone)
    byDay.set(day, [...(byDay.get(day) ?? []), d])
  }
  return [...byDay.entries()]
}

export function DatesPage() {
  const { data } = useDataset()
  const quickAdd = useQuickAdd()
  const isMobile = useIsMobile()
  const filter = useRangeFilter('last-3-months')
  const [params, setParams] = useSearchParams()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const rawView = params.get('view')
  // Phones open on the month calendar; larger screens on the agenda list.
  const view: View = rawView === 'agenda' || rawView === 'month' || rawView === 'week' ? rawView : isMobile ? 'month' : 'agenda'
  const status = DATE_STATUSES.find((s) => s === params.get('status')) ?? null
  const connectionFilter = params.get('connection') ?? ''
  const anchorParam = params.get('anchor')
  const anchor = anchorParam && DAY.test(anchorParam) ? anchorParam : filter.today
  const dayParam = params.get('day')
  const selectedDay = dayParam && DAY.test(dayParam) ? dayParam : null
  const tz = data.profile.timezone
  const now = new Date().toISOString()

  function setParam(key: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  }

  const filtered = useMemo(
    () => data.dates.filter((d) => (!status || d.status === status) && (!connectionFilter || d.connection_id === connectionFilter)),
    [data.dates, status, connectionFilter],
  )

  const agendaGroups = useMemo(() => {
    const dates = filtered
      .filter((d) => inRange(dateDay(d, tz), filter.range))
      .sort((a, b) => (status === 'planned' ? a.starts_at.localeCompare(b.starts_at) : b.starts_at.localeCompare(a.starts_at)))
    return groupByDay(dates, tz)
  }, [filtered, tz, filter.range, status])

  const belowCalendar = useMemo(() => {
    if (selectedDay) {
      return {
        title: formatDay(selectedDay),
        dates: filtered.filter((d) => dateDay(d, tz) === selectedDay).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      }
    }
    return {
      title: 'Upcoming dates',
      dates: filtered.filter((d) => d.status === 'planned' && d.starts_at > now).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 5),
    }
  }, [selectedDay, filtered, tz, now])

  const staleCount = data.dates.filter((d) => d.status === 'planned' && d.starts_at < now).length
  const activeFilters = Number(Boolean(status)) + Number(Boolean(connectionFilter))

  const filterControls = (
    <>
      <Field label="Status">
        {(id) => (
          <Select id={id} value={status ?? ''} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">All statuses</option>
            {DATE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s[0]!.toUpperCase() + s.slice(1)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Connection">
        {(id) => (
          <Select id={id} value={connectionFilter} onChange={(e) => setParam('connection', e.target.value)}>
            <option value="">All connections</option>
            {[...data.connections]
              .sort((a, b) => a.display_name.localeCompare(b.display_name))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
          </Select>
        )}
      </Field>
    </>
  )

  return (
    <>
      <PageHeader
        title="Calendar"
        eyebrow="Dates"
        actions={
          <Button className="max-md:hidden" onClick={() => quickAdd({ kind: 'date', connectionId: connectionFilter || undefined })}>
            <CalendarPlus className="h-4 w-4" /> Plan a date
          </Button>
        }
      />
      {staleCount > 0 && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {staleCount} past date{staleCount === 1 ? ' is' : 's are'} still marked planned.{' '}
          <button className="min-h-8 font-medium underline" onClick={() => setParams({ view: 'agenda', status: 'planned', range: 'all-time' }, { replace: true })}>
            Review
          </button>
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented
          label="Calendar view"
          value={view}
          onChange={(next) => setParam('view', next)}
          options={[
            { value: 'month', label: 'Month' },
            { value: 'agenda', label: 'Agenda' },
            ...(isMobile ? [] : [{ value: 'week' as const, label: 'Week' }]),
          ]}
        />
        <Button variant="secondary" size="sm" className="ml-auto md:hidden" onClick={() => setFiltersOpen(true)}>
          <SlidersHorizontal className="h-4 w-4" /> Filters{activeFilters ? ` (${activeFilters})` : ''}
        </Button>
        <div className="hidden items-end gap-2 md:flex [&>*]:min-w-44">{filterControls}</div>
        {view === 'agenda' && <RangePicker filter={filter} />}
      </div>

      {view !== 'agenda' ? (
        <>
          <CalendarView
            mode={isMobile ? 'month' : view}
            anchor={anchor}
            dates={filtered}
            today={filter.today}
            onAnchorChange={(next) => setParam('anchor', next)}
            compact={isMobile}
            selectedDay={selectedDay}
            onSelectDay={(day) => setParam('day', day ?? '')}
          />
          {isMobile && (
            <section className="mt-4">
              <h2 className="mb-2 text-[15px] font-semibold">{belowCalendar.title}</h2>
              {belowCalendar.dates.length === 0 ? (
                <p className="text-sm text-stone-500">{selectedDay ? 'Nothing on this day.' : 'No planned dates.'}</p>
              ) : (
                <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white">
                  {belowCalendar.dates.map((d) => (
                    <DateRow key={d.id} date={d} />
                  ))}
                </ul>
              )}
              <Button className="mt-3 w-full" onClick={() => quickAdd({ kind: 'date', connectionId: connectionFilter || undefined })}>
                <CalendarPlus className="h-4 w-4" /> Plan a date
              </Button>
            </section>
          )}
        </>
      ) : agendaGroups.length === 0 ? (
        <EmptyState title="No dates in this view" />
      ) : (
        <DayGroups groups={agendaGroups} />
      )}

      <Modal title="Filter dates" open={filtersOpen} onClose={() => setFiltersOpen(false)} confirmDiscard={false}>
        <div className="flex flex-col gap-3 pb-2">
          {filterControls}
          <div className="sticky bottom-0 -mx-5 mt-2 flex gap-2 border-t border-stone-100 bg-white px-5 pt-3">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setParam('status', '')
                setParam('connection', '')
              }}
            >
              Clear
            </Button>
            <Button className="flex-1" onClick={() => setFiltersOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
