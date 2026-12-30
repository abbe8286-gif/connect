import { dateDay, lastActivityDay, taskBucket } from './analytics'
import { daysBetween, todayIn } from './period'
import { ACTIVITY_TYPES, type Connection, type Dataset, type DateRecord, type Stage } from './types'

const INACTIVE_AFTER_DAYS = 30
export const activityLabels = new Map(ACTIVITY_TYPES.map((type) => [type.value, type.label]))

export function inactiveDaysFor(connection: Connection, stage: Stage | undefined, lastActivity: string | null, today: string) {
  if (stage?.kind !== 'active' || connection.archived_at !== null) return null
  const days = daysBetween(lastActivity ?? connection.first_contact_on, today)
  return days >= INACTIVE_AFTER_DAYS ? days : null
}

export function nextPlannedDate(dates: DateRecord[], connectionId: string, now: string) {
  let next: DateRecord | undefined
  for (const date of dates) {
    if (date.connection_id !== connectionId || date.status !== 'planned' || date.starts_at <= now) continue
    if (!next || date.starts_at < next.starts_at) next = date
  }
  return next
}

/** Keep the quick profile and the full profile on the same local day and interaction rules. */
export function connectionProfile(data: Dataset, connection: Connection, clock = new Date()) {
  const tz = data.profile.timezone
  const now = clock.toISOString()
  const today = todayIn(tz, clock)
  const dates = data.dates.filter((d) => d.connection_id === connection.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at))
  const completed = dates.filter((d) => d.status === 'completed' && dateDay(d, tz) <= today)
  const activities = data.activities.filter((a) => a.connection_id === connection.id).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
  const tasks = data.tasks
    .filter((t) => t.connection_id === connection.id)
    .map((task) => ({ task, bucket: taskBucket(task, now, tz) }))
    .sort((a, b) => Number(a.bucket === 'completed') - Number(b.bucket === 'completed') || (a.task.due_at ?? '9').localeCompare(b.task.due_at ?? '9'))
  const latestInteraction = [
    ...activities.map((a) => ({ at: a.occurred_at, label: `${activityLabels.get(a.type) ?? a.type}${a.notes ? ` · ${a.notes}` : ''}` })),
    ...completed.map((d) => ({ at: d.starts_at, label: `Completed date${d.venue ? ` · ${d.venue}` : ''}` })),
  ]
    .filter((item) => item.at <= now)
    .sort((a, b) => b.at.localeCompare(a.at))[0]

  return {
    connection,
    today,
    dates,
    completed,
    activities,
    tasks,
    openTasks: tasks.filter(({ bucket }) => bucket !== 'completed'),
    nextDate: nextPlannedDate(dates, connection.id, now),
    lastActivity: lastActivityDay(data, connection.id, today),
    latestInteraction,
  }
}

export type ConnectionProfile = ReturnType<typeof connectionProfile>
