import { Link } from 'react-router'
import { useDataset } from '../data/DataProvider'
import type { TaskBucket } from '../lib/analytics'
import { cn } from '../lib/cn'
import { errorMessage } from '../lib/format'
import { formatDateTime } from '../lib/period'
import type { Task } from '../lib/types'
import { useQuickAdd } from './QuickAdd'
import { Badge, Button } from './ui'

export function TaskRow({ task, bucket, onError, compact = false }: { task: Task; bucket: TaskBucket; onError: (message: string | null) => void; compact?: boolean }) {
  const { data, lookups, mutate } = useDataset()
  const quickAdd = useQuickAdd()
  const connection = task.connection_id ? lookups.connectionById.get(task.connection_id) : undefined
  const done = task.completed_at !== null

  async function run(write: Parameters<typeof mutate>[0]) {
    onError(null)
    try {
      await mutate(write)
    } catch (e) {
      onError(errorMessage(e))
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
      <label className="-my-3 -ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input
          type="checkbox"
          className="h-5 w-5 cursor-pointer accent-brand-600"
          checked={done}
          aria-label={done ? `Reopen "${task.title}"` : `Complete "${task.title}"`}
          onChange={() => void run((store) => store.update('tasks', task.id, { completed_at: done ? null : new Date().toISOString() }))}
        />
      </label>
      <span className={cn('font-medium', done && 'text-stone-400 line-through')}>{task.title}</span>
      {task.priority === 'high' && !done && <Badge color="#dc2626">High</Badge>}
      {connection && (
        <Link to={`/connections/${connection.id}`} className="-my-2.5 py-2.5 text-stone-500 hover:underline">
          {connection.display_name}
        </Link>
      )}
      <span className="ml-auto flex items-center gap-1">
        {task.due_at && (
          <span className={cn('text-xs tabular-nums', bucket === 'overdue' ? 'font-semibold text-amber-700' : 'text-stone-500')}>
            {bucket === 'overdue' ? 'Overdue · ' : ''}
            {formatDateTime(task.due_at, data.profile.timezone)}
          </span>
        )}
        {!compact && (
          <>
            <Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'task', task })}>
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-red-700"
              onClick={() => window.confirm('Delete this task?') && void run((store) => store.remove('tasks', task.id))}
            >
              Delete
            </Button>
          </>
        )}
      </span>
    </li>
  )
}
