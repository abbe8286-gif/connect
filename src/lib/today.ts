import { computeKpis, dateDay, taskBucket } from './analytics'
import { addDays, inRange, localDate, presetRange } from './period'
import type { Dataset } from './types'

/** Today's plans and monthly spending never follow a historical KPI/Progress filter. */
export function todayOverview(data: Dataset, now: string) {
  const tz = data.profile.timezone
  const today = localDate(now, tz)
  const range = presetRange('this-month', today)
  const kpis = computeKpis({ data, today, now, range })
  const days = Array.from({ length: 7 }, (_, index) => addDays(today, index))
  const plans = data.dates
    .filter((date) => date.status === 'planned' && date.starts_at > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const week = plans.filter((date) => days.includes(dateDay(date, tz)))
  const tasks = data.tasks
    .filter((task) => !task.completed_at)
    .sort((a, b) => (a.due_at ?? '9').localeCompare(b.due_at ?? '9'))
    .map((task) => ({ task, bucket: taskBucket(task, now, tz) }))
  const activities = data.activities
    .filter((activity) => activity.occurred_at <= now)
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
  const activityCount = activities.filter((activity) => inRange(localDate(activity.occurred_at, tz), range)).length
  return { today, kpis, days, next: plans[0], week, tasks, recent: activities.slice(0, 2), activityCount }
}

export type TodayOverview = ReturnType<typeof todayOverview>
