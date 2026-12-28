import {
  Archive,
  ArchiveRestore,
  CalendarPlus,
  ListPlus,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Receipt,
  Shuffle,
  Trash2,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { STATUS_COLORS } from '../components/CalendarView'
import { useQuickAdd, type QuickAddRequest } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { ConnectionTagChips, TagEditor } from '../components/Tags'
import { Avatar, Badge, Button, Card, CardTitle, EmptyState, ErrorMessage, FormActions, ListRow, Modal, PageHeader, StatCard } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { dateDay, lastActivityDay, taskBucket } from '../lib/analytics'
import { cn } from '../lib/cn'
import { errorMessage, NA } from '../lib/format'
import { formatMoney, sumMinor, toMinor } from '../lib/money'
import { daysBetween, firstOfMonth, formatDateTime, formatDay, todayIn } from '../lib/period'
import { ACTIVITY_TYPES, type Connection } from '../lib/types'

const INACTIVE_AFTER_DAYS = 30

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'dates', label: 'Dates' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'activities', label: 'Activities' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'history', label: 'History' },
] as const

type TabId = (typeof TABS)[number]['id']

function DeleteConnection({ connection, onClose }: { connection: Connection; onClose: () => void }) {
  const { data, mutate } = useDataset()
  const navigate = useNavigate()
  const [deleteExpenses, setDeleteExpenses] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const expenses = data.expenses.filter((e) => e.connection_id === connection.id)
  const dates = data.dates.filter((d) => d.connection_id === connection.id)
  const activities = data.activities.filter((a) => a.connection_id === connection.id)
  const tasks = data.tasks.filter((t) => t.connection_id === connection.id)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await mutate(async (store) => {
        if (deleteExpenses) for (const e of expenses) await store.remove('expenses', e.id)
        await store.remove('connections', connection.id)
      })
      navigate('/connections', { replace: true })
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        This permanently deletes <strong>{connection.display_name}</strong> with {dates.length} date{dates.length === 1 ? '' : 's'},{' '}
        {activities.length} activit{activities.length === 1 ? 'y' : 'ies'}, {tasks.length} task{tasks.length === 1 ? '' : 's'}, the stage
        history and any budgets for this connection. Consider archiving instead. Earlier backups still contain the data.
      </p>
      {expenses.length > 0 && (
        <label className="flex items-start gap-2 rounded-xl border border-stone-200 p-3">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={deleteExpenses} onChange={(e) => setDeleteExpenses(e.target.checked)} />
          <span>
            Also delete the {expenses.length} linked expense{expenses.length === 1 ? '' : 's'}. If unchecked they are kept as general expenses so
            your monthly totals stay accurate.
          </span>
        </label>
      )}
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => void confirm()}>
          Delete permanently
        </Button>
      </FormActions>
    </div>
  )
}

interface TimelineItem {
  id: string
  at: string
  kind: 'activity' | 'date' | 'expense' | 'stage'
  title: ReactNode
  detail?: ReactNode
  color?: string
  edit?: QuickAddRequest
}

