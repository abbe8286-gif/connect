import { cn } from '../lib/cn'
import { ChevronDown } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuickAdd } from '../components/QuickAdd'
import { ConnectionTagChips, TagFilter, readTagFilter, writeTagFilter } from '../components/Tags'
import { matchesTags } from '../lib/tags'
import { Button, PageHeader, Segmented } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { lastActivityDay } from '../lib/analytics'
import { daysBetween, todayIn } from '../lib/period'
import type { Connection, Stage } from '../lib/types'
import { useIsMobile } from '../lib/useMediaQuery'

type View = 'board' | 'list'

function ConnectionCard({ connection, onMove }: { connection: Connection; onMove: () => void }) {
  const { data } = useDataset()
  const today = todayIn(data.profile.timezone)
  const last = lastActivityDay(data, connection.id, today)
  return (
    <div
      draggable
      onDragStart={(event) => event.dataTransfer.setData('text/plain', connection.id)}
      className="cursor-grab rounded-lg border border-stone-200 bg-white p-2.5 shadow-sm active:cursor-grabbing"
    >
      <div className="flex items-start justify-between gap-2">
        <Link to={`/connections/${connection.id}`} className="text-sm font-medium hover:underline">
          {connection.display_name}
        </Link>
        <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={onMove} aria-label={`Move ${connection.display_name}`}>
          Move
        </Button>
      </div>
      <ConnectionTagChips data={data} id={connection.id} />
      <p className="mt-0.5 text-xs text-stone-500">
        {connection.source ?? 'No source'} · {last ? `${daysBetween(last, today)}d since activity` : 'no activity'}
      </p>
    </div>
  )
}

function Column({ stage, connections, onDropConnection, onMove }: {
  stage: Stage
  connections: Connection[]
  onDropConnection: (connectionId: string, stage: Stage) => void
  onMove: (connection: Connection) => void
}) {
  const [over, setOver] = useState(false)
  function drop(event: DragEvent) {
    event.preventDefault()
    setOver(false)
    const id = event.dataTransfer.getData('text/plain')
    if (id) onDropConnection(id, stage)
  }
  return (
    // Drag-and-drop target for mouse users; the "Move" button on each card is the keyboard and touch path.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      aria-label={stage.name}
      onDragOver={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn('flex w-64 shrink-0 snap-start flex-col gap-2 rounded-2xl bg-stone-100 p-2', over && 'ring-2 ring-brand-600')}
    >
      <header className="flex items-center justify-between px-1 py-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-stone-700">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: stage.color }} />
          {stage.name}
        </span>
        <span className="text-xs tabular-nums text-stone-500">{connections.length}</span>
      </header>
      {connections.map((c) => (
        <ConnectionCard key={c.id} connection={c} onMove={() => onMove(c)} />
      ))}
      {connections.length === 0 && <p className="px-1 pb-2 text-xs text-stone-400">Drop here</p>}
    </section>
  )
}

