import { sumMinor, toMinor } from './money'
import { daysBetween, inRange, isMonthInside, localDate, monthKey, monthsBetween, type DateRange } from './period'
import type { Connection, Dataset, DateRecord, Expense, Task } from './types'

/** Ratios and averages are null when their denominator is zero; the UI shows "N/A". */
export interface Kpis {
  newConnections: number
  activeConnections: number
  upcomingDates: number
  completedDates: number
  totalSpentMinor: number
  budget: { limitMinor: number; spentMinor: number; remainingMinor: number; months: number } | null
  avgCostPerCompletedDateMinor: number | null
  cohortSize: number
  firstDateRate: number | null
  repeatDatingRate: number | null
  avgDaysToFirstDate: number | null
}

export interface AnalyticsContext {
  data: Dataset
  range: DateRange
  /** Today as a local date in the profile time zone. */
  today: string
  /** Current instant, ISO string. */
  now: string
}

export function dateDay(date: DateRecord, timeZone: string): string {
  return localDate(date.starts_at, timeZone)
}

export function activeStageIds(data: Dataset): Set<string> {
  return new Set(data.stages.filter((s) => s.kind === 'active').map((s) => s.id))
}

export function isActiveConnection(connection: Connection, activeStages: Set<string>): boolean {
  return connection.archived_at === null && activeStages.has(connection.stage_id)
}

export function completedDatesInRange({ data, range }: AnalyticsContext): DateRecord[] {
  const tz = data.profile.timezone
  return data.dates.filter((d) => d.status === 'completed' && inRange(dateDay(d, tz), range))
}

export function expensesInRange(data: Dataset, range: DateRange): Expense[] {
  return data.expenses.filter((e) => inRange(e.spent_on, range))
}

export function cohortIn(data: Dataset, range: DateRange): Connection[] {
  return data.connections.filter((c) => inRange(c.first_contact_on, range))
}

/** Completed date local days per connection, up to and including today, ascending. */
export function completedDaysByConnection(data: Dataset, today: string): Map<string, string[]> {
  const tz = data.profile.timezone
  const result = new Map<string, string[]>()
  for (const date of data.dates) {
    if (date.status !== 'completed') continue
    const day = dateDay(date, tz)
    if (day > today) continue
    const days = result.get(date.connection_id) ?? []
    days.push(day)
    result.set(date.connection_id, days)
  }
  for (const days of result.values()) days.sort()
  return result
}

export function overallBudgetFor(data: Dataset, range: DateRange): Kpis['budget'] {
  return budgetFor(data, range, null)
}

/**
 * Budget vs. actual for whole budgeted months inside the range. Overall (null) compares to all
 * spending; a connection scope compares that connection's budgets to its own spending only, so
 * connection budgets are never added to the overall budget.
 */
export function budgetFor(data: Dataset, range: DateRange, connectionId: string | null): Kpis['budget'] {
  const budgets = data.budgets.filter((b) => b.connection_id === connectionId && isMonthInside(b.month, range))
  if (budgets.length === 0) return null
  const months = new Set(budgets.map((b) => monthKey(b.month)))
  const limitMinor = sumMinor(budgets, (b) => b.limit_amount)
  const spentMinor = sumMinor(
    data.expenses.filter((e) => months.has(monthKey(e.spent_on)) && (connectionId === null || e.connection_id === connectionId)),
    (e) => e.base_amount,
  )
  return { limitMinor, spentMinor, remainingMinor: limitMinor - spentMinor, months: months.size }
}

export function computeKpis(context: AnalyticsContext): Kpis {
  const { data, range, today, now } = context
  const activeStages = activeStageIds(data)

  const completed = completedDatesInRange(context)
  const completedIds = new Set(completed.map((d) => d.id))
  const linkedToCompletedMinor = sumMinor(
    data.expenses.filter((e) => e.date_id !== null && completedIds.has(e.date_id)),
    (e) => e.base_amount,
  )

  const cohort = cohortIn(data, range)
  const completedDays = completedDaysByConnection(data, today)
  const withFirstDate = cohort.filter((c) => (completedDays.get(c.id)?.length ?? 0) >= 1)
  const withRepeat = withFirstDate.filter((c) => (completedDays.get(c.id)?.length ?? 0) >= 2)
  const daysToFirst = withFirstDate.map((c) => Math.max(0, daysBetween(c.first_contact_on, completedDays.get(c.id)![0]!)))

  return {
    newConnections: cohort.length,
    activeConnections: data.connections.filter((c) => isActiveConnection(c, activeStages)).length,
    upcomingDates: data.dates.filter((d) => d.status === 'planned' && d.starts_at > now).length,
    completedDates: completed.length,
    totalSpentMinor: sumMinor(expensesInRange(data, range), (e) => e.base_amount),
    budget: overallBudgetFor(data, range),
    avgCostPerCompletedDateMinor: completed.length ? Math.round(linkedToCompletedMinor / completed.length) : null,
    cohortSize: cohort.length,
    firstDateRate: cohort.length ? withFirstDate.length / cohort.length : null,
    repeatDatingRate: withFirstDate.length ? withRepeat.length / withFirstDate.length : null,
    avgDaysToFirstDate: daysToFirst.length ? daysToFirst.reduce((a, b) => a + b, 0) / daysToFirst.length : null,
  }
}

