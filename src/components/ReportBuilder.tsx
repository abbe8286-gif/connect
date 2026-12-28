import { TagFilter } from './Tags'
import { Copy, Download, Plus, Save, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell as PieCell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useDataset } from '../data/DataProvider'
import { cn } from '../lib/cn'
import { downloadFile, errorMessage, formatPercent, NA } from '../lib/format'
import { formatMoney } from '../lib/money'
import { describeRange, formatDay, RANGE_PRESETS, todayIn, type RangePreset } from '../lib/period'
import {
  buildContext,
  configRange,
  DATASETS,
  datasetDef,
  defaultConfig,
  fieldValues,
  isIncompleteFilter,
  METRIC_LABELS,
  metricKey,
  OPS_BY_TYPE,
  runReport,
  validateConfig,
  type ChartType,
  type DatasetId,
  type FilterOp,
  type Granularity,
  type MetricOp,
  type ReportConfig,
} from '../lib/reportBuilder'
import { toCsv, type Cell, type ColumnKind, type ReportColumn } from '../lib/reports'
import type { SavedReport } from '../lib/types'
import { useIsMobile } from '../lib/useMediaQuery'
import { Button, Card, EmptyState, ErrorMessage, Input, Modal, Select } from './ui'

const CHART_COLORS = ['#0d9488', '#6366f1', '#a855f7', '#f97316', '#0ea5e9', '#ec4899', '#16a34a', '#a3a3a3']

function renderCell(cell: Cell, kind: ColumnKind, currency: string): string {
  if (cell === null) return kind === 'text' ? '' : NA
  if (typeof cell === 'string') return kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(cell) ? formatDay(cell) : cell
  switch (kind) {
    case 'money':
      return formatMoney(cell, currency)
    case 'percent':
      return formatPercent(cell)
    case 'number':
    case 'text':
    case 'date':
      return Number.isInteger(cell) ? String(cell) : cell.toFixed(2)
    default: {
      const unhandled: never = kind
      return String(unhandled)
    }
  }
}

