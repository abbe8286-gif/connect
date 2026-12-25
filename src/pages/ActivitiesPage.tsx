import { MessageSquarePlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuickAdd } from '../components/QuickAdd'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { Badge, Button, EmptyState, ErrorMessage, PageHeader, Select } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { useIsMobile } from '../lib/useMediaQuery'
import { errorMessage } from '../lib/format'
import { formatDay, inRange, localDate } from '../lib/period'
import { ACTIVITY_TYPES, type ActivityType } from '../lib/types'

export function ActivitiesPage() {
  const isMobile = useIsMobile()
  const { data, lookups, mutate } = useDataset()
  const quickAdd = useQuickAdd()
  const filter = useRangeFilter('last-3-months')
  const [params, setParams] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const connectionFilter = params.get('connection') ?? ''
  const typeFilter = ACTIVITY_TYPES.find((t) => t.value === params.get('type'))?.value ?? ''
  const tz = data.profile.timezone
  const typeLabel = new Map(ACTIVITY_TYPES.map((t) => [t.value, t.label]))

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

  const groups = useMemo(() => {
    const rows = data.activities
      .filter((a) => inRange(localDate(a.occurred_at, tz), filter.range))
      .filter((a) => !connectionFilter || a.connection_id === connectionFilter)
      .filter((a) => !typeFilter || a.type === typeFilter)
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
    const byDay = new Map<string, typeof rows>()
    for (const a of rows) {
      const day = localDate(a.occurred_at, tz)
      byDay.set(day, [...(byDay.get(day) ?? []), a])
    }
    return [...byDay.entries()]
  }, [data.activities, tz, filter.range, connectionFilter, typeFilter])
  const total = groups.reduce((n, [, rows]) => n + rows.length, 0)

  async function remove(id: string) {
    if (!window.confirm('Delete this activity?')) return
    setError(null)
    try {
      await mutate((store) => store.remove('activities', id))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader
        title="Activities"
        back={isMobile ? { to: '/more', label: 'More' } : undefined}
        description={`${total} interaction${total === 1 ? '' : 's'} shown. These drive "last activity" and the inactive report.`}
        actions={
          <Button onClick={() => quickAdd({ kind: 'activity', connectionId: connectionFilter || undefined })}>
            <MessageSquarePlus className="h-4 w-4" /> Log activity
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select aria-label="Connection" value={connectionFilter} onChange={(e) => setParam('connection', e.target.value)} className="w-auto">
          <option value="">All connections</option>
          {[...data.connections]
            .sort((a, b) => a.display_name.localeCompare(b.display_name))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
        </Select>
        <Select aria-label="Type" value={typeFilter} onChange={(e) => setParam('type', e.target.value as ActivityType | '')} className="w-auto">
          <option value="">All types</option>
          {ACTIVITY_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
        <RangePicker filter={filter} />
      </div>
      <ErrorMessage message={error} />

      {groups.length === 0 ? (
        <EmptyState title="No activities in this view">Log calls, messages and meetings to keep a timeline.</EmptyState>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map(([day, rows]) => (
            <section key={day}>
              <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{formatDay(day)}</h2>
              <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
                {rows.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                    <span className="w-12 tabular-nums text-stone-500">
                      {new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: tz }).format(new Date(a.occurred_at))}
                    </span>
                    <Badge>{typeLabel.get(a.type)}</Badge>
                    <Link to={`/connections/${a.connection_id}`} className="-my-2.5 py-2.5 font-medium hover:underline">
                      {lookups.connectionById.get(a.connection_id)?.display_name ?? 'Unknown'}
                    </Link>
                    {a.notes && <span className="min-w-0 flex-1 truncate text-stone-500">{a.notes}</span>}
                    <span className="ml-auto flex">
                      <Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'activity', activity: a })}>
                        Edit
                      </Button>
                      <Button variant="ghost" size="sm" className="text-red-700" onClick={() => void remove(a.id)}>
                        Delete
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  )
}