export interface MonthPoint {
  month: string
  newConnections: number
  completedDates: number
  spentMinor: number
  budgetMinor: number | null
}

/** Monthly series clamped to the span that actually has data, so "All time" stays readable. */
export function monthlySeries({ data, range, today }: AnalyticsContext): MonthPoint[] {
  const tz = data.profile.timezone
  const days = [
    ...data.connections.map((c) => c.first_contact_on),
    ...data.expenses.map((e) => e.spent_on),
    ...data.dates.map((d) => dateDay(d, tz)),
    ...data.budgets.map((b) => b.month),
  ].filter((day) => inRange(day, range))
  if (days.length === 0) return []
  days.sort()
  const start = days[0]!
  const lastData = days[days.length - 1]!
  const end = lastData > today ? lastData : today < range.to ? today : range.to

  const points = new Map<string, MonthPoint>(
    monthsBetween(start, end).map((month) => [month, { month, newConnections: 0, completedDates: 0, spentMinor: 0, budgetMinor: null }]),
  )
  for (const c of data.connections) {
    if (inRange(c.first_contact_on, range)) points.get(monthKey(c.first_contact_on))!.newConnections++
  }
  for (const d of data.dates) {
    const day = dateDay(d, tz)
    if (d.status === 'completed' && inRange(day, range)) points.get(monthKey(day))!.completedDates++
  }
  for (const e of data.expenses) {
    if (inRange(e.spent_on, range)) points.get(monthKey(e.spent_on))!.spentMinor += toMinor(e.base_amount)
  }
  for (const b of data.budgets) {
    const point = points.get(monthKey(b.month))
    if (b.connection_id === null && point) point.budgetMinor = (point.budgetMinor ?? 0) + toMinor(b.limit_amount)
  }
  return [...points.values()]
}

export function spendingByCategory(data: Dataset, range: DateRange): { label: string; minor: number }[] {
  const labels = new Map(data.categories.map((c) => [c.id, c.label]))
  const totals = new Map<string, number>()
  for (const e of expensesInRange(data, range)) {
    const label = labels.get(e.category_id) ?? 'Uncategorized'
    totals.set(label, (totals.get(label) ?? 0) + toMinor(e.base_amount))
  }
  return [...totals.entries()].map(([label, minor]) => ({ label, minor })).sort((a, b) => b.minor - a.minor)
}

/** Current snapshot of non-archived connections per stage, in pipeline order. */
export function pipelineDistribution(data: Dataset): { stageId: string; name: string; color: string; count: number }[] {
  return [...data.stages]
    .sort((a, b) => a.position - b.position)
    .map((stage) => ({
      stageId: stage.id,
      name: stage.name,
      color: stage.color,
      count: data.connections.filter((c) => c.archived_at === null && c.stage_id === stage.id).length,
    }))
}

export interface SourceRow {
  source: string
  connections: number
  withFirstDate: number
  firstDateRate: number | null
  spentMinor: number
}

export function sourcePerformance({ data, range, today }: AnalyticsContext): SourceRow[] {
  const completedDays = completedDaysByConnection(data, today)
  const rows = new Map<string, SourceRow>()
  const sourceOf = new Map<string, string>()
  for (const c of cohortIn(data, range)) {
    const source = c.source || 'Unspecified'
    sourceOf.set(c.id, source)
    const row = rows.get(source) ?? { source, connections: 0, withFirstDate: 0, firstDateRate: null, spentMinor: 0 }
    row.connections++
    if ((completedDays.get(c.id)?.length ?? 0) > 0) row.withFirstDate++
    rows.set(source, row)
  }
  for (const e of expensesInRange(data, range)) {
    const source = e.connection_id ? sourceOf.get(e.connection_id) : undefined
    if (source) rows.get(source)!.spentMinor += toMinor(e.base_amount)
  }
  return [...rows.values()]
    .map((row) => ({ ...row, firstDateRate: row.connections ? row.withFirstDate / row.connections : null }))
    .sort((a, b) => a.source.localeCompare(b.source))
}

