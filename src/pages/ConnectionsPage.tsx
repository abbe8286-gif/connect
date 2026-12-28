import { ChevronRight, Columns3, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuickAdd } from '../components/QuickAdd'
import { ConnectionTagChips, TagEditor, TagFilter, readTagFilter, writeTagFilter } from '../components/Tags'
import { matchesTags } from '../lib/tags'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { Avatar, Badge, Button, EmptyState, Field, Input, Modal, PageHeader, Segmented, Select } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { completedDaysByConnection, lastActivityDay } from '../lib/analytics'
import { daysBetween, describeRange, formatDay, inRange, localDate } from '../lib/period'

const INACTIVE_AFTER_DAYS = 30

type View = 'current' | 'active' | 'closed' | 'archived'

export function ConnectionsPage() {
  const { data, lookups, photoUrls } = useDataset()
  const quickAdd = useQuickAdd()
  const filter = useRangeFilter('all-time')
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const tagFilter = readTagFilter(params)
  function toggleSelected(id: string) {
    setSelected((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id])
  }
  function setTags(ids: string[], mode: 'any' | 'all') {
    setParams((current) => writeTagFilter(current, ids, mode), { replace: true })
  }
  const stageFilter = params.get('stage') ?? ''
  const sourceFilter = params.get('source') ?? ''
  const rawView = params.get('view') ?? (params.get('archived') === '1' ? 'archived' : 'current')
  const view: View = rawView === 'active' || rawView === 'closed' || rawView === 'archived' ? rawView : 'current'
  const tz = data.profile.timezone

  function setParam(key: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        if (key === 'view') next.delete('archived')
        return next
      },
      { replace: true },
    )
  }

  function clearFilters() {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const key of ['stage', 'source', 'range', 'from', 'to', 'tag', 'tagMode']) next.delete(key)
        return next
      },
      { replace: true },
    )
    setSearch('')
  }

  const completed = useMemo(() => completedDaysByConnection(data, filter.today), [data, filter.today])
  const stages = useMemo(() => [...data.stages].sort((a, b) => a.position - b.position), [data.stages])
  const stageKind = useMemo(() => new Map(data.stages.map((s) => [s.id, s.kind])), [data.stages])
  const sources = useMemo(
    () => [...new Set([...data.profile.sources, ...data.connections.map((c) => c.source).filter((s): s is string => !!s)])],
    [data],
  )

  const counts = useMemo(() => {
    const current = data.connections.filter((c) => c.archived_at === null)
    return {
      active: current.filter((c) => stageKind.get(c.stage_id) === 'active').length,
      closed: current.filter((c) => stageKind.get(c.stage_id) === 'closed').length,
      archived: data.connections.length - current.length,
      current: current.length,
    }
  }, [data.connections, stageKind])

  const rows = useMemo(() => {
    const now = new Date().toISOString()
    const term = search.trim().toLowerCase()
    return data.connections
      .filter((c) => {
        switch (view) {
          case 'archived':
            return c.archived_at !== null
          case 'active':
            return c.archived_at === null && stageKind.get(c.stage_id) === 'active'
          case 'closed':
            return c.archived_at === null && stageKind.get(c.stage_id) === 'closed'
          case 'current':
            return c.archived_at === null
          default: {
            const unhandled: never = view
            return Boolean(unhandled)
          }
        }
      })
      .filter((c) => inRange(c.first_contact_on, filter.range))
      .filter((c) => !stageFilter || c.stage_id === stageFilter)
      .filter((c) => !sourceFilter || c.source === sourceFilter)
      .filter((c) => matchesTags(data, c.id, tagFilter.ids, tagFilter.mode))
      .filter((c) => !term || [c.display_name, c.city, c.source].some((v) => v?.toLowerCase().includes(term)))
      .map((c) => ({
        connection: c,
        lastActivity: lastActivityDay(data, c.id, filter.today),
        dates: completed.get(c.id)?.length ?? 0,
        nextDate: data.dates
          .filter((d) => d.connection_id === c.id && d.status === 'planned' && d.starts_at > now)
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0],
      }))
      .sort((a, b) => a.connection.display_name.localeCompare(b.connection.display_name))
  }, [data, search, view, stageKind, filter.range, filter.today, stageFilter, sourceFilter, completed, tagFilter.ids, tagFilter.mode])

  const chips = [
    stageFilter && { key: 'stage', label: `Stage: ${lookups.stageById.get(stageFilter)?.name ?? '?'}` },
    sourceFilter && { key: 'source', label: `Source: ${sourceFilter}` },
    tagFilter.ids.length > 0 && { key: 'tag', label: `Tags: ${tagFilter.mode === 'all' ? 'all' : 'any'} selected` },
    filter.preset !== 'all-time' && { key: 'range', label: `First contact: ${describeRange(filter.range)}` },
  ].filter((chip): chip is { key: string; label: string } => Boolean(chip))

  const filterControls = (
    <>
      <TagFilter data={data} ids={tagFilter.ids} mode={tagFilter.mode} onChange={setTags} />
      <Field label="Stage">
        {(id) => (
          <Select id={id} value={stageFilter} onChange={(e) => setParam('stage', e.target.value)}>
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Source">
        {(id) => (
          <Select id={id} value={sourceFilter} onChange={(e) => setParam('source', e.target.value)}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        )}
      </Field>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-stone-700">First contact</span>
        <RangePicker filter={filter} />
      </div>
    </>
  )

  return (
    <>
      <PageHeader
        title="Connections"
        eyebrow={`${counts.current} current record${counts.current === 1 ? '' : 's'}`}
        actions={
          <>
            <Link to="/pipeline" className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 md:h-10">
              <Columns3 className="h-4 w-4" aria-hidden /> Pipeline
            </Link>
            <Button className="max-md:hidden" onClick={() => quickAdd({ kind: 'connection' })}>
              <Plus className="h-4 w-4" /> New connection
            </Button>
          </>
        }
      />

      <div className="mb-3 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <Input type="search" aria-label="Search connections" placeholder="Search name, city or source" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Button variant="secondary" className="md:hidden" onClick={() => setFiltersOpen(true)} aria-label={`Filters${chips.length ? `, ${chips.length} active` : ''}`}>
          <SlidersHorizontal className="h-4 w-4" />
          Filters
          {chips.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{chips.length}</span>}
        </Button>
      </div>

      <div className="mb-3 hidden flex-wrap items-end gap-3 md:flex [&>*]:min-w-44">{filterControls}</div>

      <div className="mb-3">
        <Segmented
          label="Which connections"
          value={view}
          onChange={(next) => setParam('view', next === 'current' ? '' : next)}
          options={[
            { value: 'current', label: `All ${counts.current}` },
            { value: 'active', label: `Active ${counts.active}` },
            { value: 'closed', label: `Closed ${counts.closed}` },
            { value: 'archived', label: `Archived ${counts.archived}` },
          ]}
        />
      </div>

      {(chips.length > 0 || search) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {chips.map((chip) => (
            <button
              key={chip.key}
              onClick={() => (chip.key === 'range' ? filter.setPreset('all-time') : chip.key === 'tag' ? setTags([], 'any') : setParam(chip.key, ''))}
              className="inline-flex min-h-8 items-center gap-1 rounded-full bg-brand-50 px-3 text-xs font-medium text-brand-800"
              aria-label={`Remove filter ${chip.label}`}
            >
              {chip.label} <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ))}
          <span className="text-xs text-stone-500">{rows.length} result{rows.length === 1 ? '' : 's'}</span>
          <button onClick={clearFilters} className="min-h-8 text-xs font-medium text-brand-700 hover:underline">
            Clear all
          </button>
        </div>
      )}

      {selected.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm">{selected.length} selected</span>
        <Button size="sm" onClick={() => setBulkOpen(true)}>Bulk edit tags</Button>
        <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear selection</Button>
      </div>}
      {bulkOpen && <TagEditor connectionIds={selected} onClose={() => { setBulkOpen(false); setSelected([]) }} />}
      {rows.length === 0 ? (
        <EmptyState title={data.connections.length === 0 ? 'No connections yet' : 'No connections match'}>
          {data.connections.length === 0 ? 'Use + to add the first person you are getting to know.' : 'Try clearing filters or switching to another group above.'}
        </EmptyState>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white md:block">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-2.5"><input type="checkbox" aria-label="Select all visible connections" checked={rows.every(({ connection }) => selected.includes(connection.id))} onChange={(e) => setSelected(e.target.checked ? [...new Set([...selected, ...rows.map(({ connection }) => connection.id)])] : selected.filter((id) => !rows.some(({ connection }) => connection.id === id)))} /></th>
                  <th className="px-4 py-2.5 font-medium">Name</th>
                  <th className="px-4 py-2.5 font-medium">Stage</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-4 py-2.5 font-medium">First contact</th>
                  <th className="px-4 py-2.5 font-medium">Last activity</th>
                  <th className="px-4 py-2.5 font-medium">Next date</th>
                  <th className="px-4 py-2.5 text-right font-medium">Completed dates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map(({ connection: c, lastActivity, dates, nextDate }) => {
                  const stage = lookups.stageById.get(c.stage_id)
                  return (
                    <tr key={c.id} className="hover:bg-stone-50">
                      <td className="px-4 py-2.5"><input type="checkbox" aria-label={`Select ${c.display_name}`} checked={selected.includes(c.id)} onChange={() => toggleSelected(c.id)} /></td>
                      <td className="px-4 py-2.5">
                        <Link to={`/connections/${c.id}`} className="font-medium text-stone-900 hover:underline">
                          {c.display_name}
                        </Link>
                        {c.city && <span className="ml-2 text-xs text-stone-500">{c.city}</span>}
                        <ConnectionTagChips data={data} id={c.id} />
                      </td>
                      <td className="px-4 py-2.5">{stage && <Badge color={stage.color}>{stage.name}</Badge>}</td>
                      <td className="px-4 py-2.5 text-stone-600">{c.source ?? '—'}</td>
                      <td className="px-4 py-2.5 text-stone-600">{formatDay(c.first_contact_on)}</td>
                      <td className="px-4 py-2.5 text-stone-600">
                        {lastActivity ? formatDay(lastActivity) : '—'}
                        {stage?.kind === 'active' && c.archived_at === null && daysBetween(lastActivity ?? c.first_contact_on, filter.today) >= INACTIVE_AFTER_DAYS && (
                          <span className="ml-2 text-xs font-medium text-warning">Inactive</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-stone-600">{nextDate ? formatDay(localDate(nextDate.starts_at, tz)) : '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{dates}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="flex flex-col gap-2.5 md:hidden">
            {rows.map(({ connection: c, dates, nextDate, lastActivity }) => {
              const stage = lookups.stageById.get(c.stage_id)
              const inactive = stage?.kind === 'active' && c.archived_at === null && daysBetween(lastActivity ?? c.first_contact_on, filter.today) >= INACTIVE_AFTER_DAYS
              const detail = nextDate
                ? `Next date ${formatDay(localDate(nextDate.starts_at, tz))}`
                : dates > 0
                  ? `${dates} date${dates === 1 ? '' : 's'}`
                  : `First contact ${formatDay(c.first_contact_on)}`
              return (
                <li key={c.id} className="flex items-center gap-2">
                  <input type="checkbox" aria-label={`Select ${c.display_name}`} checked={selected.includes(c.id)} onChange={() => toggleSelected(c.id)} />
                  <Link
                    to={`/connections/${c.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 active:bg-stone-50"
                  >
                    <Avatar name={c.display_name} src={c.photo_path ? photoUrls[c.photo_path] : null} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-semibold">{c.display_name}</span>
                      <span className="truncate text-xs text-stone-500">{[c.source, detail].filter(Boolean).join(' · ')}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {stage && <Badge color={stage.color}>{stage.name}</Badge>}
                        <ConnectionTagChips data={data} id={c.id} />
                        {c.archived_at && <Badge>Archived</Badge>}
                        {inactive && <span className="text-xs font-medium text-warning">Inactive</span>}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-center text-xs text-stone-500 md:hidden">Cards show only a nickname and essentials; open a profile for details.</p>
        </>
      )}

      <Modal title="Filter connections" open={filtersOpen} onClose={() => setFiltersOpen(false)} confirmDiscard={false}>
        <div className="flex flex-col gap-3 pb-2">
          {filterControls}
          <div className="sticky bottom-0 -mx-5 mt-2 flex gap-2 border-t border-stone-100 bg-white px-5 pt-3">
            <Button variant="secondary" className="flex-1" onClick={clearFilters}>
              Clear all
            </Button>
            <Button className="flex-1" onClick={() => setFiltersOpen(false)}>
              Show {rows.length} result{rows.length === 1 ? '' : 's'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
