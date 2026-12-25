import {
  activeStageIds,
  completedDaysByConnection,
  connectionSpending,
  conversionFunnel,
  dateDay,
  dateOutcomeSummary,
  expensesInRange,
  lastActivityDay,
  sourcePerformance,
  stageDurations,
  taskBucket,
  type AnalyticsContext,
} from './analytics'
import { sumMinor, toMinor } from './money'
import { daysBetween, inRange, isMonthInside, localDate, monthKey } from './period'
import { ACTIVITY_TYPES } from './types'

export type ColumnKind = 'text' | 'number' | 'money' | 'percent' | 'date'

export interface ReportColumn {
  key: string
  label: string
  kind: ColumnKind
}

/** Money cells hold minor units; percent cells hold ratios (0–1); null means N/A. */
export type Cell = string | number | null

export interface ReportResult {
  columns: ReportColumn[]
  rows: Record<string, Cell>[]
  totals?: Record<string, Cell>
  note?: string
}

export interface ReportDefinition {
  id: string
  title: string
  description: string
  usesRange: boolean
  build: (context: AnalyticsContext) => ReportResult
}

const INACTIVE_AFTER_DAYS = 30

export const REPORTS: readonly ReportDefinition[] = [
  {
    id: 'pipeline',
    title: 'Pipeline',
    description: 'Current number of connections in each stage.',
    usesRange: false,
    build: ({ data }) => ({
      columns: [
        { key: 'stage', label: 'Stage', kind: 'text' },
        { key: 'kind', label: 'Type', kind: 'text' },
        { key: 'current', label: 'Current', kind: 'number' },
        { key: 'archived', label: 'Archived', kind: 'number' },
      ],
      rows: [...data.stages]
        .sort((a, b) => a.position - b.position)
        .map((stage) => ({
          stage: stage.name,
          kind: stage.kind === 'active' ? 'Active' : 'Closed',
          current: data.connections.filter((c) => c.stage_id === stage.id && c.archived_at === null).length,
          archived: data.connections.filter((c) => c.stage_id === stage.id && c.archived_at !== null).length,
        })),
      note: 'Snapshot as of now; not affected by the date range.',
    }),
  },
  {
    id: 'aging',
    title: 'Connection aging',
    description: 'How long each active connection has been in its current stage.',
    usesRange: false,
    build: ({ data, today }) => {
      const active = activeStageIds(data)
      const tz = data.profile.timezone
      const stageName = new Map(data.stages.map((s) => [s.id, s.name]))
      return {
        columns: [
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'stage', label: 'Stage', kind: 'text' },
          { key: 'since', label: 'In stage since', kind: 'date' },
          { key: 'daysInStage', label: 'Days in stage', kind: 'number' },
          { key: 'daysKnown', label: 'Days since first contact', kind: 'number' },
        ],
        rows: data.connections
          .filter((c) => c.archived_at === null && active.has(c.stage_id))
          .map((c) => {
            const entered = data.stageEvents
              .filter((e) => e.connection_id === c.id && e.to_stage_id === c.stage_id)
              .map((e) => localDate(e.changed_at, tz))
              .sort()
              .pop()
            const since = entered ?? c.first_contact_on
            return {
              name: c.display_name,
              stage: stageName.get(c.stage_id) ?? '',
              since,
              daysInStage: daysBetween(since, today),
              daysKnown: daysBetween(c.first_contact_on, today),
            }
          })
          .sort((a, b) => b.daysInStage - a.daysInStage),
        note: 'Snapshot as of now; not affected by the date range.',
      }
    },
  },
  {
    id: 'sources',
    title: 'Source performance',
    description: 'Connections first contacted in the range, by where you met.',
    usesRange: true,
    build: (context) => {
      const rows = sourcePerformance(context)
      return {
        columns: [
          { key: 'source', label: 'Source', kind: 'text' },
          { key: 'connections', label: 'New connections', kind: 'number' },
          { key: 'withFirstDate', label: 'Had a first date', kind: 'number' },
          { key: 'rate', label: 'First-date rate', kind: 'percent' },
          { key: 'spent', label: 'Spent (in range)', kind: 'money' },
        ],
        rows: rows.map((r) => ({
          source: r.source,
          connections: r.connections,
          withFirstDate: r.withFirstDate,
          rate: r.firstDateRate,
          spent: r.spentMinor,
        })),
        totals: {
          source: 'Total',
          connections: rows.reduce((a, r) => a + r.connections, 0),
          withFirstDate: rows.reduce((a, r) => a + r.withFirstDate, 0),
          rate: null,
          spent: rows.reduce((a, r) => a + r.spentMinor, 0),
        },
        note: 'First dates are counted up to today.',
      }
    },
  },
  {
    id: 'date-history',
    title: 'Date history',
    description: 'Every date in the range with status and actual spending.',
    usesRange: true,
    build: ({ data, range }) => {
      const tz = data.profile.timezone
      const names = new Map(data.connections.map((c) => [c.id, c.display_name]))
      const rows = data.dates
        .filter((d) => inRange(dateDay(d, tz), range))
        .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
        .map((d) => ({
          day: dateDay(d, tz),
          name: names.get(d.connection_id) ?? '',
          status: d.status,
          venue: d.venue ?? '',
          planned: d.planned_cost === null ? null : toMinor(d.planned_cost),
          actual: sumMinor(
            data.expenses.filter((e) => e.date_id === d.id),
            (e) => e.base_amount,
          ),
        }))
      return {
        columns: [
          { key: 'day', label: 'Date', kind: 'date' },
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'text' },
          { key: 'venue', label: 'Venue', kind: 'text' },
          { key: 'planned', label: 'Planned cost', kind: 'money' },
          { key: 'actual', label: 'Actual spent', kind: 'money' },
        ],
        rows,
        totals: {
          day: 'Total',
          name: `${rows.length} dates`,
          status: null,
          venue: null,
          planned: null,
          actual: rows.reduce((a, r) => a + r.actual, 0),
        },
        note: 'Planned cost is an estimate and is never added to actual spending.',
      }
    },
  },
  {
    id: 'monthly-expenses',
    title: 'Monthly expenses',
    description: 'Actual spending per month and category.',
    usesRange: true,
    build: ({ data, range }) => {
      const labels = new Map(data.categories.map((c) => [c.id, c.label]))
      const totals = new Map<string, number>()
      for (const e of expensesInRange(data, range)) {
        const key = `${monthKey(e.spent_on)}|${labels.get(e.category_id) ?? 'Uncategorized'}`
        totals.set(key, (totals.get(key) ?? 0) + toMinor(e.base_amount))
      }
      const rows = [...totals.entries()]
        .map(([key, minor]) => {
          const [month, category] = key.split('|') as [string, string]
          return { month, category, spent: minor }
        })
        .sort((a, b) => a.month.localeCompare(b.month) || a.category.localeCompare(b.category))
      return {
        columns: [
          { key: 'month', label: 'Month', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'text' },
          { key: 'spent', label: 'Spent', kind: 'money' },
        ],
        rows,
        totals: { month: 'Total', category: null, spent: rows.reduce((a, r) => a + r.spent, 0) },
      }
    },
  },
  {
    id: 'expenses-by-connection',
    title: 'Expenses by connection',
    description: 'Spending and completed dates per connection, alphabetical.',
    usesRange: true,
    build: (context) => {
      const rows = connectionSpending(context).map((r) => ({
        name: r.connection.display_name,
        completedDates: r.completedDates,
        spent: r.spentMinor,
        avg: r.avgPerCompletedDateMinor,
      }))
      const general = sumMinor(
        expensesInRange(context.data, context.range).filter((e) => e.connection_id === null),
        (e) => e.base_amount,
      )
      if (general > 0) rows.push({ name: 'General (no connection)', completedDates: 0, spent: general, avg: null })
      return {
        columns: [
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'completedDates', label: 'Completed dates', kind: 'number' },
          { key: 'spent', label: 'Spent', kind: 'money' },
          { key: 'avg', label: 'Avg per completed date', kind: 'money' },
        ],
        rows,
        totals: {
          name: 'Total',
          completedDates: rows.reduce((a, r) => a + r.completedDates, 0),
          spent: rows.reduce((a, r) => a + r.spent, 0),
          avg: null,
        },
        note: 'Sorted by name. Spending is a record of your outgoings, not a measure of anyone.',
      }
    },
  },
  {
    id: 'budget-variance',
    title: 'Budget variance',
    description: 'Budget versus actual for each budgeted month fully inside the range.',
    usesRange: true,
    build: ({ data, range }) => {
      const names = new Map(data.connections.map((c) => [c.id, c.display_name]))
      const rows = data.budgets
        .filter((b) => isMonthInside(b.month, range))
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((b) => {
          const month = monthKey(b.month)
          const spent = sumMinor(
            data.expenses.filter(
              (e) => monthKey(e.spent_on) === month && (b.connection_id === null || e.connection_id === b.connection_id),
            ),
            (e) => e.base_amount,
          )
          const limit = toMinor(b.limit_amount)
          return {
            month,
            scope: b.connection_id ? (names.get(b.connection_id) ?? 'Connection') : 'Overall',
            budget: limit,
            actual: spent,
            remaining: limit - spent,
          }
        })
      return {
        columns: [
          { key: 'month', label: 'Month', kind: 'text' },
          { key: 'scope', label: 'Scope', kind: 'text' },
          { key: 'budget', label: 'Budget', kind: 'money' },
          { key: 'actual', label: 'Actual', kind: 'money' },
          { key: 'remaining', label: 'Remaining', kind: 'money' },
        ],
        rows,
        note: 'Overall budgets include all spending; connection budgets include only that connection.',
      }
    },
  },
  {
    id: 'inactive',
    title: 'Inactive connections',
    description: `Active connections with no logged activity or completed date in the last ${INACTIVE_AFTER_DAYS} days.`,
    usesRange: false,
    build: ({ data, today }) => {
      const active = activeStageIds(data)
      const stageName = new Map(data.stages.map((s) => [s.id, s.name]))
      const completed = completedDaysByConnection(data, today)
      const rows = data.connections
        .filter((c) => c.archived_at === null && active.has(c.stage_id))
        .map((c) => {
          const last = lastActivityDay(data, c.id, today) ?? c.first_contact_on
          return {
            name: c.display_name,
            stage: stageName.get(c.stage_id) ?? '',
            last,
            days: daysBetween(last, today),
            dates: completed.get(c.id)?.length ?? 0,
          }
        })
        .filter((r) => r.days >= INACTIVE_AFTER_DAYS)
        .sort((a, b) => b.days - a.days)
      return {
        columns: [
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'stage', label: 'Stage', kind: 'text' },
          { key: 'last', label: 'Last activity', kind: 'date' },
          { key: 'days', label: 'Days inactive', kind: 'number' },
          { key: 'dates', label: 'Completed dates', kind: 'number' },
        ],
        rows,
        note: 'Snapshot as of today; not affected by the date range. Last activity uses logged activities and completed dates (or first contact if none).',
      }
    },
  },
  {
    id: 'funnel',
    title: 'Acquisition cohort & funnel',
    description: 'Milestones reached by connections first contacted in the range, counted up to today.',
    usesRange: true,
    build: (context) => {
      const { cohort, steps } = conversionFunnel(context)
      return {
        columns: [
          { key: 'step', label: 'Milestone', kind: 'text' },
          { key: 'count', label: 'Reached', kind: 'number' },
          { key: 'share', label: 'Share of cohort', kind: 'percent' },
          { key: 'skipped', label: 'Skipped previous step', kind: 'number' },
        ],
        rows: cohort === 0 ? [] : steps.map((s) => ({ step: s.label, count: s.count, share: s.ofCohort, skipped: s.skippedPrevious })),
        note: `Cohort size ${cohort}. Steps are not forced to decrease: "Skipped previous step" counts out-of-order progress.`,
      }
    },
  },
  {
    id: 'stage-durations',
    title: 'Stage progression & duration',
    description: 'Average days spent in each stage, from stage history.',
    usesRange: false,
    build: (context) => ({
      columns: [
        { key: 'stage', label: 'Stage', kind: 'text' },
        { key: 'stays', label: 'Completed stays', kind: 'number' },
        { key: 'avg', label: 'Avg days (completed)', kind: 'number' },
        { key: 'current', label: 'In stage now', kind: 'number' },
        { key: 'avgCurrent', label: 'Avg days so far', kind: 'number' },
      ],
      rows: stageDurations(context).map((r) => ({
        stage: r.name,
        stays: r.completedStays,
        avg: r.avgDays === null ? null : Math.round(r.avgDays * 10) / 10,
        current: r.currentCount,
        avgCurrent: r.avgCurrentDays === null ? null : Math.round(r.avgCurrentDays * 10) / 10,
      })),
      note: 'Completed stays end when the connection moved to another stage. Archived connections are excluded from "in stage now".',
    }),
  },
  {
    id: 'date-outcomes',
    title: 'Date outcomes',
    description: 'Dates in the range by status, and recorded outcomes of completed dates.',
    usesRange: true,
    build: (context) => {
      const { byStatus, byOutcome } = dateOutcomeSummary(context)
      const total = Object.values(byStatus).reduce((a, b) => a + b, 0)
      const rows = [
        ...(['completed', 'cancelled', 'postponed', 'planned'] as const).map((status) => ({
          group: 'Status',
          value: status[0]!.toUpperCase() + status.slice(1),
          count: byStatus[status],
          share: total ? byStatus[status] / total : null,
        })),
        ...byOutcome.map((o) => ({ group: 'Outcome (completed)', value: o.outcome, count: o.count, share: byStatus.completed ? o.count / byStatus.completed : null })),
      ]
      return {
        columns: [
          { key: 'group', label: 'Group', kind: 'text' },
          { key: 'value', label: 'Value', kind: 'text' },
          { key: 'count', label: 'Dates', kind: 'number' },
          { key: 'share', label: 'Share', kind: 'percent' },
        ],
        rows: total === 0 ? [] : rows,
        note: 'Status shares are of all dates in range; outcome shares are of completed dates.',
      }
    },
  },
  {
    id: 'activity-history',
    title: 'Activity history',
    description: 'Every logged interaction in the range.',
    usesRange: true,
    build: ({ data, range }) => {
      const tz = data.profile.timezone
      const names = new Map(data.connections.map((c) => [c.id, c.display_name]))
      const labels = new Map(ACTIVITY_TYPES.map((t) => [t.value, t.label]))
      const rows = data.activities
        .filter((a) => inRange(localDate(a.occurred_at, tz), range))
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
        .map((a) => ({ day: localDate(a.occurred_at, tz), name: names.get(a.connection_id) ?? '', type: labels.get(a.type) ?? a.type, notes: a.notes ?? '' }))
      return {
        columns: [
          { key: 'day', label: 'Date', kind: 'date' },
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'type', label: 'Type', kind: 'text' },
          { key: 'notes', label: 'Notes', kind: 'text' },
        ],
        rows,
        totals: { day: 'Total', name: `${rows.length} activities`, type: null, notes: null },
      }
    },
  },
  {
    id: 'activity-summary',
    title: 'Activity summary',
    description: 'Interactions per connection and type in the range, alphabetical.',
    usesRange: true,
    build: ({ data, range, today }) => {
      const tz = data.profile.timezone
      const inRangeActivities = data.activities.filter((a) => inRange(localDate(a.occurred_at, tz), range))
      const rows = data.connections
        .map((c) => {
          const own = inRangeActivities.filter((a) => a.connection_id === c.id)
          const row: Record<string, string | number | null> = { name: c.display_name, total: own.length, last: lastActivityDay(data, c.id, today) }
          for (const t of ACTIVITY_TYPES) row[t.value] = own.filter((a) => a.type === t.value).length
          return row
        })
        .filter((r) => Number(r['total']) > 0)
        .sort((a, b) => String(a['name']).localeCompare(String(b['name'])))
      const totals: Record<string, string | number | null> = { name: 'Total', total: rows.reduce((n, r) => n + Number(r['total']), 0), last: null }
      for (const t of ACTIVITY_TYPES) totals[t.value] = rows.reduce((n, r) => n + Number(r[t.value]), 0)
      return {
        columns: [
          { key: 'name', label: 'Connection', kind: 'text' },
          ...ACTIVITY_TYPES.map((t) => ({ key: t.value, label: t.label, kind: 'number' as const })),
          { key: 'total', label: 'Total', kind: 'number' },
          { key: 'last', label: 'Last interaction', kind: 'date' },
        ],
        rows,
        totals,
      }
    },
  },
  {
    id: 'tasks',
    title: 'Tasks & follow-ups',
    description: 'Open and completed tasks with due status.',
    usesRange: false,
    build: ({ data, now }) => {
      const tz = data.profile.timezone
      const names = new Map(data.connections.map((c) => [c.id, c.display_name]))
      const order = { overdue: 0, today: 1, upcoming: 2, someday: 3, completed: 4 }
      const rows = data.tasks
        .map((t) => ({ task: t, bucket: taskBucket(t, now, tz) }))
        .sort((a, b) => order[a.bucket] - order[b.bucket] || (a.task.due_at ?? '9').localeCompare(b.task.due_at ?? '9'))
        .map(({ task, bucket }) => ({
          title: task.title,
          name: task.connection_id ? (names.get(task.connection_id) ?? '') : '',
          status: bucket === 'someday' ? 'No due date' : bucket[0]!.toUpperCase() + bucket.slice(1),
          due: task.due_at ? localDate(task.due_at, tz) : null,
          priority: task.priority,
        }))
      return {
        columns: [
          { key: 'title', label: 'Task', kind: 'text' },
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'text' },
          { key: 'due', label: 'Due', kind: 'date' },
          { key: 'priority', label: 'Priority', kind: 'text' },
        ],
        rows,
        note: 'Overdue means the due time has passed, in your configured time zone.',
      }
    },
  },
  {
    id: 'expenses-by-date-category',
    title: 'Expenses by date & category',
    description: 'Each completed or planned date with its actual spending per category.',
    usesRange: true,
    build: ({ data, range }) => {
      const tz = data.profile.timezone
      const names = new Map(data.connections.map((c) => [c.id, c.display_name]))
      const labels = new Map(data.categories.map((c) => [c.id, c.label]))
      const dateMap = new Map(data.dates.map((d) => [d.id, d]))
      const totals = new Map<string, number>()
      for (const e of expensesInRange(data, range)) {
        if (!e.date_id) continue
        const key = `${e.date_id}|${labels.get(e.category_id) ?? 'Uncategorized'}`
        totals.set(key, (totals.get(key) ?? 0) + toMinor(e.base_amount))
      }
      const rows = [...totals.entries()]
        .map(([key, minor]) => {
          const [dateId, category] = key.split('|') as [string, string]
          const date = dateMap.get(dateId)
          return { day: date ? dateDay(date, tz) : '', name: date ? (names.get(date.connection_id) ?? '') : '', category, spent: minor }
        })
        .sort((a, b) => b.day.localeCompare(a.day) || a.category.localeCompare(b.category))
      return {
        columns: [
          { key: 'day', label: 'Date', kind: 'date' },
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'text' },
          { key: 'spent', label: 'Spent', kind: 'money' },
        ],
        rows,
        totals: { day: 'Total', name: null, category: null, spent: rows.reduce((a, r) => a + r.spent, 0) },
        note: 'Only date-linked expenses whose expense date falls in the range. General expenses are in Monthly expenses.',
      }
    },
  },
  {
    id: 'relationship-outcomes',
    title: 'Relationship outcomes',
    description: 'Where each connection stands, with completed dates and the latest recorded date outcome.',
    usesRange: false,
    build: ({ data, today }) => {
      const tz = data.profile.timezone
      const stages = new Map(data.stages.map((s) => [s.id, s]))
      const completed = completedDaysByConnection(data, today)
      const rows = data.connections
        .map((c) => {
          const stage = stages.get(c.stage_id)
          const lastCompleted = data.dates
            .filter((d) => d.connection_id === c.id && d.status === 'completed' && dateDay(d, tz) <= today)
            .sort((a, b) => b.starts_at.localeCompare(a.starts_at))[0]
          return {
            name: c.display_name,
            stage: stage?.name ?? '',
            type: c.archived_at ? 'Archived' : stage?.kind === 'closed' ? 'Closed' : 'Active',
            dates: completed.get(c.id)?.length ?? 0,
            outcome: lastCompleted?.outcome ?? '',
          }
        })
        .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
      return {
        columns: [
          { key: 'name', label: 'Connection', kind: 'text' },
          { key: 'stage', label: 'Current stage', kind: 'text' },
          { key: 'type', label: 'Status', kind: 'text' },
          { key: 'dates', label: 'Completed dates', kind: 'number' },
          { key: 'outcome', label: 'Latest date outcome', kind: 'text' },
        ],
        rows,
        note: 'Based only on what you recorded; no scoring or inference.',
      }
    },
  },
]

/** Neutralizes values a spreadsheet would execute as a formula (=, +, -, @, tab, CR). */
export function csvSafeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
}

export function toCsv(result: ReportResult, currency: string): string {
  const escape = (value: string) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
  const header = result.columns.map((c) => escape(c.kind === 'money' ? `${c.label} (${currency})` : c.label))
  const format = (cell: Cell, kind: ColumnKind): string => {
    if (cell === null) return ''
    if (typeof cell === 'string') return csvSafeText(cell)
    switch (kind) {
      case 'money':
        return (cell / 100).toFixed(2)
      case 'percent':
        return (cell * 100).toFixed(1)
      case 'number':
      case 'text':
      case 'date':
        return String(cell)
      default: {
        const unhandled: never = kind
        return String(unhandled)
      }
    }
  }
  const lines = [header.join(',')]
  for (const row of [...result.rows, ...(result.totals ? [result.totals] : [])]) {
    lines.push(result.columns.map((c) => escape(format(row[c.key] ?? null, c.kind))).join(','))
  }
  return lines.join('\r\n')
}