function Timeline({ items, timeZone }: { items: TimelineItem[]; timeZone: string }) {
  const quickAdd = useQuickAdd()
  if (items.length === 0) return <p className="text-sm text-stone-500">Nothing recorded yet.</p>
  return (
    <ol className="relative flex flex-col gap-3 border-l border-stone-200 pl-4">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="text-sm">
          <span aria-hidden className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white" style={{ backgroundColor: item.color }} />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium">{item.title}</p>
              <p className="text-xs text-stone-500">
                {item.kind === 'expense' ? formatDay(item.at.slice(0, 10)) : formatDateTime(item.at, timeZone)}
                {item.detail ? <span className="break-words"> · {item.detail}</span> : null}
              </p>
            </div>
            {item.edit && (
              <Button variant="ghost" size="sm" onClick={() => quickAdd(item.edit!)}>
                Edit
              </Button>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function ConnectionDetailPage() {
  const { id } = useParams()
  const { data, lookups, photoUrls, mutate } = useDataset()
  const quickAdd = useQuickAdd()
  const [params, setParams] = useSearchParams()
  const [editingTags, setEditingTags] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const connection = id ? lookups.connectionById.get(id) : undefined
  const tab: TabId = TABS.find((t) => t.id === params.get('tab'))?.id ?? 'overview'

  if (!connection) {
    return (
      <>
        <PageHeader title="Connection profile" back={{ to: '/connections', label: 'Connections' }} />
        <EmptyState title="This connection is not available">It may have been deleted, or the link is from another account.</EmptyState>
      </>
    )
  }

  const tz = data.profile.timezone
  const currency = data.profile.base_currency
  const money = (minor: number) => formatMoney(minor, currency)
  const now = new Date().toISOString()
  const today = todayIn(tz)
  const stage = lookups.stageById.get(connection.stage_id)
  const dates = data.dates.filter((d) => d.connection_id === connection.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at))
  const expenses = data.expenses.filter((e) => e.connection_id === connection.id).sort((a, b) => b.spent_on.localeCompare(a.spent_on))
  const activities = data.activities.filter((a) => a.connection_id === connection.id).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
  const history = data.stageEvents.filter((e) => e.connection_id === connection.id)
  const tasks = data.tasks
    .filter((t) => t.connection_id === connection.id)
    .map((task) => ({ task, bucket: taskBucket(task, now, tz) }))
    .sort((a, b) => Number(a.bucket === 'completed') - Number(b.bucket === 'completed') || (a.task.due_at ?? '9').localeCompare(b.task.due_at ?? '9'))
  const openTasks = tasks.filter((t) => t.bucket !== 'completed')

  const completed = dates.filter((d) => d.status === 'completed' && dateDay(d, tz) <= today)
  const completedIds = new Set(completed.map((d) => d.id))
  const linkedMinor = sumMinor(
    expenses.filter((e) => e.date_id && completedIds.has(e.date_id)),
    (e) => e.base_amount,
  )
  const totalMinor = sumMinor(expenses, (e) => e.base_amount)
  const lastActivity = lastActivityDay(data, connection.id, today)
  const inactiveDays = daysBetween(lastActivity ?? connection.first_contact_on, today)
  const isActiveStage = stage?.kind === 'active' && connection.archived_at === null
  const nextDate = [...dates].filter((d) => d.status === 'planned' && d.starts_at > now).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0]
  const monthBudget = data.budgets.find((b) => b.connection_id === connection.id && b.month === firstOfMonth(today))
  const monthSpent = sumMinor(
    expenses.filter((e) => e.spent_on.slice(0, 7) === today.slice(0, 7)),
    (e) => e.base_amount,
  )
  const typeLabel = new Map(ACTIVITY_TYPES.map((t) => [t.value, t.label]))
  const latestInteraction = [
    ...activities.map((a) => ({ at: a.occurred_at, label: `${typeLabel.get(a.type) ?? a.type}${a.notes ? ` · ${a.notes}` : ''}` })),
    ...completed.map((d) => ({ at: d.starts_at, label: `Completed date${d.venue ? ` · ${d.venue}` : ''}` })),
  ]
    .filter((x) => x.at <= now)
    .sort((a, b) => b.at.localeCompare(a.at))[0]

  const timeline: TimelineItem[] = [
    ...activities.map((a) => ({
      id: a.id,
      at: a.occurred_at,
      kind: 'activity' as const,
      title: typeLabel.get(a.type) ?? a.type,
      detail: a.notes,
      color: '#337c76',
      edit: { kind: 'activity' as const, activity: a },
    })),
    ...dates.map((d) => ({
      id: d.id,
      at: d.starts_at,
      kind: 'date' as const,
      title: `Date · ${d.status}${d.venue ? ` · ${d.venue}` : ''}`,
      detail: [d.outcome, d.notes].filter(Boolean).join(' — ') || undefined,
      color: '#6851a1',
      edit: { kind: 'date' as const, date: d },
    })),
    ...expenses.map((e) => ({
      id: e.id,
      at: `${e.spent_on}T12:00:00Z`,
      kind: 'expense' as const,
      title: `Expense · ${money(toMinor(e.base_amount))}`,
      detail: [lookups.categoryById.get(e.category_id)?.label, e.description].filter(Boolean).join(' · '),
      color: '#a65a14',
      edit: { kind: 'expense' as const, expense: e },
    })),
    ...history.map((h) => ({
      id: h.id,
      at: h.changed_at,
      kind: 'stage' as const,
      title: `Stage → ${lookups.stageById.get(h.to_stage_id)?.name ?? 'Unknown'}`,
      detail: [h.from_stage_id ? `from ${lookups.stageById.get(h.from_stage_id)?.name ?? '?'}` : 'first stage', h.reason && `“${h.reason}”`]
        .filter(Boolean)
        .join(' · '),
      color: lookups.stageById.get(h.to_stage_id)?.color ?? '#a8a29e',
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))

  function setTab(next: TabId) {
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next === 'overview') updated.delete('tab')
        else updated.set('tab', next)
        return updated
      },
      { replace: true },
    )
  }

  function runMore(action: () => void) {
    setMoreOpen(false)
    action()
  }

  async function toggleArchive() {
    setError(null)
    setMoreOpen(false)
    try {
      await mutate((store) => store.update('connections', connection!.id, { archived_at: connection!.archived_at ? null : new Date().toISOString() }))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  const counts: Partial<Record<TabId, number>> = {
    dates: dates.length,
    expenses: expenses.length,
    activities: activities.length,
    tasks: openTasks.length,
  }

  return (
    <>
      <PageHeader
        title="Connection profile"
        back={{ to: '/connections', label: 'Connections' }}
        actions={
          <Button variant="secondary" onClick={() => setMoreOpen(true)} aria-label="More actions">
            More <MoreHorizontal className="h-4 w-4" />
          </Button>
        }
      />

      <Card className="mb-3 flex flex-col items-center gap-2 py-5 text-center md:flex-row md:items-center md:gap-4 md:py-4 md:text-left">
        <Avatar name={connection.display_name} src={connection.photo_path ? photoUrls[connection.photo_path] : null} size="xl" />
        <div className="min-w-0">
          <h2 className="break-words text-2xl font-semibold tracking-tight">{connection.display_name}</h2>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2 md:justify-start">
            {stage && <Badge color={stage.color}>{stage.name}</Badge>}
            {connection.archived_at && <Badge>Archived</Badge>}
            {isActiveStage && inactiveDays >= INACTIVE_AFTER_DAYS && <Badge color="#a65a14">Inactive {inactiveDays} days</Badge>}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 md:justify-start">
            <ConnectionTagChips data={data} id={connection.id} />
            <Button size="sm" variant="ghost" onClick={() => setEditingTags(true)}>Edit tags</Button>
          </div>
          <p className="mt-1 text-sm text-stone-500">
            {[connection.source, connection.city, `First contact ${formatDay(connection.first_contact_on)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
      </Card>
      <ErrorMessage message={error} />
      {editingTags && <TagEditor connectionIds={[connection.id]} onClose={() => setEditingTags(false)} />}

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Completed dates" value={completed.length} />
        <StatCard label="Total spent" value={money(totalMinor)} detail="Actual, all linked expenses" />
        {monthBudget ? (
          <StatCard
            label="Budget left this month"
            value={money(toMinor(monthBudget.limit_amount) - monthSpent)}
            tone={monthSpent > toMinor(monthBudget.limit_amount) ? 'warning' : undefined}
            detail={monthSpent > toMinor(monthBudget.limit_amount) ? 'Over this connection’s budget' : `of ${money(toMinor(monthBudget.limit_amount))}`}
          />
        ) : (
          <div className="max-md:hidden">
            <StatCard
              label="Avg per completed date"
              value={completed.length ? money(Math.round(linkedMinor / completed.length)) : NA}
              detail="Date-linked expenses only"
            />
          </div>
        )}
        <div className="max-md:hidden">
          <StatCard label="Last activity" value={lastActivity ? formatDay(lastActivity) : '—'} detail="Activities and completed dates" />
        </div>
      </div>

      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 max-[359px]:-mx-3 max-[359px]:px-3 md:mx-0 md:flex-wrap md:px-0">
        <Button onClick={() => quickAdd({ kind: 'stage', connection })}>
          <Shuffle className="h-4 w-4" /> Change stage
        </Button>
        <Button variant="secondary" onClick={() => quickAdd({ kind: 'date', connectionId: connection.id })}>
          <CalendarPlus className="h-4 w-4" /> Plan date
        </Button>
        <Button variant="secondary" onClick={() => quickAdd({ kind: 'expense', connectionId: connection.id })}>
          <Receipt className="h-4 w-4" /> Log expense
        </Button>
        <Button variant="secondary" onClick={() => quickAdd({ kind: 'activity', connectionId: connection.id })}>
          <MessageSquarePlus className="h-4 w-4" /> Log activity
        </Button>
      </div>

      <div role="tablist" aria-label="Profile sections" className="no-scrollbar -mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 px-4 max-[359px]:-mx-3 max-[359px]:px-3 md:mx-0 md:px-0">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="profile-panel"
            onClick={() => setTab(t.id)}
            className={cn(
              '-mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium',
              tab === t.id ? 'border-brand-600 text-brand-800' : 'border-transparent text-stone-500 hover:text-stone-800',
            )}
          >
            {t.label}
            {counts[t.id] ? <span className="ml-1 text-xs text-stone-400">{counts[t.id]}</span> : null}
          </button>
        ))}
      </div>

      <div id="profile-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && (
          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardTitle>Next date</CardTitle>
              {nextDate ? (
                <button className="w-full text-left" onClick={() => quickAdd({ kind: 'date', date: nextDate })}>
                  <p className="font-medium">{nextDate.venue ?? 'Date'}</p>
                  <p className="text-sm text-stone-500">{formatDateTime(nextDate.starts_at, tz)}</p>
                  {nextDate.planned_cost !== null && <p className="text-xs text-stone-500">Planned ~{money(toMinor(nextDate.planned_cost))} (estimate)</p>}
                </button>
              ) : (
                <p className="text-sm text-stone-500">None planned.</p>
              )}
            </Card>
            <Card>
              <CardTitle>Most recent interaction</CardTitle>
              {latestInteraction ? (
                <>
                  <p className="text-sm font-medium">{latestInteraction.label}</p>
                  <p className="text-xs text-stone-500">{formatDateTime(latestInteraction.at, tz)}</p>
                </>
              ) : (
                <p className="text-sm text-stone-500">No interactions logged yet.</p>
              )}
            </Card>
            <Card>
              <CardTitle aside={<button className="min-h-9 text-xs font-medium text-brand-700" onClick={() => setTab('tasks')}>All tasks ›</button>}>Upcoming tasks</CardTitle>
              {openTasks.length === 0 ? (
                <p className="text-sm text-stone-500">No open tasks.</p>
              ) : (
                <ul className="-mx-3 divide-y divide-stone-100">
                  {openTasks.slice(0, 3).map(({ task, bucket }) => (
                    <TaskRow key={task.id} task={task} bucket={bucket} onError={setError} compact />
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardTitle aside={<span className="text-xs text-stone-500">Private</span>}>Notes</CardTitle>
              {connection.goals || connection.notes ? (
                <>
                  {connection.goals && (
                    <p className="mb-2 text-sm">
                      <span className="font-medium">Goals:</span> {connection.goals}
                    </p>
                  )}
                  {connection.notes && <p className="whitespace-pre-wrap break-words text-sm text-stone-700">{connection.notes}</p>}
                </>
              ) : (
                <p className="text-sm text-stone-500">No notes.</p>
              )}
            </Card>
          </div>
        )}

        {tab === 'dates' && (
          <Card>
            <CardTitle aside={<Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'date', connectionId: connection.id })}>+ Plan date</Button>}>Dates</CardTitle>
            {dates.length === 0 ? (
              <p className="text-sm text-stone-500">No dates yet.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {dates.map((d) => {
                  const spent = sumMinor(
                    expenses.filter((e) => e.date_id === d.id),
                    (e) => e.base_amount,
                  )
                  return (
                    <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{formatDateTime(d.starts_at, tz)}</span>
                        <span className="block truncate text-xs text-stone-500">{[d.venue, d.outcome].filter(Boolean).join(' · ') || '—'}</span>
                      </span>
                      <Badge color={STATUS_COLORS[d.status]}>{d.status}</Badge>
                      <span className="w-full text-xs tabular-nums text-stone-500 sm:w-auto">
                        {d.status === 'planned'
                          ? d.planned_cost !== null
                            ? `Planned ~${money(toMinor(d.planned_cost))}`
                            : 'No estimate'
                          : `Actual ${money(spent)}`}
                      </span>
                      <span className="flex">
                        {d.status === 'completed' && (
                          <Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'expense', dateId: d.id })}>
                            + Expense
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'date', date: d })}>
                          Edit
                        </Button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        )}

        {tab === 'expenses' && (
          <Card>
            <CardTitle aside={<span className="text-sm font-semibold tabular-nums">{money(totalMinor)}</span>}>Expenses</CardTitle>
            {expenses.length === 0 ? (
              <p className="text-sm text-stone-500">No expenses linked.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {expenses.map((e) => (
                  <li key={e.id}>
                    <button className="flex min-h-14 w-full items-center gap-3 py-2 text-left text-sm" onClick={() => quickAdd({ kind: 'expense', expense: e })}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{e.description || lookups.categoryById.get(e.category_id)?.label}</span>
                        <span className="block truncate text-xs text-stone-500">
                          {formatDay(e.spent_on)} · {lookups.categoryById.get(e.category_id)?.label} · {e.date_id ? 'Date-linked' : 'Connection'}
                        </span>
                      </span>
                      <span className="text-right tabular-nums">
                        <span className="block font-medium">{money(toMinor(e.base_amount))}</span>
                        {e.currency !== currency && <span className="block text-xs text-stone-500">{formatMoney(toMinor(e.amount), e.currency)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="secondary" className="mt-3 w-full md:w-auto" onClick={() => quickAdd({ kind: 'expense', connectionId: connection.id })}>
              <Receipt className="h-4 w-4" /> Log expense
            </Button>
          </Card>
        )}

        {tab === 'activities' && (
          <Card>
            <CardTitle aside={<Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'activity', connectionId: connection.id })}>+ Log activity</Button>}>Activities</CardTitle>
            <Timeline items={timeline.filter((t) => t.kind === 'activity')} timeZone={tz} />
          </Card>
        )}

        {tab === 'tasks' && (
          <Card>
            <CardTitle aside={<Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'task', connectionId: connection.id })}>+ Task</Button>}>Tasks</CardTitle>
            {tasks.length === 0 ? (
              <p className="text-sm text-stone-500">No tasks.</p>
            ) : (
              <ul className="-mx-3 divide-y divide-stone-100">
                {tasks.map(({ task, bucket }) => (
                  <TaskRow key={task.id} task={task} bucket={bucket} onError={setError} />
                ))}
              </ul>
            )}
          </Card>
        )}

        {tab === 'history' && (
          <Card>
            <CardTitle aside={<span className="text-xs text-stone-500">{timeline.length} entries</span>}>Full history</CardTitle>
            <Timeline items={timeline} timeZone={tz} />
          </Card>
        )}
      </div>

      <Modal title="More actions" open={moreOpen} onClose={() => setMoreOpen(false)}>
        <ul className="flex flex-col gap-2 pb-1">
          <li>
            <ListRow icon={<ListPlus className="h-5 w-5" />} title="Add task" onClick={() => runMore(() => quickAdd({ kind: 'task', connectionId: connection.id }))} />
          </li>
          <li>
            <ListRow icon={<Pencil className="h-5 w-5" />} title="Edit details" subtitle="Name, source, notes" onClick={() => runMore(() => quickAdd({ kind: 'connection', connection }))} />
          </li>
          <li>
            <ListRow
              icon={connection.archived_at ? <ArchiveRestore className="h-5 w-5" /> : <Archive className="h-5 w-5" />}
              title={connection.archived_at ? 'Restore from archive' : 'Archive'}
              subtitle={connection.archived_at ? 'Show in pipeline and active counts again' : 'Hide from pipeline; keep all history'}
              onClick={() => void toggleArchive()}
            />
          </li>
          <li>
            <ListRow
              icon={<Trash2 className="h-5 w-5 text-danger" />}
              title={<span className="text-danger">Delete permanently</span>}
              subtitle="Asks for confirmation"
              onClick={() => runMore(() => setDeleting(true))}
            />
          </li>
        </ul>
      </Modal>

      <Modal title="Delete connection" open={deleting} onClose={() => setDeleting(false)}>
        <DeleteConnection connection={connection} onClose={() => setDeleting(false)} />
      </Modal>
    </>
  )
}

