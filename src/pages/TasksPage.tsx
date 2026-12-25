import { ListPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { EmptyState, ErrorMessage, PageHeader, Select, Button } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { useIsMobile } from '../lib/useMediaQuery'
import { taskBucket, type TaskBucket } from '../lib/analytics'
import { cn } from '../lib/cn'
import { TASK_PRIORITIES, type TaskPriority } from '../lib/types'

type View = 'today' | 'upcoming' | 'overdue' | 'someday' | 'completed' | 'all'

const VIEWS: { value: View; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'someday', label: 'No due date' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
]

const PRIORITY_ORDER: Record<TaskPriority, number> = { high: 0, normal: 1, low: 2 }

export function TasksPage() {
  const isMobile = useIsMobile()
  const { data } = useDataset()
  const quickAdd = useQuickAdd()
  const [params, setParams] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const view = VIEWS.find((v) => v.value === params.get('view'))?.value ?? 'today'
  const connectionFilter = params.get('connection') ?? ''
  const priorityFilter = TASK_PRIORITIES.find((p) => p === params.get('priority')) ?? ''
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

  const withBuckets = useMemo(() => data.tasks.map((task) => ({ task, bucket: taskBucket(task, now, tz) })), [data.tasks, now, tz])
  const counts = useMemo(() => {
    const result: Record<TaskBucket, number> = { overdue: 0, today: 0, upcoming: 0, someday: 0, completed: 0 }
    for (const { bucket } of withBuckets) result[bucket]++
    return result
  }, [withBuckets])

  const rows = withBuckets
    .filter(({ bucket }) => view === 'all' || bucket === view)
    .filter(({ task }) => !connectionFilter || task.connection_id === connectionFilter)
    .filter(({ task }) => !priorityFilter || task.priority === priorityFilter)
    .sort((a, b) => {
      if (view === 'completed') return (b.task.completed_at ?? '').localeCompare(a.task.completed_at ?? '')
      return (a.task.due_at ?? '9999').localeCompare(b.task.due_at ?? '9999') || PRIORITY_ORDER[a.task.priority] - PRIORITY_ORDER[b.task.priority]
    })

  return (
    <>
      <PageHeader
        title="Tasks"
        back={isMobile ? { to: '/more', label: 'More' } : undefined}
        description="In-app reminders only; nothing is sent to anyone."
        actions={
          <Button onClick={() => quickAdd({ kind: 'task', connectionId: connectionFilter || undefined })}>
            <ListPlus className="h-4 w-4" /> New task
          </Button>
        }
      />
      <div role="tablist" aria-label="Task views" className="no-scrollbar mb-3 flex gap-1 overflow-x-auto">
        {VIEWS.map((v) => {
          const count = v.value === 'all' ? data.tasks.length : counts[v.value]
          return (
            <button
              key={v.value}
              role="tab"
              aria-selected={view === v.value}
              onClick={() => setParam('view', v.value)}
              className={cn(
                'min-h-11 shrink-0 rounded-lg px-3 text-sm',
                view === v.value ? 'bg-stone-800 text-white' : 'text-stone-600 hover:bg-stone-100',
                v.value === 'overdue' && count > 0 && view !== v.value && 'text-amber-700',
              )}
            >
              {v.label} <span className="tabular-nums opacity-70">{count}</span>
            </button>
          )
        })}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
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
        <Select aria-label="Priority" value={priorityFilter} onChange={(e) => setParam('priority', e.target.value)} className="w-auto">
          <option value="">Any priority</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p[0]!.toUpperCase() + p.slice(1)}
            </option>
          ))}
        </Select>
      </div>
      <ErrorMessage message={error} />
      {rows.length === 0 ? (
        <EmptyState title={view === 'today' ? 'Nothing due today' : 'No tasks in this view'}>
          {view === 'today' && counts.overdue > 0 && (
            <Link to="/tasks?view=overdue" className="text-brand-700 underline">
              {counts.overdue} overdue task{counts.overdue === 1 ? '' : 's'}
            </Link>
          )}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
          {rows.map(({ task, bucket }) => (
            <TaskRow key={task.id} task={task} bucket={bucket} onError={setError} />
          ))}
        </ul>
      )}
    </>
  )
}
