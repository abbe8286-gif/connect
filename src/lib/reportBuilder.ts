import { scopeByTags, tagsFor } from './tags'
import { completedDaysByConnection, dateDay, lastActivityDay, taskBucket } from './analytics'
import { sumMinor, toMinor } from './money'
import { inRange, localDate, monthKey, presetRange, type DateRange, type RangePreset } from './period'
import type { Cell, ColumnKind, ReportColumn, ReportResult } from './reports'
import { ACTIVITY_TYPES, type Activity, type Budget, type Connection, type Dataset, type DateRecord, type Expense, type StageEvent, type Task } from './types'

/**
 * Configurable reports over an allowlist of datasets, fields, operators and aggregations.
 * Joins only ever look up a single parent (expense → connection), and child totals are
 * pre-aggregated per row (connection → its expenses), so grouping never inflates counts.
 */

export type FieldType = 'text' | 'enum' | 'number' | 'money' | 'date' | 'boolean'
type Value = string | number | boolean | null

export interface BuildContext {
  data: Dataset
  today: string
  now: string
  connectionName: Map<string, string>
  connectionSource: Map<string, string>
  stageName: Map<string, string>
  categoryLabel: Map<string, string>
  spentByDate: Map<string, number>
  spentByConnection: Map<string, number>
  completedByConnection: Map<string, string[]>
}

interface DatasetDef<R> {
  id: DatasetId
  label: string
  /** Field used for the report's date range. */
  dateField: string
  defaultColumns: string[]
  rows: (data: Dataset) => R[]
  fields: { key: string; label: string; type: FieldType; get: (row: R, ctx: BuildContext) => Value }[]
}

export type DatasetId = 'connections' | 'stageEvents' | 'dates' | 'expenses' | 'budgets' | 'activities' | 'tasks'

const nameOf = (ctx: BuildContext, id: string | null) => (id ? (ctx.connectionName.get(id) ?? 'Unknown') : null)
const sourceOf = (ctx: BuildContext, id: string | null) => (id ? (ctx.connectionSource.get(id) ?? 'Unspecified') : null)
const tz = (ctx: BuildContext) => ctx.data.profile.timezone

const connections: DatasetDef<Connection> = {
  id: 'connections',
  label: 'Connections',
  dateField: 'first_contact',
  defaultColumns: ['name', 'stage', 'source', 'first_contact', 'completed_dates'],
  rows: (d) => d.connections,
  fields: [
    { key: 'name', label: 'Name', type: 'text', get: (r) => r.display_name },
    { key: 'tags', label: 'Tags', type: 'text', get: (r, c) => tagsFor(c.data, r.id).map((t) => t.name).join(', ') || null },
    { key: 'source', label: 'Source', type: 'enum', get: (r) => r.source || 'Unspecified' },
    { key: 'city', label: 'City', type: 'text', get: (r) => r.city },
    { key: 'stage', label: 'Stage', type: 'enum', get: (r, c) => c.stageName.get(r.stage_id) ?? 'Unknown' },
    { key: 'stage_type', label: 'Stage type', type: 'enum', get: (r, c) => (c.data.stages.find((s) => s.id === r.stage_id)?.kind === 'closed' ? 'Closed' : 'Active') },
    { key: 'archived', label: 'Archived', type: 'boolean', get: (r) => r.archived_at !== null },
    { key: 'first_contact', label: 'First contact', type: 'date', get: (r) => r.first_contact_on },
    { key: 'completed_dates', label: 'Completed dates', type: 'number', get: (r, c) => c.completedByConnection.get(r.id)?.length ?? 0 },
    { key: 'spent', label: 'Spent (all time)', type: 'money', get: (r, c) => c.spentByConnection.get(r.id) ?? 0 },
    { key: 'last_activity', label: 'Last interaction', type: 'date', get: (r, c) => lastActivityDay(c.data, r.id, c.today) },
  ],
}