export interface ConnectionSpendRow {
  connection: Connection
  completedDates: number
  spentMinor: number
  avgPerCompletedDateMinor: number | null
}

/** Sorted by name on purpose: the plan rules out ranking people by spending. */
export function connectionSpending(context: AnalyticsContext): ConnectionSpendRow[] {
  const { data, range } = context
  const completed = completedDatesInRange(context)
  const expenses = expensesInRange(data, range)
  return data.connections
    .map((connection) => {
      const own = completed.filter((d) => d.connection_id === connection.id)
      const ownIds = new Set(own.map((d) => d.id))
      const linkedMinor = sumMinor(
        data.expenses.filter((e) => e.date_id !== null && ownIds.has(e.date_id)),
        (e) => e.base_amount,
      )
      return {
        connection,
        completedDates: own.length,
        spentMinor: sumMinor(
          expenses.filter((e) => e.connection_id === connection.id),
          (e) => e.base_amount,
        ),
        avgPerCompletedDateMinor: own.length ? Math.round(linkedMinor / own.length) : null,
      }
    })
    .filter((row) => row.completedDates > 0 || row.spentMinor > 0)
    .sort((a, b) => a.connection.display_name.localeCompare(b.connection.display_name))
}

/**
 * Most recent interaction with a connection, up to and including today: a logged activity
 * (call, message, meeting, ...) or a completed date. Planned/cancelled dates, stage changes
 * and expenses are bookkeeping, not interactions, and do not count.
 */
export function lastActivityDay(data: Dataset, connectionId: string, today: string): string | null {
  const tz = data.profile.timezone
  let latest: string | null = null
  const consider = (day: string) => {
    if (day <= today && (latest === null || day > latest)) latest = day
  }
  for (const a of data.activities) if (a.connection_id === connectionId) consider(localDate(a.occurred_at, tz))
  for (const d of data.dates) if (d.connection_id === connectionId && d.status === 'completed') consider(dateDay(d, tz))
  return latest
}

export interface FunnelStep {
  label: string
  count: number
  /** Share of the whole cohort; null for an empty cohort. */
  ofCohort: number | null
  /** Members counted here who did not reach the previous step (out-of-order progression). */
  skippedPrevious: number
}

/**
 * Cumulative milestones reached by the acquisition cohort (first contact in range) by today.
 * Milestones come from records and stage history, not the current pipeline snapshot.
 */
export function conversionFunnel({ data, range, today }: AnalyticsContext): { cohort: number; steps: FunnelStep[] } {
  const tz = data.profile.timezone
  const cohort = cohortIn(data, range)
  const activeStages = [...data.stages].filter((s) => s.kind === 'active').sort((a, b) => a.position - b.position)
  const finalStage = activeStages.at(-1)
  const completed = completedDaysByConnection(data, today)

  const reached = cohort.map((c) => {
    const interacted =
      data.activities.some((a) => a.connection_id === c.id && localDate(a.occurred_at, tz) <= today) ||
      data.dates.some((d) => d.connection_id === c.id && dateDay(d, tz) <= today) ||
      data.stageEvents.some((e) => e.connection_id === c.id && e.from_stage_id !== null && localDate(e.changed_at, tz) <= today)
    const scheduled = data.dates.some((d) => d.connection_id === c.id && localDate(d.created_at, tz) <= today)
    const dates = completed.get(c.id)?.length ?? 0
    const relationship =
      finalStage !== undefined &&
      data.stageEvents.some((e) => e.connection_id === c.id && e.to_stage_id === finalStage.id && localDate(e.changed_at, tz) <= today)
    return [true, interacted, scheduled, dates >= 1, dates >= 2, relationship]
  })

  const labels = ['New connections', 'Had an interaction', 'Date scheduled', 'First date completed', 'Second date completed', finalStage?.name ?? 'Final stage']
  const steps = labels.map((label, index) => {
    const members = reached.filter((r) => r[index])
    return {
      label,
      count: members.length,
      ofCohort: cohort.length ? members.length / cohort.length : null,
      skippedPrevious: index === 0 ? 0 : members.filter((r) => !r[index - 1]).length,
    }
  })
  return { cohort: cohort.length, steps }
}

