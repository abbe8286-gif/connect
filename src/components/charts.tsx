import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useDataset } from '../data/DataProvider'
import { monthlySeries, pipelineDistribution, spendingByCategory } from '../lib/analytics'
import { formatMoney, fromMinor } from '../lib/money'
import { describeRange, formatMonth } from '../lib/period'
import type { Dataset } from '../lib/types'
import { usePrefersReducedMotion } from '../lib/useMediaQuery'
import { rangeQuery, type useRangeFilter } from './RangePicker'
import { Card, CardTitle } from './ui'

type RangeFilter = ReturnType<typeof useRangeFilter>

export const CHART_COLORS = {
  primary: '#337c76',
  secondary: '#6851a1',
  soft: '#bcdad4',
  palette: ['#337c76', '#6851a1', '#c9a227', '#386b9d', '#b4637a', '#5e9e6e', '#8a7f72'],
}

function useMoney() {
  const { data } = useDataset()
  return (minor: number) => formatMoney(minor, data.profile.base_currency)
}

function useMonthlySeries(filter: RangeFilter) {
  return monthlySeries(filter.context).map((p) => ({
    month: formatMonth(p.month),
    'New connections': p.newConnections,
    'Completed dates': p.completedDates,
    Spent: fromMinor(p.spentMinor),
    Budget: p.budgetMinor === null ? null : fromMinor(p.budgetMinor),
  }))
}

export function ActivityTrendCard({ filter, title = 'Activity by month' }: { filter: RangeFilter; title?: string }) {
  const series = useMonthlySeries(filter)
  const animate = !usePrefersReducedMotion()
  return (
    <Card>
      <CardTitle aside={<span className="text-xs text-stone-500">{describeRange(filter.range)}</span>}>{title}</CardTitle>
      {series.length === 0 ? (
        <p className="text-sm text-stone-500">No activity in this range.</p>
      ) : (
        <div
          className="h-56"
          role="img"
          aria-label={`New connections and completed dates per month: ${series.map((p) => `${p.month} ${p['New connections']} new, ${p['Completed dates']} completed`).join('; ')}`}
        >
          <ResponsiveContainer>
            <BarChart data={series}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dee7e5" />
              <XAxis dataKey="month" fontSize={12} tickLine={false} />
              <YAxis allowDecimals={false} fontSize={12} width={28} tickLine={false} axisLine={false} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="New connections" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} isAnimationActive={animate} />
              <Bar dataKey="Completed dates" fill={CHART_COLORS.secondary} radius={[4, 4, 0, 0]} isAnimationActive={animate} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}

export function BudgetVsSpendCard({ filter }: { filter: RangeFilter }) {
  const { data } = useDataset()
  const money = useMoney()
  const series = useMonthlySeries(filter)
  const animate = !usePrefersReducedMotion()
  const tooltip = (value: unknown) => (typeof value === 'number' ? money(Math.round(value * 100)) : String(value))
  const tick = (value: number) => new Intl.NumberFormat(undefined, { notation: 'compact' }).format(value)
  return (
    <Card>
      <CardTitle aside={<span className="text-xs text-stone-500">{data.profile.base_currency}</span>}>Budget vs. spending</CardTitle>
      {series.length === 0 ? (
        <p className="text-sm text-stone-500">No spending in this range.</p>
      ) : (
        <div
          className="h-56"
          role="img"
          aria-label={`Spending per month: ${series.map((p) => `${p.month} ${tooltip(p.Spent)}${p.Budget === null ? ', no budget' : ` of ${tooltip(p.Budget)}`}`).join('; ')}`}
        >
          <ResponsiveContainer>
            <BarChart data={series}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dee7e5" />
              <XAxis dataKey="month" fontSize={12} tickLine={false} />
              <YAxis fontSize={12} width={40} tickFormatter={tick} tickLine={false} axisLine={false} />
              <Tooltip formatter={tooltip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Budget" fill={CHART_COLORS.soft} radius={[4, 4, 0, 0]} isAnimationActive={animate} />
              <Bar dataKey="Spent" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} isAnimationActive={animate} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}

export function PipelineSnapshotCard() {
  const { data } = useDataset()
  const pipeline = pipelineDistribution(data).filter((s) => s.count > 0)
  const max = Math.max(1, ...pipeline.map((s) => s.count))
  return (
    <Card>
      <CardTitle aside={<span className="text-xs text-stone-500">Snapshot</span>}>Pipeline</CardTitle>
      {pipeline.length === 0 ? (
        <p className="text-sm text-stone-500">No connections yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {pipeline.map((stage) => (
            <li key={stage.stageId}>
              <Link
                to={`/connections?stage=${stage.stageId}`}
                className="grid min-h-9 grid-cols-[minmax(0,9rem)_minmax(2rem,1fr)_2rem] items-center gap-2 rounded px-1 py-1 text-sm hover:bg-stone-50"
              >
                <span className="truncate text-stone-600">{stage.name}</span>
                <span className="h-2.5 rounded-full bg-stone-100">
                  <span className="block h-full rounded-full" style={{ width: `${(stage.count / max) * 100}%`, backgroundColor: stage.color }} />
                </span>
                <span className="text-right tabular-nums">{stage.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Donut with an exact-amount legend; each legend row opens the matching expenses. */
export function CategoryBreakdownCard({ filter, connectionId, data: override }: { filter: RangeFilter; connectionId?: string | null; data?: Dataset }) {
  const { data: loaded } = useDataset()
  const data = override ?? loaded
  const money = useMoney()
  const animate = !usePrefersReducedMotion()
  const scoped = connectionId ? { ...data, expenses: data.expenses.filter((e) => e.connection_id === connectionId) } : data
  const categories = spendingByCategory(scoped, filter.range)
  const total = categories.reduce((sum, c) => sum + c.minor, 0)
  const base = `/budget?${rangeQuery(filter.preset, filter.range)}${connectionId ? `&scope=${connectionId}` : ''}`
  return (
    <Card>
      <CardTitle aside={<span className="text-xs text-stone-500">{describeRange(filter.range)}</span>}>Spending by category</CardTitle>
      {categories.length === 0 ? (
        <p className="text-sm text-stone-500">No expenses in this range.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative h-32 w-32 shrink-0" role="img" aria-label={`Total ${money(total)}: ${categories.map((c) => `${c.label} ${money(c.minor)}`).join('; ')}`}>
            <ResponsiveContainer>
              <PieChart>
                <Pie data={categories} dataKey="minor" nameKey="label" innerRadius="62%" outerRadius="100%" paddingAngle={1} stroke="none" isAnimationActive={animate}>
                  {categories.map((c, i) => (
                    <Cell key={c.label} fill={CHART_COLORS.palette[i % CHART_COLORS.palette.length]} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">{money(total)}</span>
          </div>
          <ul className="min-w-0 flex-1 basis-40 text-sm">
            {categories.map((c, i) => (
              <li key={c.label}>
                <Link to={`${base}&category=${encodeURIComponent(c.label)}`} className="flex min-h-9 items-center gap-2 rounded px-1 hover:bg-stone-50">
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: CHART_COLORS.palette[i % CHART_COLORS.palette.length] }} />
                  <span className="min-w-0 flex-1 truncate text-stone-600">{c.label}</span>
                  <span className="tabular-nums font-medium">{money(c.minor)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