const stageEvents: DatasetDef<StageEvent> = {
  id: 'stageEvents',
  label: 'Stage history',
  dateField: 'changed',
  defaultColumns: ['changed', 'connection', 'from_stage', 'to_stage', 'reason'],
  rows: (d) => d.stageEvents,
  fields: [
    { key: 'changed', label: 'Changed on', type: 'date', get: (r, c) => localDate(r.changed_at, tz(c)) },
    { key: 'connection', label: 'Connection', type: 'text', get: (r, c) => nameOf(c, r.connection_id) },
    { key: 'source', label: 'Source', type: 'enum', get: (r, c) => sourceOf(c, r.connection_id) },
    { key: 'from_stage', label: 'From stage', type: 'enum', get: (r, c) => (r.from_stage_id ? (c.stageName.get(r.from_stage_id) ?? 'Unknown') : '(first stage)') },
    { key: 'to_stage', label: 'To stage', type: 'enum', get: (r, c) => c.stageName.get(r.to_stage_id) ?? 'Unknown' },
    { key: 'reason', label: 'Reason', type: 'text', get: (r) => r.reason },
  ],
}

const dates: DatasetDef<DateRecord> = {
  id: 'dates',
  label: 'Dates',
  dateField: 'day',
  defaultColumns: ['day', 'connection', 'status', 'venue', 'actual'],
  rows: (d) => d.dates,
  fields: [
    { key: 'day', label: 'Date', type: 'date', get: (r, c) => dateDay(r, tz(c)) },
    { key: 'connection', label: 'Connection', type: 'text', get: (r, c) => nameOf(c, r.connection_id) },
    { key: 'source', label: 'Source', type: 'enum', get: (r, c) => sourceOf(c, r.connection_id) },
    { key: 'status', label: 'Status', type: 'enum', get: (r) => r.status },
    { key: 'outcome', label: 'Outcome', type: 'enum', get: (r) => r.outcome },
    { key: 'venue', label: 'Venue', type: 'text', get: (r) => r.venue },
    { key: 'planned', label: 'Planned cost', type: 'money', get: (r) => (r.planned_cost === null ? null : toMinor(r.planned_cost)) },
    { key: 'actual', label: 'Actual spent', type: 'money', get: (r, c) => c.spentByDate.get(r.id) ?? 0 },
  ],
}

const expenses: DatasetDef<Expense> = {
  id: 'expenses',
  label: 'Expenses',
  dateField: 'day',
  defaultColumns: ['day', 'category', 'connection', 'base_amount', 'description'],
  rows: (d) => d.expenses,
  fields: [
    { key: 'day', label: 'Date', type: 'date', get: (r) => r.spent_on },
    { key: 'category', label: 'Category', type: 'enum', get: (r, c) => c.categoryLabel.get(r.category_id) ?? 'Uncategorized' },
    { key: 'connection', label: 'Connection', type: 'text', get: (r, c) => nameOf(c, r.connection_id) ?? 'General' },
    { key: 'source', label: 'Source', type: 'enum', get: (r, c) => sourceOf(c, r.connection_id) ?? 'General' },
    { key: 'date_linked', label: 'Linked to a date', type: 'boolean', get: (r) => r.date_id !== null },
    { key: 'currency', label: 'Original currency', type: 'enum', get: (r) => r.currency },
    { key: 'amount', label: 'Original amount', type: 'number', get: (r) => Number(r.amount) },
    { key: 'base_amount', label: 'Amount (base currency)', type: 'money', get: (r) => toMinor(r.base_amount) },
    { key: 'description', label: 'Description', type: 'text', get: (r) => r.description },
  ],
}

const budgets: DatasetDef<Budget> = {
  id: 'budgets',
  label: 'Budgets',
  dateField: 'month',
  defaultColumns: ['month', 'scope', 'limit', 'actual', 'remaining'],
  rows: (d) => d.budgets,
  fields: [
    { key: 'month', label: 'Month', type: 'date', get: (r) => r.month },
    { key: 'scope', label: 'Scope', type: 'enum', get: (r, c) => nameOf(c, r.connection_id) ?? 'Overall' },
    { key: 'limit', label: 'Budget', type: 'money', get: (r) => toMinor(r.limit_amount) },
    { key: 'actual', label: 'Actual', type: 'money', get: (r, c) => budgetActual(r, c) },
    { key: 'remaining', label: 'Remaining', type: 'money', get: (r, c) => toMinor(r.limit_amount) - budgetActual(r, c) },
  ],
}