function ResultTable({
  columns,
  rows,
  totals,
  currency,
  onRowClick,
  activeGroup,
}: {
  columns: ReportColumn[]
  rows: Record<string, Cell>[]
  totals?: Record<string, Cell>
  currency: string
  onRowClick?: (group: string) => void
  activeGroup?: string | null
}) {
  const right = (kind: ColumnKind) => kind === 'money' || kind === 'number' || kind === 'percent'
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn('px-2 py-2 font-medium', right(c.kind) && 'text-right')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((row, index) => {
            const group = typeof row['group'] === 'string' ? row['group'] : null
            return (
              <tr
                key={index}
                className={cn(onRowClick && 'cursor-pointer hover:bg-stone-50', group !== null && group === activeGroup && 'bg-brand-50')}
                onClick={onRowClick && group !== null ? () => onRowClick(group) : undefined}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-2 py-2', right(c.kind) && 'text-right tabular-nums')}>
                    {c.key === 'group' && onRowClick ? (
                      <button className="text-left font-medium text-brand-800 hover:underline">{renderCell(row[c.key] ?? null, c.kind, currency)}</button>
                    ) : (
                      renderCell(row[c.key] ?? null, c.kind, currency)
                    )}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
        {totals && (
          <tfoot className="border-t-2 border-stone-200 font-semibold">
            <tr>
              {columns.map((c) => (
                <td key={c.key} className={cn('px-2 py-2', right(c.kind) && 'text-right tabular-nums')}>
                  {totals[c.key] === null || totals[c.key] === undefined ? '' : renderCell(totals[c.key]!, c.kind, currency)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

export function ReportBuilder({ initialSavedId, onSavedChange }: { initialSavedId: string | null; onSavedChange: (id: string | null) => void }) {
  const { data, mutate } = useDataset()
  const currency = data.profile.base_currency
  const today = todayIn(data.profile.timezone)
  const initial = data.savedReports.find((r) => r.id === initialSavedId) ?? null
  const [savedId, setSavedId] = useState<string | null>(initial?.id ?? null)
  const [name, setName] = useState(initial?.name ?? 'Untitled report')
  const [{ config, warnings }, setState] = useState(() => (initial ? validateConfig(initial.config) : { config: defaultConfig(), warnings: [] as string[] }))
  const [drill, setDrill] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [configOpen, setConfigOpen] = useState(false)
  const isMobile = useIsMobile()

  const ctx = useMemo(() => buildContext(data, today, new Date().toISOString()), [data, today])
  const result = useMemo(() => runReport(config, ctx), [config, ctx])
  const def = datasetDef(config.dataset)
  const fields = def.fields
  const groupable = fields.filter((f) => f.type !== 'number' && f.type !== 'money')
  const groupField = config.groupBy ? fields.find((f) => f.key === config.groupBy!.field) : undefined
  const saved = data.savedReports.find((r) => r.id === savedId) ?? null
  const dirty = saved ? JSON.stringify(validateConfig(saved.config).config) !== JSON.stringify(config) || saved.name !== name : true

  const update = (patch: Partial<ReportConfig>) => {
    setDrill(null)
    setStatus(null)
    setState(({ config: current }) => ({ config: { ...current, ...patch }, warnings: [] }))
  }

  function open(report: SavedReport | null) {
    setDrill(null)
    setStatus(null)
    setError(null)
    setSavedId(report?.id ?? null)
    setName(report?.name ?? 'Untitled report')
    setState(report ? validateConfig(report.config) : { config: defaultConfig(), warnings: [] })
    onSavedChange(report?.id ?? null)
  }

  async function save(asNew: boolean) {
    setError(null)
    const trimmed = name.trim() || 'Untitled report'
    const payload = { name: trimmed, config: config as unknown as Record<string, unknown> }
    try {
      if (saved && !asNew) {
        await mutate((s) => s.update('saved_reports', saved.id, payload))
        setStatus('Saved')
      } else {
        const existing = new Set(data.savedReports.map((r) => r.id))
        let createdId: string | null = null
        await mutate(async (s) => {
          await s.insert('saved_reports', payload)
          const reloaded = await s.loadAll()
          createdId = reloaded.savedReports.find((r) => !existing.has(r.id))?.id ?? null
        })
        setSavedId(createdId)
        onSavedChange(createdId)
        setStatus(asNew && saved ? 'Saved as a copy' : 'Saved')
      }
      setName(trimmed)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function remove() {
    if (!saved || !window.confirm(`Delete the saved report "${saved.name}"?`)) return
    try {
      await mutate((s) => s.remove('saved_reports', saved.id))
      open(null)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  function exportCsv(columns: ReportColumn[], rows: Record<string, Cell>[], totals: Record<string, Cell> | undefined, suffix = '') {
    const range = configRange(config, today)
    const stamp = config.range === 'all-time' ? 'all-time' : `${range.from}_${range.to}`
    const slug = (name.trim() || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    downloadFile(`connect_${slug}${suffix}_${stamp}.csv`, toCsv({ columns, rows, ...(totals ? { totals } : {}) }, currency), 'text/csv;charset=utf-8')
  }

  const chartKey = metricKey(0)
  const chartable = config.groupBy !== null && config.chart !== 'none' && result.rows.length > 0
  const chartData = result.rows.map((r) => ({ name: String(r['group']), value: typeof r[chartKey] === 'number' ? (r[chartKey] as number) : 0 }))
  const chartIsMoney = result.columns[1]?.kind === 'money'
  const chartValue = (v: unknown) => (typeof v === 'number' ? (chartIsMoney ? formatMoney(v, currency) : String(v)) : String(v))
  const sortable = config.groupBy ? result.columns : result.detailColumns
  const drillRows = drill !== null ? (result.groups.get(drill) ?? []) : []
  const range = configRange(config, today)

  const configFields = (
  <div className="grid gap-4 md:mt-4 md:grid-cols-2 xl:grid-cols-3">
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-stone-700">Dataset</span>
      <Select value={config.dataset} onChange={(e) => update({ ...defaultConfig(e.target.value as DatasetId), range: config.range, from: config.from, to: config.to })}>
        {(Object.keys(DATASETS) as DatasetId[]).map((id) => (
          <option key={id} value={id}>
            {DATASETS[id].label}
          </option>
        ))}
      </Select>
    </label>

    <div className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-stone-700">Period ({fields.find((f) => f.key === def.dateField)?.label})</span>
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label="Period"
          value={config.range}
          onChange={(e) => {
            const next = e.target.value as RangePreset
            update(next === 'custom' ? { range: next, from: range.from > '1900-01-01' ? range.from : today, to: range.to < '9999-12-31' ? range.to : today } : { range: next, from: undefined, to: undefined })
          }}
          className="w-auto"
        >
          {RANGE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
        {config.range === 'custom' && (
          <>
            <Input aria-label="From" type="date" value={config.from ?? ''} onChange={(e) => e.target.value && update({ from: e.target.value })} className="w-auto" />
            <Input aria-label="To" type="date" value={config.to ?? ''} onChange={(e) => e.target.value && update({ to: e.target.value })} className="w-auto" />
          </>
        )}
      </div>
    </div>

    <div className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-stone-700">Group by</span>
      <div className="flex gap-2">
        <Select
          aria-label="Group by"
          value={config.groupBy?.field ?? ''}
          onChange={(e) => {
            const field = fields.find((f) => f.key === e.target.value)
            update({
              groupBy: field ? { field: field.key, ...(field.type === 'date' ? { granularity: 'month' as Granularity } : {}) } : null,
              sort: null,
              chart: field ? (config.chart === 'none' ? 'bar' : config.chart) : 'none',
            })
          }}
        >
          <option value="">No grouping (list rows)</option>
          {groupable.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </Select>
        {groupField?.type === 'date' && (
          <Select
            aria-label="Granularity"
            value={config.groupBy?.granularity ?? 'month'}
            onChange={(e) => update({ groupBy: { field: groupField.key, granularity: e.target.value as Granularity } })}
            className="w-auto"
          >
            {(['day', 'week', 'month', 'year'] as const).map((g) => (
              <option key={g} value={g}>
                by {g}
              </option>
            ))}
          </Select>
        )}
      </div>
    </div>

    {config.groupBy ? (
      <div className="flex flex-col gap-1 text-sm md:col-span-2 xl:col-span-1">
        <span className="font-medium text-stone-700">Metrics</span>
        {config.metrics.map((metric, index) => {
          const allowed = fields.filter((f) => (metric.op === 'distinct' ? true : metric.op === 'min' || metric.op === 'max' ? f.type === 'number' || f.type === 'money' : f.type === 'number' || f.type === 'money'))
          return (

            <div key={index} className="flex flex-wrap gap-2">
              <Select
                aria-label={`Metric ${index + 1}`}
                value={metric.op}
                onChange={(e) => {
                  const op = e.target.value as MetricOp
                  const next = [...config.metrics]
                  const numeric = fields.find((f) => f.type === 'money' || f.type === 'number')
                  next[index] = op === 'count' ? { op } : { op, field: op === 'distinct' ? fields[0]!.key : (numeric?.key ?? fields[0]!.key) }
                  update({ metrics: next })
                }}
                className="w-auto"
              >
                {(Object.keys(METRIC_LABELS) as MetricOp[])
                  .filter((op) => op === 'count' || op === 'distinct' || fields.some((f) => f.type === 'money' || f.type === 'number'))
                  .map((op) => (
                    <option key={op} value={op}>
                      {METRIC_LABELS[op]}
                    </option>
                  ))}
              </Select>
              {metric.op !== 'count' && (
                <Select
                  aria-label={`Metric ${index + 1} field`}
                  className="min-w-44 flex-1"
                  value={metric.field}
                  onChange={(e) => {
                    const next = [...config.metrics]
                    next[index] = { op: metric.op, field: e.target.value }
                    update({ metrics: next })
                  }}
                >
                  {allowed.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              )}
              <Button variant="ghost" size="sm" className="h-10" aria-label="Remove metric" disabled={config.metrics.length === 1} onClick={() => update({ metrics: config.metrics.filter((_, i) => i !== index) })}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          )
        })}
        {config.metrics.length < 4 && (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => update({ metrics: [...config.metrics, { op: 'count' }] })}>
            + Add metric
          </Button>
        )}
      </div>
    ) : (
      <fieldset className="flex flex-col gap-1 text-sm md:col-span-2 xl:col-span-1">
        <legend className="mb-1 font-medium text-stone-700">Columns</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {fields.map((f) => (
            <label key={f.key} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={config.columns.includes(f.key)}
                disabled={config.columns.length === 1 && config.columns.includes(f.key)}
                onChange={(e) =>
                  update({ columns: e.target.checked ? fields.map((x) => x.key).filter((k) => k === f.key || config.columns.includes(k)) : config.columns.filter((k) => k !== f.key) })
                }
              />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>
    )}

    <div className="flex flex-col gap-1 text-sm md:col-span-2">
      <span className="flex items-center justify-between font-medium text-stone-700">
        Filters
        {config.filters.length > 0 && (
          <button className="text-xs font-normal text-brand-700 hover:underline" onClick={() => update({ filters: [] })}>
            Reset filters
          </button>
        )}
      </span>
      {config.filters.map((filter, index) => {
        const field = fields.find((f) => f.key === filter.field)!
        const ops = OPS_BY_TYPE[field.type]
        const needsValue = ops.find((o) => o.op === filter.op)?.needsValue ?? false
        const setFilter = (patch: Partial<typeof filter>) => {
          const next = [...config.filters]
          next[index] = { ...filter, ...patch }
          update({ filters: next })
        }
        return (
          <div key={index} className="flex flex-wrap gap-2">
            <Select
              aria-label="Filter field"
              value={filter.field}
              onChange={(e) => {
                const nextField = fields.find((f) => f.key === e.target.value)!
                setFilter({ field: nextField.key, op: OPS_BY_TYPE[nextField.type][0]!.op, value: '' })
              }}
              className="w-auto"
            >
              {fields.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </Select>
            <Select aria-label="Filter operator" value={filter.op} onChange={(e) => setFilter({ op: e.target.value as FilterOp })} className="w-auto">
              {ops.map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </Select>
            {needsValue &&
              (field.type === 'enum' ? (
                <Select aria-label="Filter value" value={filter.value ?? ''} onChange={(e) => setFilter({ value: e.target.value })} className="w-auto">
                  <option value="">Choose…</option>
                  {fieldValues(config, field.key, ctx).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </Select>
              ) : (
                <Input
                  aria-label="Filter value"
                  type={field.type === 'date' ? 'date' : 'text'}
                  inputMode={field.type === 'number' || field.type === 'money' ? 'decimal' : undefined}
                  placeholder={field.type === 'money' ? `Amount in ${currency}` : undefined}
                  value={filter.value ?? ''}
                  onChange={(e) => setFilter({ value: e.target.value })}
                  className="w-auto min-w-32"
                />
              ))}
            <Button variant="ghost" size="sm" className="h-10" aria-label="Remove filter" onClick={() => update({ filters: config.filters.filter((_, i) => i !== index) })}>
              <X className="h-4 w-4" />
            </Button>
            {isIncompleteFilter(filter, field.type) && <span className="self-center text-xs text-amber-700">Choose a value; ignored until then</span>}
          </div>
        )
      })}
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={() => update({ filters: [...config.filters, { field: fields[0]!.key, op: OPS_BY_TYPE[fields[0]!.type][0]!.op, value: '' }] })}
      >
        + Add filter
      </Button>
    </div>

    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="flex flex-col gap-1">
        <span className="font-medium text-stone-700">Sort by</span>
        <Select
          aria-label="Sort by"
          value={config.sort?.by ?? ''}
          onChange={(e) => update({ sort: e.target.value ? { by: e.target.value, dir: config.sort?.dir ?? 'desc' } : null })}
          className="w-auto"
        >
          <option value="">Default</option>
          {sortable.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </Select>
      </label>
      {config.sort && (
        <Select aria-label="Sort direction" value={config.sort.dir} onChange={(e) => update({ sort: { by: config.sort!.by, dir: e.target.value as 'asc' | 'desc' } })} className="w-auto">
          <option value="desc">Descending</option>
          <option value="asc">Ascending</option>
        </Select>
      )}
      <label className="flex flex-col gap-1">
        <span className="font-medium text-stone-700">Chart</span>
        <Select aria-label="Chart" value={config.chart} disabled={!config.groupBy} onChange={(e) => update({ chart: e.target.value as ChartType })} className="w-auto">
          <option value="none">None</option>
          <option value="bar">Bar</option>
          <option value="line">Line</option>
          <option value="donut">Donut</option>
        </Select>
      </label>
    </div>
  </div>
  )

  return (
    <>
      <div className="mb-3 flex items-center gap-2"><span className="text-sm font-medium">Connection scope</span>
        <TagFilter data={data} ids={config.tagIds ?? []} mode={config.tagMode ?? 'any'} onChange={(tagIds, tagMode) => update({ tagIds, tagMode })} />
      </div>
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
            <span className="font-medium text-stone-700">Report name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
          <Select aria-label="Open saved report" value={savedId ?? ''} onChange={(e) => open(data.savedReports.find((r) => r.id === e.target.value) ?? null)} className="w-auto">
            <option value="">{data.savedReports.length ? 'Open a saved report…' : 'No saved reports yet'}</option>
            {[...data.savedReports]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </Select>
          <Button variant="secondary" onClick={() => open(null)}>
            <Plus className="h-4 w-4" /> New
          </Button>
          <Button onClick={() => void save(false)} disabled={!dirty}>
            <Save className="h-4 w-4" /> {saved ? 'Save' : 'Save report'}
          </Button>
          {saved && (
            <>
              <Button variant="secondary" onClick={() => void save(true)}>
                <Copy className="h-4 w-4" /> Duplicate
              </Button>
              <Button variant="ghost" className="text-red-700" onClick={() => void remove()} aria-label="Delete saved report">
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
        {status && <p className="mt-2 text-xs text-brand-700">{status}</p>}
        {warnings.map((w) => (
          <p key={w} className="mt-2 text-xs text-amber-700">
            {w}
          </p>
        ))}
        <ErrorMessage message={error} />

        {isMobile ? (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3">
            <p className="min-w-0 text-sm text-stone-600">
              <span className="block font-medium text-stone-900">{def.label}</span>
              <span className="block truncate text-xs">
                {groupField ? `Grouped by ${groupField.label.toLowerCase()}` : `${config.columns.length} columns`} · {config.filters.length} filter
                {config.filters.length === 1 ? '' : 's'} · {describeRange(range)}
              </span>
            </p>
            <Button variant="secondary" size="sm" onClick={() => setConfigOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" /> Edit
            </Button>
          </div>
        ) : (
          configFields
        )}
      </Card>

      <Card className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-stone-600">
            <strong>{result.rowCount}</strong> {def.label.toLowerCase()} · {describeRange(range)}
            {config.filters.length > 0 && ` · ${config.filters.length} filter${config.filters.length === 1 ? '' : 's'}`}
            {config.groupBy && ' · click a group to see its records'}
          </p>
          <Button variant="secondary" size="sm" disabled={result.rows.length === 0} onClick={() => exportCsv(result.columns, result.rows, result.totals)}>
            <Download className="h-4 w-4" /> CSV
          </Button>
        </div>

        {chartable && (
          <div className="mb-4 h-64" role="img" aria-label={`${result.columns[1]?.label} by ${result.columns[0]?.label}: ${chartData.map((d) => `${d.name} ${chartValue(d.value)}`).join('; ')}`}>
            <ResponsiveContainer>
              {config.chart === 'donut' ? (
                <PieChart>
                  <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={1} onClick={(d) => setDrill(String((d as { name?: string }).name))}>
                    {chartData.map((_, i) => (
                      <PieCell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={chartValue} />
                </PieChart>
              ) : config.chart === 'line' ? (
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" fontSize={12} />
                  <YAxis fontSize={12} width={56} tickFormatter={(v: number) => (chartIsMoney ? String(v / 100) : String(v))} />
                  <Tooltip formatter={chartValue} />
                  <Line dataKey="value" name={result.columns[1]?.label} stroke="#0d9488" strokeWidth={2} />
                </LineChart>
              ) : (
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" fontSize={12} />
                  <YAxis fontSize={12} width={56} tickFormatter={(v: number) => (chartIsMoney ? String(v / 100) : String(v))} />
                  <Tooltip formatter={chartValue} />
                  <Bar dataKey="value" name={result.columns[1]?.label} fill="#0d9488" radius={[4, 4, 0, 0]} onClick={(d) => setDrill(String((d as { name?: string }).name))} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}

        {result.rows.length === 0 ? (
          <EmptyState title="No records match this report" />
        ) : (
          <ResultTable
            columns={result.columns}
            rows={result.rows}
            totals={result.totals}
            currency={currency}
            onRowClick={config.groupBy ? (group) => setDrill(group === drill ? null : group) : undefined}
            activeGroup={drill}
          />
        )}
      </Card>

      {drill !== null && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <strong>{drillRows.length}</strong> records where <strong>{result.columns[0]?.label}</strong> = <strong>{drill}</strong>
              {config.filters.length > 0 && ' (plus the filters above)'}, {describeRange(range)}
            </p>
            <span className="flex gap-1">
              <Button variant="secondary" size="sm" onClick={() => exportCsv(result.detailColumns, drillRows, undefined, `_${drill.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)}>
                <Download className="h-4 w-4" /> CSV
              </Button>
              <Button variant="ghost" size="sm" aria-label="Close drill-down" onClick={() => setDrill(null)}>
                <X className="h-4 w-4" />
              </Button>
            </span>
          </div>
          <ResultTable columns={result.detailColumns} rows={drillRows} currency={currency} />
          <p className="mt-2 text-xs text-stone-500">Columns follow the dataset's default column list; switch grouping off to choose columns.</p>
        </Card>
      )}

      <Modal title="Edit report" open={configOpen} onClose={() => setConfigOpen(false)} confirmDiscard={false}>
        <p className="mb-3 text-xs text-stone-500">Changes apply to the preview immediately. Save the report to keep them.</p>
        {configFields}
        <div className="sticky bottom-0 -mx-5 mt-4 border-t border-stone-100 bg-white px-5 pt-3">
          <Button className="w-full" onClick={() => setConfigOpen(false)}>
            Show {result.rowCount} {def.label.toLowerCase()}
          </Button>
        </div>
      </Modal>
    </div>
    </>
  )
}