export function dateOutcomeSummary({ data, range }: AnalyticsContext): {
  byStatus: Record<DateRecord['status'], number>
  byOutcome: { outcome: string; count: number }[]
} {
  const tz = data.profile.timezone
  const inRangeDates = data.dates.filter((d) => inRange(dateDay(d, tz), range))
  const byStatus = { planned: 0, completed: 0, cancelled: 0, postponed: 0 }
  const outcomes = new Map<string, number>()
  for (const d of inRangeDates) {
    byStatus[d.status]++
    if (d.status === 'completed') {
      const outcome = d.outcome?.trim() || 'No outcome recorded'
      outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1)
    }
  }
  return {
    byStatus,
    byOutcome: [...outcomes.entries()].map(([outcome, count]) => ({ outcome, count })).sort((a, b) => b.count - a.count),
  }
}

/** Activities per month and type within the range. */
export function activityByMonth({ data, range, today }: AnalyticsContext): { month: string; total: number; byType: Record<string, number> }[] {
  const tz = data.profile.timezone
  const days = data.activities.map((a) => localDate(a.occurred_at, tz)).filter((d) => inRange(d, range) && d <= today)
  if (days.length === 0) return []
  days.sort()
  const points = new Map(monthsBetween(days[0]!, days.at(-1)!).map((m) => [m, { month: m, total: 0, byType: {} as Record<string, number> }]))
  for (const a of data.activities) {
    const day = localDate(a.occurred_at, tz)
    if (!inRange(day, range) || day > today) continue
    const point = points.get(monthKey(day))!
    point.total++
    point.byType[a.type] = (point.byType[a.type] ?? 0) + 1
  }
  return [...points.values()]
}

export interface StageDurationRow {
  stageId: string
  name: string
  /** Completed stays (the connection later moved on). */
  completedStays: number
  avgDays: number | null
  /** Connections currently in the stage and how long on average they have been there. */
  currentCount: number
  avgCurrentDays: number | null
}

/** Historical time spent in each stage, from consecutive stage events per connection. */
export function stageDurations({ data, today }: AnalyticsContext): StageDurationRow[] {
  const tz = data.profile.timezone
  const stays = new Map<string, number[]>()
  const current = new Map<string, number[]>()
  const byConnection = new Map<string, typeof data.stageEvents>()
  for (const e of data.stageEvents) byConnection.set(e.connection_id, [...(byConnection.get(e.connection_id) ?? []), e])
  const archived = new Set(data.connections.filter((c) => c.archived_at !== null).map((c) => c.id))

  for (const [connectionId, events] of byConnection) {
    events.sort((a, b) => a.changed_at.localeCompare(b.changed_at))
    events.forEach((event, index) => {
      const next = events[index + 1]
      const start = localDate(event.changed_at, tz)
      if (next) {
        stays.set(event.to_stage_id, [...(stays.get(event.to_stage_id) ?? []), daysBetween(start, localDate(next.changed_at, tz))])
      } else if (!archived.has(connectionId)) {
        current.set(event.to_stage_id, [...(current.get(event.to_stage_id) ?? []), daysBetween(start, today)])
      }
    })
  }
  const avg = (values: number[] | undefined) => (values && values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
  return [...data.stages]
    .sort((a, b) => a.position - b.position)
    .map((stage) => ({
      stageId: stage.id,
      name: stage.name,
      completedStays: stays.get(stage.id)?.length ?? 0,
      avgDays: avg(stays.get(stage.id)),
      currentCount: current.get(stage.id)?.length ?? 0,
      avgCurrentDays: avg(current.get(stage.id)),
    }))
}

export type TaskBucket = 'overdue' | 'today' | 'upcoming' | 'someday' | 'completed'

/** Groups a task by due date in the profile time zone. A task due earlier today is overdue. */
export function taskBucket(task: Task, now: string, timeZone: string): TaskBucket {
  if (task.completed_at) return 'completed'
  if (!task.due_at) return 'someday'
  if (task.due_at < now) return 'overdue'
  return localDate(task.due_at, timeZone) === localDate(now, timeZone) ? 'today' : 'upcoming'
}