function budgetActual(b: Budget, ctx: BuildContext): number {
  const month = monthKey(b.month)
  return sumMinor(
    ctx.data.expenses.filter((e) => monthKey(e.spent_on) === month && (b.connection_id === null || e.connection_id === b.connection_id)),
    (e) => e.base_amount,
  )
}

const activityLabel = new Map(ACTIVITY_TYPES.map((t) => [t.value, t.label]))
const activities: DatasetDef<Activity> = {
  id: 'activities',
  label: 'Activities',
  dateField: 'day',
  defaultColumns: ['day', 'connection', 'type', 'notes'],
  rows: (d) => d.activities,
  fields: [
    { key: 'day', label: 'Date', type: 'date', get: (r, c) => localDate(r.occurred_at, tz(c)) },
    { key: 'connection', label: 'Connection', type: 'text', get: (r, c) => nameOf(c, r.connection_id) },
    { key: 'source', label: 'Source', type: 'enum', get: (r, c) => sourceOf(c, r.connection_id) },
    { key: 'type', label: 'Type', type: 'enum', get: (r) => activityLabel.get(r.type) ?? r.type },
    { key: 'date_linked', label: 'Linked to a date', type: 'boolean', get: (r) => r.date_id !== null },
    { key: 'notes', label: 'Notes', type: 'text', get: (r) => r.notes },
  ],
}

const tasks: DatasetDef<Task> = {
  id: 'tasks',
  label: 'Tasks',
  dateField: 'due',
  defaultColumns: ['title', 'connection', 'status', 'due', 'priority'],
  rows: (d) => d.tasks,
  fields: [
    { key: 'title', label: 'Task', type: 'text', get: (r) => r.title },
    { key: 'connection', label: 'Connection', type: 'text', get: (r, c) => nameOf(c, r.connection_id) },
    { key: 'priority', label: 'Priority', type: 'enum', get: (r) => r.priority },
    { key: 'status', label: 'Status', type: 'enum', get: (r, c) => taskBucket(r, c.now, tz(c)) },
    { key: 'due', label: 'Due', type: 'date', get: (r, c) => (r.due_at ? localDate(r.due_at, tz(c)) : null) },
    { key: 'completed', label: 'Completed', type: 'boolean', get: (r) => r.completed_at !== null },
  ],
}

export const DATASETS = { connections, stageEvents, dates, expenses, budgets, activities, tasks } as const satisfies Record<DatasetId, { id: DatasetId; label: string }>

