import { Check, ChevronRight, Columns3, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { QuickProfile } from '../components/ConnectionProfile'
import { useQuickAdd } from '../components/QuickAdd'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { ConnectionTagChips, TagEditor, TagFilter, readTagFilter, writeTagFilter } from '../components/Tags'
import { Avatar, Badge, Button, EmptyState, Field, Input, Modal, PageHeader, Segmented, Select } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { completedDaysByConnection, lastActivityDay } from '../lib/analytics'
import { cn } from '../lib/cn'
import { inactiveDaysFor, nextPlannedDate } from '../lib/connectionProfile'
import { describeRange, formatDateTime, formatDay, inRange } from '../lib/period'
import { matchesTags, tagsFor } from '../lib/tags'

const views = [
  { value: 'current', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
  { value: 'archived', label: 'Archived' },
] as const

type View = (typeof views)[number]['value']

// Use the space left by the sidebar, not the viewport, to decide which columns fit.
const rowLayout = [
  'w-full items-center gap-x-3 gap-y-1.5 px-3 sm:px-5',
  'grid-cols-[2.5rem_minmax(0,1fr)_1.25rem]',
  '@lg:grid-cols-[2.5rem_minmax(0,1.5fr)_minmax(0,1fr)_1.25rem]',
  '@min-[58rem]:grid-cols-[2.5rem_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,.8fr)_minmax(0,1fr)_1.25rem]',
]

export function ConnectionsPage() {
  const { data, lookups, photoUrls } = useDataset()
  const quickAdd = useQuickAdd()
  const filter = useRangeFilter('all-time')
  const [params, setParams] = useSearchParams()
  const searchId = useId()
  const [search, setSearch] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [profileId, setProfileId] = useState<string | null>(null)
  const directoryScroll = useRef(0)
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const profile = profileId ? lookups.connectionById.get(profileId) : undefined
  const tagFilter = useMemo(() => readTagFilter(params), [params])

  useEffect(() => {
    if (params.get('focus') !== 'search') return
    document.getElementById(searchId)?.focus()
    const next = new URLSearchParams(params)
    next.delete('focus')
    setParams(next, { replace: true })
  }, [params, searchId, setParams])

  function activateRow(id: string) {
    if (!selected) {
      directoryScroll.current = window.scrollY
      setProfileId(id)
      return
    }
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  function closeProfile() {
    setProfileId(null)
    // A wheel or touch gesture over the backdrop can still scroll the document.
    window.scrollTo(0, directoryScroll.current)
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
  const { stageById } = lookups
  const sources = useMemo(
    () => [...new Set([...data.profile.sources, ...data.connections.map((c) => c.source).filter((s): s is string => !!s)])],
    [data],
  )

  const counts = useMemo(() => {
    const current = data.connections.filter((c) => c.archived_at === null)
    return {
      active: current.filter((c) => stageById.get(c.stage_id)?.kind === 'active').length,
      closed: current.filter((c) => stageById.get(c.stage_id)?.kind === 'closed').length,
      archived: data.connections.length - current.length,
      current: current.length,
    }
  }, [data.connections, stageById])

  const rows = useMemo(() => {
    const now = new Date().toISOString()
    const term = search.trim().toLowerCase()
    return data.connections
      .filter((c) => {
        switch (view) {
          case 'archived':
            return c.archived_at !== null
          case 'active':
          case 'closed':
            return c.archived_at === null && stageById.get(c.stage_id)?.kind === view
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
      .filter((c) =>
        !term ||
        [c.display_name, c.city, c.source].some((v) => v?.toLowerCase().includes(term)) ||
        tagsFor(data, c.id).some((tag) => tag.name.toLowerCase().includes(term)),
      )
      .map((c) => ({
        connection: c,
        lastActivity: lastActivityDay(data, c.id, filter.today),
        dates: completed.get(c.id)?.length ?? 0,
        nextDate: nextPlannedDate(data.dates, c.id, now),
      }))
      .sort((a, b) => a.connection.display_name.localeCompare(b.connection.display_name))
  }, [data, search, view, stageById, filter.range, filter.today, stageFilter, sourceFilter, completed, tagFilter])

  const allVisibleSelected = selected !== null && rows.length > 0 && rows.every(({ connection }) => selected.has(connection.id))

  function toggleVisible() {
    const next = new Set(selected)
    for (const { connection } of rows) {
      if (allVisibleSelected) next.delete(connection.id)
      else next.add(connection.id)
    }
    setSelected(next)
  }

  const tagNames = tagFilter.ids.map((id) => data.tags.find((tag) => tag.id === id)?.name ?? '?')
  const chips = [
    stageFilter && { key: 'stage', label: `Stage: ${stageById.get(stageFilter)?.name ?? '?'}` },
    sourceFilter && { key: 'source', label: `Source: ${sourceFilter}` },
    tagNames.length > 0 && { key: 'tag', label: `Tags (${tagFilter.mode}): ${tagNames.join(', ')}` },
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
        eyebrow={`${rows.length} of ${counts[view]} ${view} record${counts[view] === 1 ? '' : 's'}`}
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

      <div className="mb-2 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <Input
            id={searchId}
            type="search"
            aria-label="Search connections"
            title="Search by name, city, source or tag"
            placeholder="Search people"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 scroll-mt-24 pl-9"
          />
        </div>
        <Button variant="secondary" className="px-3" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog" aria-label={`Filters${chips.length ? `, ${chips.length} active` : ''}`}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          Filters
          {chips.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{chips.length}</span>}
        </Button>
      </div>

      {(chips.length > 0 || search) && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          {chips.map((chip) => (
            <button
              key={chip.key}
              onClick={() => (chip.key === 'range' ? filter.setPreset('all-time') : chip.key === 'tag' ? setTags([], 'any') : setParam(chip.key, ''))}
              className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-left text-xs font-medium wrap-anywhere text-brand-800 hover:bg-brand-50 md:min-h-9"
              aria-label={`Remove filter ${chip.label}`}
            >
              {chip.label} <X className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </button>
          ))}
          <span role="status" className="text-xs text-stone-500">{rows.length} result{rows.length === 1 ? '' : 's'}</span>
          <button onClick={clearFilters} className="min-h-11 text-sm font-medium text-brand-700 hover:underline md:min-h-9">
            Clear all
          </button>
        </div>
      )}

      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0 max-sm:[&_button]:min-h-11 max-sm:[&_button]:rounded-xl max-sm:[&_button]:px-1.5 max-sm:[&_button]:text-xs">
          <Segmented
            label="Which connections"
            value={view}
            onChange={(next) => setParam('view', next === 'current' ? '' : next)}
            options={views.map(({ value, label }) => ({
              value,
              label: <>{label} <span className="tabular-nums max-sm:block">{counts[value]}</span></>,
            }))}
          />
        </div>
        <Button
          variant="ghost"
          className="px-2 text-sm text-brand-700"
          disabled={!selected && rows.length === 0}
          onClick={() => setSelected(selected ? null : new Set())}
        >
          {selected ? 'Cancel' : 'Select'}
        </Button>
      </div>

      {selected && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5 accent-brand-600"
              aria-label="Select all visible connections"
              disabled={!rows.length}
              checked={allVisibleSelected}
              onChange={toggleVisible}
            />
            Select all visible
          </label>
          <Button className="px-3 text-sm" disabled={selected.size === 0} onClick={() => setBulkOpen(true)}>
            Bulk edit tags ({selected.size})
          </Button>
        </div>
      )}
      {bulkOpen && selected && <TagEditor connectionIds={[...selected]} onClose={() => { setBulkOpen(false); setSelected(null) }} />}
      {rows.length === 0 ? (
        <EmptyState title={data.connections.length === 0 ? 'No connections yet' : 'No connections match'}>
          {data.connections.length === 0 ? 'Use + to add the first person you are getting to know.' : 'Try clearing filters or switching to another group above.'}
        </EmptyState>
      ) : (
        <div className="@container rounded-2xl border border-stone-200 bg-white">
          <div aria-hidden className={cn(rowLayout, 'hidden rounded-t-2xl bg-brand-50 py-3 text-xs font-semibold tracking-wide text-stone-500 uppercase @min-[58rem]:grid')}>
            <span className="col-span-2">Name &amp; source</span>
            <span>Stage</span>
            <span>Last activity</span>
            <span>Next date</span>
          </div>
          <ul className="divide-y divide-stone-100">
            {rows.map(({ connection: c, dates, nextDate, lastActivity }) => {
              const stage = stageById.get(c.stage_id)
              const inactive = inactiveDaysFor(c, stage, lastActivity, filter.today)
              const checked = selected?.has(c.id)
              const metadata = [c.source, c.city].filter(Boolean).join(' · ')
              const next = nextDate && formatDateTime(nextDate.starts_at, tz)
              const last = lastActivity && formatDay(lastActivity)
              const detail = next
                ? `Next date ${next}`
                : last
                  ? `Last activity ${last}`
                  : `First contact ${formatDay(c.first_contact_on)}`
              return (
                <li key={c.id} className="first:[&>button]:rounded-t-2xl last:[&>button]:rounded-b-2xl">
                  <button
                    type="button"
                    aria-haspopup={selected ? undefined : 'dialog'}
                    aria-pressed={checked}
                    aria-label={selected ? `Select ${c.display_name}` : undefined}
                    onClick={() => activateRow(c.id)}
                    className={cn(
                      rowLayout,
                      'grid min-h-16 py-3 text-left text-sm wrap-anywhere hover:bg-stone-50 active:bg-stone-100',
                      checked && 'bg-brand-50 hover:bg-brand-100',
                    )}
                  >
                    <span className="flex self-start @lg:self-center">
                      <Avatar name={c.display_name} src={c.photo_path ? photoUrls[c.photo_path] : null} />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[15px] font-semibold">{c.display_name}</span>
                      {metadata && <span className="text-xs text-stone-500">{metadata}</span>}
                      <span className="text-xs text-stone-500 @min-[58rem]:hidden">{detail}</span>
                      <ConnectionTagChips data={data} id={c.id} />
                    </span>
                    <span className="col-start-2 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 @lg:col-auto @lg:row-auto">
                      {stage && <Badge color={stage.color}>{stage.name}</Badge>}
                      {c.archived_at && <Badge>Archived</Badge>}
                      {inactive !== null && <span className="text-xs font-medium text-warning">Inactive</span>}
                    </span>
                    <span className="hidden text-stone-500 @min-[58rem]:block">
                      <span className="sr-only">Last activity </span>{last ?? '—'}
                      {dates > 0 && <span className="block text-xs">{dates} completed date{dates === 1 ? '' : 's'}</span>}
                    </span>
                    <span className={cn('hidden @min-[58rem]:block', next ? 'font-medium' : 'text-stone-500')}>
                      {next ? <><span className="sr-only">Next date </span>{next}</> : 'None planned'}
                    </span>
                    <span aria-hidden className="col-start-3 row-span-2 row-start-1 @lg:col-auto @lg:row-auto">
                      {selected ? (
                        <span className={cn('flex h-5 w-5 items-center justify-center rounded-md border', checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-400')}>
                          {checked && <Check className="h-4 w-4" />}
                        </span>
                      ) : (
                        <ChevronRight className="h-5 w-5 text-stone-400" />
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <Modal drawer title="Quick profile" open={!!profile} onClose={closeProfile} confirmDiscard={false}>
        {profile && <QuickProfile connection={profile} />}
      </Modal>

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
