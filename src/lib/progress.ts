import { cohortIn, completedDaysByConnection, computeKpis, dateDay, type AnalyticsContext, type Kpis } from './analytics'
import { addDays, daysBetween, firstOfMonth, formatMonth, inRange, localDate, monthsBetween, type DateRange } from './period'

function emptyPeriod(start: string) {
  return {
    start,
    newConnections: 0,
    completedDates: 0,
    firstDates: 0,
    repeatDates: 0,
    daysToFirst: 0,
    completed: 0,
    open: 0,
    entries: new Map<string, number>(),
  }
}

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** First contacts define the cohorts; completed dates, due dates and stage entries use their own local days. */
export function progressSeries({ data, range, today }: AnalyticsContext) {
  const timezone = data.profile.timezone
  const span = daysBetween(range.from, range.to) + 1
  const step = span <= 14 ? 1 : span <= 56 ? 7 : null
  const periods = new Map<string, ReturnType<typeof emptyPeriod>>()
  const period = (day: string) => {
    const start = step ? addDays(day, -(daysBetween(range.from, day) % step)) : firstOfMonth(day)
    let point = periods.get(start)
    if (!point) {
      point = emptyPeriod(start)
      periods.set(start, point)
    }
    return point
  }

  // As in computeKpis, a January contact who first dates in March belongs to January's rate.
  const dates = completedDaysByConnection(data, today)
  for (const connection of cohortIn(data, range)) {
    const point = period(connection.first_contact_on)
    point.newConnections++
    const days = dates.get(connection.id)
    if (!days?.length) continue
    point.firstDates++
    if (days.length >= 2) point.repeatDates++
    point.daysToFirst += Math.max(0, daysBetween(connection.first_contact_on, days[0]!))
  }
  for (const date of data.dates) {
    if (date.status !== 'completed') continue
    const day = dateDay(date, timezone)
    if (inRange(day, range)) period(day).completedDates++
  }
  for (const task of data.tasks) {
    if (!task.due_at) continue
    const day = localDate(task.due_at, timezone)
    if (inRange(day, range)) period(day)[task.completed_at ? 'completed' : 'open']++
  }
  for (const event of data.stageEvents) {
    const day = localDate(event.changed_at, timezone)
    if (day > today || !inRange(day, range)) continue
    const { entries } = period(day)
    entries.set(event.to_stage_id, (entries.get(event.to_stage_id) ?? 0) + 1)
  }

  // Keep empty periods as gaps for ratios and zeros for counts. Bound All time by actual records.
  const starts = [...periods.keys()].sort()
  if (starts.length) {
    const from = span > 730 ? starts[0]! : range.from
    const through = range.to < today ? range.to : today
    const end = starts.at(-1)! > through ? starts.at(-1)! : through
    if (step) {
      for (let day = from; day <= end; day = addDays(day, step)) period(day)
    } else {
      for (const month of monthsBetween(from, end)) period(`${month}-01`)
    }
  }

  const duePoints = [...periods.values()].sort((a, b) => a.start.localeCompare(b.start)).map((point) => ({
    ...point,
    label: step ? shortDay.format(new Date(`${point.start}T00:00:00Z`)) : formatMonth(point.start),
    firstDateRate: point.newConnections ? point.firstDates / point.newConnections : null,
    repeatDatingRate: point.firstDates ? point.repeatDates / point.firstDates : null,
    avgDaysToFirstDate: point.firstDates ? point.daysToFirst / point.firstDates : null,
  }))
  // Future due dates belong on the follow-up chart, not as zero-activity months on past trends.
  const points = duePoints.filter((p) => p.start <= today)
  const stages = [...data.stages]
    .filter((stage) => points.some((p) => p.entries.has(stage.id)))
    .sort((a, b) => a.position - b.position)
  return { points, duePoints, stages, weekly: step === 7 }
}

export type ProgressPoint = ReturnType<typeof progressSeries>['points'][number]

/** Compare adjacent equal-length windows of complete local days, never future dates or All time. */
export function comparisonPeriods(range: DateRange, today: string) {
  const to = range.to < today ? range.to : addDays(today, -1)
  if (range.from > to || range.from <= '1900-01-01') return null
  const days = daysBetween(range.from, to) + 1
  const previous = { from: addDays(range.from, -days), to: addDays(range.from, -1) }
  if (previous.from < '1900-01-01') return null
  return { current: { from: range.from, to }, previous }
}

function hasActivity(kpis: Kpis) {
  return kpis.newConnections > 0 || kpis.completedDates > 0 || kpis.totalSpentMinor > 0
}

/** Absolute changes work with a zero baseline. Don't infer a trend when an entire window lacks records. */
export function progressComparison(context: AnalyticsContext) {
  const periods = comparisonPeriods(context.range, context.today)
  if (!periods) return null
  const previous = computeKpis({ ...context, range: periods.previous })
  const current = computeKpis({ ...context, range: periods.current })
  if (!hasActivity(previous) || !hasActivity(current)) return null
  return {
    ...periods,
    baseline: previous,
    newConnections: current.newConnections - previous.newConnections,
    completedDates: current.completedDates - previous.completedDates,
    spentMinor: current.totalSpentMinor - previous.totalSpentMinor,
  }
}