export function datasetDef(id: DatasetId): DatasetDef<unknown> {
  return DATASETS[id] as unknown as DatasetDef<unknown>
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type Granularity = 'day' | 'week' | 'month' | 'year'
export type MetricOp = 'count' | 'distinct' | 'sum' | 'avg' | 'min' | 'max'
export type FilterOp = 'contains' | 'equals' | 'not_equals' | 'empty' | 'not_empty' | 'gt' | 'gte' | 'lt' | 'lte' | 'before' | 'after' | 'is_true' | 'is_false'
export type ChartType = 'none' | 'bar' | 'line' | 'donut'

export interface Metric {
  op: MetricOp
  field?: string
}

export interface Filter {
  field: string
  op: FilterOp
  value?: string
}

export interface ReportConfig {
  version: 1
  tagIds?: string[]
  tagMode?: 'any' | 'all'
  dataset: DatasetId
  columns: string[]
  groupBy: { field: string; granularity?: Granularity } | null
  metrics: Metric[]
  filters: Filter[]
  range: RangePreset
  from?: string
  to?: string
  sort: { by: string; dir: 'asc' | 'desc' } | null
  chart: ChartType
}

export const OPS_BY_TYPE: Record<FieldType, { op: FilterOp; label: string; needsValue: boolean }[]> = {
  text: [
    { op: 'contains', label: 'contains', needsValue: true },
    { op: 'equals', label: 'is', needsValue: true },
    { op: 'not_equals', label: 'is not', needsValue: true },
    { op: 'empty', label: 'is empty', needsValue: false },
    { op: 'not_empty', label: 'is not empty', needsValue: false },
  ],
  enum: [
    { op: 'equals', label: 'is', needsValue: true },
    { op: 'not_equals', label: 'is not', needsValue: true },
    { op: 'empty', label: 'is empty', needsValue: false },
  ],
  number: [
    { op: 'equals', label: '=', needsValue: true },
    { op: 'gt', label: '>', needsValue: true },
    { op: 'gte', label: '≥', needsValue: true },
    { op: 'lt', label: '<', needsValue: true },
    { op: 'lte', label: '≤', needsValue: true },
  ],
  money: [
    { op: 'equals', label: '=', needsValue: true },
    { op: 'gt', label: '>', needsValue: true },
    { op: 'gte', label: '≥', needsValue: true },
    { op: 'lt', label: '<', needsValue: true },
    { op: 'lte', label: '≤', needsValue: true },
  ],
  date: [
    { op: 'equals', label: 'on', needsValue: true },
    { op: 'before', label: 'before', needsValue: true },
    { op: 'after', label: 'after', needsValue: true },
    { op: 'empty', label: 'is empty', needsValue: false },
  ],
  boolean: [
    { op: 'is_true', label: 'is yes', needsValue: false },
    { op: 'is_false', label: 'is no', needsValue: false },
  ],
}

export const METRIC_LABELS: Record<MetricOp, string> = { count: 'Count', distinct: 'Distinct', sum: 'Sum', avg: 'Average', min: 'Min', max: 'Max' }
const NUMERIC: FieldType[] = ['number', 'money']

export function defaultConfig(dataset: DatasetId = 'expenses'): ReportConfig {
  const def = datasetDef(dataset)
  return { version: 1, dataset, columns: def.defaultColumns, groupBy: null, metrics: [{ op: 'count' }], filters: [], range: 'all-time', sort: null, chart: 'none' }
}

function fieldOf(dataset: DatasetId, key: string | undefined) {
  return key ? datasetDef(dataset).fields.find((f) => f.key === key) : undefined
}

export function metricKey(index: number) {
  return `m${index}`
}

export function metricLabel(dataset: DatasetId, metric: Metric): string {
  const field = fieldOf(dataset, metric.field)
  return metric.op === 'count' ? 'Count' : `${METRIC_LABELS[metric.op]} of ${field?.label ?? '?'}`
}

const RANGE_VALUES: RangePreset[] = ['this-month', 'last-month', 'last-3-months', 'this-year', 'all-time', 'custom']
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Accepts a stored configuration of unknown shape and returns a safe one; anything that no
 * longer exists (renamed fields, removed operators) is dropped and reported as a warning.
 */
export function validateConfig(raw: unknown): { config: ReportConfig; warnings: string[] } {
  const warnings: string[] = []
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const dataset = (Object.keys(DATASETS) as DatasetId[]).find((id) => id === input['dataset'])
  if (!dataset) return { config: defaultConfig(), warnings: ['The saved report used an unknown dataset and was reset.'] }
  const def = datasetDef(dataset)
  const known = new Map(def.fields.map((f) => [f.key, f]))

  const columns = Array.isArray(input['columns']) ? input['columns'].filter((c): c is string => typeof c === 'string' && known.has(c)) : []
  if (Array.isArray(input['columns']) && columns.length < input['columns'].length) warnings.push('Some columns no longer exist and were removed.')

  let groupBy: ReportConfig['groupBy'] = null
  const g = input['groupBy'] as Record<string, unknown> | null | undefined
  if (g && typeof g === 'object') {
    const field = known.get(String(g['field']))
    if (field && field.type !== 'number' && field.type !== 'money') {
      const granularity = ['day', 'week', 'month', 'year'].includes(String(g['granularity'])) ? (g['granularity'] as Granularity) : undefined
      groupBy = { field: field.key, ...(field.type === 'date' ? { granularity: granularity ?? 'month' } : {}) }
    } else warnings.push('The grouping field no longer exists; showing rows instead.')
  }

  const metrics = (Array.isArray(input['metrics']) ? input['metrics'] : [])
    .map((m) => m as Record<string, unknown>)
    .filter((m) => {
      const op = m['op'] as MetricOp
      if (!(op in METRIC_LABELS)) return false
      if (op === 'count') return true
      const field = known.get(String(m['field']))
      if (!field) return false
      return op === 'distinct' || NUMERIC.includes(field.type) || ((op === 'min' || op === 'max') && field.type === 'date')
    })
    .map((m) => (m['op'] === 'count' ? { op: 'count' as const } : { op: m['op'] as MetricOp, field: String(m['field']) }))

  const filters = (Array.isArray(input['filters']) ? input['filters'] : [])
    .map((f) => f as Record<string, unknown>)
    .filter((f) => {
      const field = known.get(String(f['field']))
      const ok = field && OPS_BY_TYPE[field.type].some((o) => o.op === f['op'])
      if (!ok) warnings.push(`A filter on "${String(f['field'])}" was removed.`)
      return ok
    })
    .map((f) => ({ field: String(f['field']), op: f['op'] as FilterOp, ...(typeof f['value'] === 'string' ? { value: f['value'] } : {}) }))

  const range = RANGE_VALUES.find((r) => r === input['range']) ?? 'all-time'
  const from = typeof input['from'] === 'string' && DAY.test(input['from']) ? input['from'] : undefined
  const to = typeof input['to'] === 'string' && DAY.test(input['to']) ? input['to'] : undefined
  const s = input['sort'] as Record<string, unknown> | null | undefined
  const sort = s && typeof s['by'] === 'string' ? { by: s['by'], dir: s['dir'] === 'asc' ? ('asc' as const) : ('desc' as const) } : null
  const chart = (['none', 'bar', 'line', 'donut'] as const).find((c) => c === input['chart']) ?? 'none'

  return {
    config: {
      version: 1,
      ...(Array.isArray(input['tagIds']) ? { tagIds: input['tagIds'].filter((id): id is string => typeof id === 'string'), tagMode: input['tagMode'] === 'all' ? 'all' as const : 'any' as const } : {}),
      dataset,
      columns: columns.length ? columns : def.defaultColumns,
      groupBy,
      metrics: metrics.length ? metrics : [{ op: 'count' }],
      filters,
      range: range === 'custom' && !(from && to) ? 'all-time' : range,
      ...(range === 'custom' && from && to ? { from, to } : {}),
      sort,
      chart,
    },
    warnings,
  }
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

export function buildContext(data: Dataset, today: string, now: string): BuildContext {
  const spentByDate = new Map<string, number>()
  const spentByConnection = new Map<string, number>()
  for (const e of data.expenses) {
    const minor = toMinor(e.base_amount)
    if (e.date_id) spentByDate.set(e.date_id, (spentByDate.get(e.date_id) ?? 0) + minor)
    if (e.connection_id) spentByConnection.set(e.connection_id, (spentByConnection.get(e.connection_id) ?? 0) + minor)
  }
  return {
    data,
    today,
    now,
    connectionName: new Map(data.connections.map((c) => [c.id, c.display_name])),
    connectionSource: new Map(data.connections.map((c) => [c.id, c.source || 'Unspecified'])),
    stageName: new Map(data.stages.map((s) => [s.id, s.name])),
    categoryLabel: new Map(data.categories.map((c) => [c.id, c.label])),
    spentByDate,
    spentByConnection,
    completedByConnection: completedDaysByConnection(data, today),
  }
}

export function configRange(config: ReportConfig, today: string): DateRange {
  if (config.range === 'custom' && config.from && config.to) return { from: config.from, to: config.to }
  return presetRange(config.range === 'custom' ? 'all-time' : config.range, today)
}

/** A filter whose operator needs a value but has none yet is incomplete and is ignored. */
export function isIncompleteFilter(filter: Filter, type: FieldType): boolean {
  const needsValue = OPS_BY_TYPE[type].find((o) => o.op === filter.op)?.needsValue ?? false
  return needsValue && (filter.value ?? '').trim() === ''
}

function matches(value: Value, filter: Filter, type: FieldType): boolean {
  if (isIncompleteFilter(filter, type)) return true
  const raw = filter.value ?? ''
  switch (filter.op) {
    case 'empty':
      return value === null || value === ''
    case 'not_empty':
      return value !== null && value !== ''
    case 'is_true':
      return value === true
    case 'is_false':
      return value === false
    case 'contains':
      return typeof value === 'string' && value.toLowerCase().includes(raw.toLowerCase())
    case 'equals':
    case 'not_equals': {
      const target = type === 'money' ? toMinor(Number(raw.replace(',', '.'))) : type === 'number' ? Number(raw.replace(',', '.')) : raw.toLowerCase()
      const actual = typeof value === 'string' ? value.toLowerCase() : value
      return (actual === target) === (filter.op === 'equals')
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof value !== 'number') return false
      const target = type === 'money' ? toMinor(Number(raw.replace(',', '.'))) : Number(raw.replace(',', '.'))
      if (!Number.isFinite(target)) return true
      return filter.op === 'gt' ? value > target : filter.op === 'gte' ? value >= target : filter.op === 'lt' ? value < target : value <= target
    }
    case 'before':
      return typeof value === 'string' && value < raw
    case 'after':
      return typeof value === 'string' && value > raw
    default: {
      const unhandled: never = filter.op
      return Boolean(unhandled)
    }
  }
}

function groupKey(value: Value, type: FieldType, granularity: Granularity | undefined): string {
  if (value === null || value === '') return '(empty)'
  if (type === 'boolean') return value ? 'Yes' : 'No'
  if (type !== 'date' || typeof value !== 'string') return String(value)
  switch (granularity ?? 'month') {
    case 'day':
      return value
    case 'week': {
      const date = new Date(`${value}T00:00:00Z`)
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
      return date.toISOString().slice(0, 10)
    }
    case 'month':
      return value.slice(0, 7)
    case 'year':
      return value.slice(0, 4)
    default:
      return value
  }
}

const KIND: Record<FieldType, ColumnKind> = { text: 'text', enum: 'text', boolean: 'text', number: 'number', money: 'money', date: 'date' }
const toCell = (value: Value, type: FieldType): Cell => (value === null ? null : type === 'boolean' ? (value ? 'Yes' : 'No') : (value as string | number))

export interface BuilderResult extends ReportResult {
  /** Underlying rows behind each group (keyed by the group label), for drill-down. */
  groups: Map<string, Record<string, Cell>[]>
  detailColumns: ReportColumn[]
  rowCount: number
}

export function runReport(config: ReportConfig, ctx: BuildContext): BuilderResult {
  if (config.tagIds?.length) ctx = buildContext(scopeByTags(ctx.data, config.tagIds, config.tagMode ?? 'any'), ctx.today, ctx.now)
  const def = datasetDef(config.dataset)
  const fields = new Map(def.fields.map((f) => [f.key, f]))
  const range = configRange(config, ctx.today)
  const dateField = fields.get(def.dateField)!
  const isAllTime = config.range === 'all-time'

  const rows = def.rows(ctx.data).filter((row) => {
    if (!isAllTime) {
      const day = dateField.get(row, ctx)
      if (typeof day !== 'string' || !inRange(day, range)) return false
    }
    return config.filters.every((f) => {
      const field = fields.get(f.field)
      return field ? matches(field.get(row, ctx), f, field.type) : true
    })
  })

  const detailColumns: ReportColumn[] = config.columns.map((key) => {
    const field = fields.get(key)!
    return { key, label: field.label, kind: KIND[field.type] }
  })
  const detailRow = (row: unknown) =>
    Object.fromEntries(config.columns.map((key) => {
      const field = fields.get(key)!
      return [key, toCell(field.get(row, ctx), field.type)]
    }))

  const sortRows = (list: Record<string, Cell>[]) => {
    if (!config.sort) return list
    const { by, dir } = config.sort
    return [...list].sort((a, b) => {
      const x = a[by] ?? null
      const y = b[by] ?? null
      if (x === y) return 0
      if (x === null) return 1
      if (y === null) return -1
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
      return dir === 'asc' ? order : -order
    })
  }

  if (!config.groupBy) {
    const detail = rows.map(detailRow)
    const totals: Record<string, Cell> = {}
    let hasTotals = false
    for (const column of detailColumns) {
      const field = fields.get(column.key)!
      if (field.type === 'money' || field.type === 'number') {
        totals[column.key] = detail.reduce((sum, r) => sum + (typeof r[column.key] === 'number' ? (r[column.key] as number) : 0), 0)
        hasTotals = true
      } else totals[column.key] = null
    }
    if (detailColumns[0] && totals[detailColumns[0].key] === null) totals[detailColumns[0].key] = `Total (${detail.length})`
    return { columns: detailColumns, rows: sortRows(detail), ...(hasTotals ? { totals } : {}), groups: new Map(), detailColumns, rowCount: rows.length }
  }

  const groupField = fields.get(config.groupBy.field)!
  const buckets = new Map<string, unknown[]>()
  for (const row of rows) {
    const key = groupKey(groupField.get(row, ctx), groupField.type, config.groupBy.granularity)
    buckets.set(key, [...(buckets.get(key) ?? []), row])
  }

  const aggregate = (metric: Metric, members: unknown[]): number | null => {
    if (metric.op === 'count') return members.length
    const field = fields.get(metric.field ?? '')
    if (!field) return null
    const values = members.map((m) => field.get(m, ctx)).filter((v) => v !== null && v !== '')
    if (metric.op === 'distinct') return new Set(values.map(String)).size
    const numbers = values.filter((v): v is number => typeof v === 'number')
    if (numbers.length === 0) return null
    switch (metric.op) {
      case 'sum':
        return numbers.reduce((a, b) => a + b, 0)
      case 'avg':
        return Math.round((numbers.reduce((a, b) => a + b, 0) / numbers.length) * 100) / 100
      case 'min':
        return Math.min(...numbers)
      case 'max':
        return Math.max(...numbers)
      default:
        return null
    }
  }

  const groupColumn: ReportColumn = {
    key: 'group',
    label: groupField.label + (groupField.type === 'date' ? ` (${config.groupBy.granularity ?? 'month'})` : ''),
    kind: groupField.type === 'date' && (config.groupBy.granularity === 'day' || config.groupBy.granularity === 'week') ? 'date' : 'text',
  }
  const metricColumns: ReportColumn[] = config.metrics.map((metric, index) => {
    const field = fieldOf(config.dataset, metric.field)
    const kind: ColumnKind = metric.op === 'count' || metric.op === 'distinct' ? 'number' : field ? KIND[field.type] : 'number'
    return { key: metricKey(index), label: metricLabel(config.dataset, metric), kind }
  })

  const grouped = [...buckets.entries()].map(([key, members]) => ({
    group: key,
    ...Object.fromEntries(config.metrics.map((metric, index) => [metricKey(index), aggregate(metric, members)])),
  })) as Record<string, Cell>[]
  const defaultSorted = config.sort ? sortRows(grouped) : grouped.sort((a, b) => String(a['group']).localeCompare(String(b['group'])))

  const totals: Record<string, Cell> = { group: `Total (${rows.length})` }
  config.metrics.forEach((metric, index) => {
    totals[metricKey(index)] = metric.op === 'count' || metric.op === 'sum' || metric.op === 'avg' || metric.op === 'min' || metric.op === 'max' ? aggregate(metric, rows) : null
  })

  return {
    columns: [groupColumn, ...metricColumns],
    rows: defaultSorted,
    totals,
    groups: new Map([...buckets.entries()].map(([key, members]) => [key, members.map(detailRow)])),
    detailColumns,
    rowCount: rows.length,
  }
}

/** Distinct values of a field, for building filter pickers. */
export function fieldValues(config: ReportConfig, fieldKey: string, ctx: BuildContext): string[] {
  const def = datasetDef(config.dataset)
  const field = def.fields.find((f) => f.key === fieldKey)
  if (!field) return []
  return [...new Set(def.rows(ctx.data).map((r) => field.get(r, ctx)).filter((v): v is string => typeof v === 'string' && v !== ''))].sort()
}