function StageGroup({ stage, connections, onMove }: { stage: Stage; connections: Connection[]; onMove: (connection: Connection) => void }) {
  const { data } = useDataset()
  const today = todayIn(data.profile.timezone)
  return (
    <details open={connections.length > 0} className="group rounded-2xl border border-stone-200 bg-white">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2">
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} />
        <span className="min-w-0 flex-1 truncate font-semibold">{stage.name}</span>
        <span className="text-sm tabular-nums text-stone-500" aria-label={`${connections.length} connections`}>
          {connections.length}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-stone-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {connections.length === 0 ? (
        <p className="border-t border-stone-100 px-4 py-3 text-sm text-stone-500">No records</p>
      ) : (
        <ul className="divide-y divide-stone-100 border-t border-stone-100">
          {connections.map((c) => {
            const last = lastActivityDay(data, c.id, today)
            return (
              <li key={c.id} className="flex items-center gap-2 px-4 py-2">
                <Link to={`/connections/${c.id}`} className="min-w-0 flex-1 py-1">
                  <span className="block truncate text-sm font-medium">{c.display_name}</span>
                  <ConnectionTagChips data={data} id={c.id} />
                  <span className="block truncate text-xs text-stone-500">
                    {[c.source, last ? `${daysBetween(last, today)}d since activity` : 'No activity yet'].filter(Boolean).join(' · ')}
                  </span>
                </Link>
                <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => onMove(c)} aria-label={`Move ${c.display_name}`}>
                  Move ›
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </details>
  )
}

export function PipelinePage() {
  const { data, lookups } = useDataset()
  const quickAdd = useQuickAdd()
  const isMobile = useIsMobile()
  const [params, setParams] = useSearchParams()
  const rawView = params.get('view')
  // Phones default to stacked stage groups; dragging is never required to move a card.
  const view: View = rawView === 'board' || rawView === 'list' ? rawView : isMobile ? 'list' : 'board'
  const showClosed = params.get('closed') === '1'
  const tagFilter = readTagFilter(params)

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

  const stages = useMemo(() => [...data.stages].sort((a, b) => a.position - b.position), [data.stages])
  const byStage = useMemo(() => {
    const map = new Map<string, Connection[]>()
    for (const c of data.connections) {
      if (c.archived_at || !matchesTags(data, c.id, tagFilter.ids, tagFilter.mode)) continue
      map.set(c.stage_id, [...(map.get(c.stage_id) ?? []), c])
    }
    for (const list of map.values()) list.sort((a, b) => a.display_name.localeCompare(b.display_name))
    return map
  }, [data, tagFilter.ids, tagFilter.mode])
  // Hidden stages stay visible while connections are still in them, so nobody disappears from the board.
  const visibleStages = stages
    .filter((s) => showClosed || s.kind === 'active')
    .filter((s) => !s.hidden || (byStage.get(s.id)?.length ?? 0) > 0)

  function dropOn(connectionId: string, stage: Stage) {
    const connection = lookups.connectionById.get(connectionId)
    if (connection && connection.stage_id !== stage.id) quickAdd({ kind: 'stage', connection, stageId: stage.id })
  }
  const move = (connection: Connection) => quickAdd({ kind: 'stage', connection })
  const closedCount = stages.filter((s) => s.kind === 'closed').reduce((n, s) => n + (byStage.get(s.id)?.length ?? 0), 0)
  const activeCount = stages.filter((s) => s.kind === 'active').reduce((n, s) => n + (byStage.get(s.id)?.length ?? 0), 0)

  return (
    <>
      <PageHeader
        title="Pipeline"
        back={{ to: '/connections', label: 'Connections' }}
        actions={
          <Segmented
            label="View"
            value={view}
            onChange={(next) => setParam('view', next)}
            options={[
              { value: 'list', label: 'List' },
              { value: 'board', label: 'Board' },
            ]}
          />
        }
      />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <TagFilter data={data} ids={tagFilter.ids} mode={tagFilter.mode} onChange={(ids, mode) => setParams((p) => writeTagFilter(p, ids, mode), { replace: true })} />
        <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-medium text-brand-800">{activeCount} active</span>
        <button className="min-h-9 font-medium text-brand-700 hover:underline" onClick={() => setParam('closed', showClosed ? '' : '1')} aria-pressed={showClosed}>
          {showClosed ? 'Hide' : 'Show'} closed ({closedCount})
        </button>
      </div>
      <p className="mb-3 hidden text-sm text-stone-500 md:block">Drag a card or use Move to change stage. Each move is recorded with an optional reason. Archived connections are hidden.</p>

      {view === 'board' ? (
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 max-[359px]:-mx-3 max-[359px]:px-3 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
          {visibleStages.map((stage) => (
            <Column key={stage.id} stage={stage} connections={byStage.get(stage.id) ?? []} onDropConnection={dropOn} onMove={move} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {visibleStages.map((stage) => (
            <StageGroup key={stage.id} stage={stage} connections={byStage.get(stage.id) ?? []} onMove={move} />
          ))}
        </div>
      )}
    </>
  )
}
