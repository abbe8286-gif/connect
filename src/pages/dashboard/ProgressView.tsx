import { ArrowUpRight, SlidersHorizontal } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Area, Bar, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ActivityTrendCard, BudgetVsSpendCard, CategoryBreakdownCard, CHART_COLORS, PipelineSnapshotCard } from '../../components/charts'
import { FunnelChart } from '../../components/FunnelChart'
import { RangePicker, type useRangeFilter } from '../../components/RangePicker'
import { Card, CardTitle } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { conversionFunnel, sourcePerformance } from '../../lib/analytics'
import { graphRows, resolveWidgets, WIDGET_LABELS, type DashboardWidgetId } from '../../lib/dashboardWidgets'
import { formatNumber, formatPercent } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { describeRange } from '../../lib/period'
import { progressComparison, progressSeries, type ProgressPoint } from '../../lib/progress'
import { usePrefersReducedMotion } from '../../lib/useMediaQuery'

type RangeFilter = ReturnType<typeof useRangeFilter>
type Series = ReturnType<typeof progressSeries>

function DrillLink({ to, label, graph }: { to: string; label: string; graph: DashboardWidgetId }) {
  return (
    <Link to={to} className="inline-flex min-h-9 shrink-0 items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
      {label}<span className="sr-only">: {WIDGET_LABELS.get(graph)}</span>
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  )
}

function Changes({ filter, widgets }: { filter: RangeFilter; widgets: DashboardWidgetId[] }) {
  const change = useMemo(() => progressComparison(filter.context), [filter.context])
  const activity = widgets.includes('activity')
  const spending = widgets.includes('spending')
  if (!change || (!activity && !spending)) return null
  const delta = (value: number, baseline: number, amount = String(value)) => {
    const absolute = value > 0 ? `+${amount}` : amount
    return baseline > 0 ? `${absolute} (${formatPercent(value / baseline)})` : absolute
  }
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-900">
      <span>Change: {describeRange(change.current)} vs. {describeRange(change.previous)}</span>
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-medium tabular-nums">
        {activity && <span>New connections {delta(change.newConnections, change.baseline.newConnections)}</span>}
        {activity && <span>Completed dates {delta(change.completedDates, change.baseline.completedDates)}</span>}
        {spending && <span>Spending {delta(change.spentMinor, change.baseline.totalSpentMinor, formatMoney(change.spentMinor, filter.context.data.profile.base_currency))}</span>}
      </div>
    </div>
  )
}

function CohortTrend({ id, points, query }: { id: 'rates' | 'days'; points: ProgressPoint[]; query: string }) {
  const animate = !usePrefersReducedMotion()
  const rates = id === 'rates'
  const title = WIDGET_LABELS.get(id)
  const hasData = points.some((p) => (rates ? p.firstDateRate : p.avgDaysToFirstDate) !== null)
  const describe = (p: ProgressPoint) => rates
    ? `${p.label}: first ${formatPercent(p.firstDateRate)}, repeat ${formatPercent(p.repeatDatingRate)}`
    : `${p.label}: ${formatNumber(p.avgDaysToFirstDate, 1)}`
  const format = (value: unknown) => {
    if (typeof value !== 'number') return 'N/A'
    return rates ? formatPercent(value) : `${formatNumber(value, 1)} days`
  }
  return (
    <Card>
      <CardTitle aside={<DrillLink graph={id} to={`/analytics?${query}`} label="Analytics" />}>{title}</CardTitle>
      {!hasData ? (
        <p className="text-sm text-stone-500">
          {rates ? 'No new connections in this range.' : 'No completed first dates for connections first contacted in this range.'}
        </p>
      ) : (
        <>
          <div className="h-56" role="img" aria-label={`${title} by first contact: ${points.map(describe).join('; ')}`}>
            <ResponsiveContainer>
              <LineChart data={points} margin={{ left: 0, right: 12, top: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dee7e5" />
                <XAxis dataKey="label" tickLine={false} fontSize={12} />
                <YAxis
                  width={rates ? 42 : 32}
                  fontSize={12}
                  domain={rates ? [0, 1] : [0, 'auto']}
                  tickFormatter={rates ? formatPercent : undefined}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip formatter={format} isAnimationActive={animate} />
                {rates && <Legend wrapperStyle={{ fontSize: 12 }} />}
                <Line
                  dataKey={rates ? 'firstDateRate' : 'avgDaysToFirstDate'}
                  name={rates ? 'First date' : 'Average'}
                  stroke={CHART_COLORS.primary}
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                  isAnimationActive={animate}
                />
                {rates && (
                  <Line
                    dataKey="repeatDatingRate"
                    name="Repeat date"
                    stroke={CHART_COLORS.secondary}
                    strokeDasharray="5 4"
                    strokeWidth={2.5}
                    dot={{ r: 2.5 }}
                    isAnimationActive={animate}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-stone-500">
            {rates
              ? 'By first contact, through today. First: 1+ completed dates among new connections. Repeat: 2+ among those with a first date.'
              : 'From first contact to the first completed date, grouped by first contact. Gaps mean no first dates yet.'}
          </p>
        </>
      )}
    </Card>
  )
}

function SourceCard({ filter }: { filter: RangeFilter }) {
  const rows = sourcePerformance(filter.context)
  return (
    <Card>
      <CardTitle aside={<DrillLink graph="sources" to={`/reports?report=sources&${filter.query}`} label="Report" />}>
        {WIDGET_LABELS.get('sources')}
      </CardTitle>
      {rows.length === 0 ? (
        <p className="text-sm text-stone-500">No new connections in this range.</p>
      ) : (
        <>
          <p className="mb-2 text-xs text-stone-500">New connections with a completed first date by today.</p>
          <ul aria-label="First-date rate by source" className="divide-y divide-stone-100">
            {rows.map((row) => (
              <li key={row.source}>
                <Link
                  to={`/analytics?${filter.query}&source=${encodeURIComponent(row.source)}`}
                  className="grid min-h-11 grid-cols-[minmax(0,1fr)_minmax(2rem,1.25fr)_auto] items-center gap-3 rounded-lg px-1 text-sm hover:bg-stone-50"
                >
                  <span className="truncate font-medium" title={row.source}>{row.source}</span>
                  <span aria-hidden className="h-2.5 rounded-full bg-stone-100">
                    <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(row.firstDateRate ?? 0) * 100}%` }} />
                  </span>
                  <span className="text-right text-xs tabular-nums">
                    {row.withFirstDate} of {row.connections} <strong className="inline-block w-10">{formatPercent(row.firstDateRate)}</strong>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function EventTrend({ id, series }: { id: 'movement' | 'follow-ups'; series: Series }) {
  const animate = !usePrefersReducedMotion()
  const { stages } = series
  const movement = id === 'movement'
  const points = movement ? series.points : series.duePoints
  const hasData = movement ? stages.length > 0 : points.some((p) => p.completed || p.open)
  const describe = (p: ProgressPoint) => movement
    ? `${p.label}: ${stages.map((s) => `${s.name} ${p.entries.get(s.id) ?? 0}`).join(', ')}`
    : `${p.label}: ${p.completed} completed, ${p.open} open`
  const title = WIDGET_LABELS.get(id)
  return (
    <Card>
      <CardTitle aside={movement
        ? <DrillLink graph={id} to="/reports?report=stage-durations" label="Durations" />
        : <DrillLink graph={id} to="/reports?report=tasks" label="All tasks" />
      }>
        {title}
      </CardTitle>
      {!hasData ? (
        <p className="text-sm text-stone-500">{movement ? 'No stage entries in this range.' : 'No follow-ups due in this range.'}</p>
      ) : (
        <>
          <div className="h-56" role="img" aria-label={`${movement ? 'Stage entries' : title}: ${points.map(describe).join('; ')}`}>
            <ResponsiveContainer>
              <ComposedChart data={points} maxBarSize={56}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dee7e5" />
                <XAxis dataKey="label" tickLine={false} fontSize={12} />
                <YAxis allowDecimals={false} width={32} tickLine={false} axisLine={false} fontSize={12} />
                <Tooltip isAnimationActive={animate} />
                {movement ? stages.map((s) => {
                  const props = {
                    stackId: 'entries',
                    name: s.name,
                    dataKey: (p: ProgressPoint) => p.entries.get(s.id) ?? 0,
                    fill: s.color,
                    isAnimationActive: animate,
                  }
                  // A single period has no area between points. Show its stacked totals instead.
                  return points.length === 1 ? <Bar key={s.id} {...props} /> : (
                    <Area key={s.id} {...props} stroke={s.color} fillOpacity={0.6} />
                  )
                }) : (
                  <>
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar stackId="due" dataKey="completed" name="Completed" fill={CHART_COLORS.primary} isAnimationActive={animate} />
                    <Bar stackId="due" dataKey="open" name="Open" fill={CHART_COLORS.secondary} radius={[4, 4, 0, 0]} isAnimationActive={animate} />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {movement && (
            <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-stone-600">
              {stages.map((s) => (
                <li key={s.id} className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
                  <span className="break-words">{s.name}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-stone-500">
            {movement ? 'Stage entries, including initial placements and returns. One connection can count more than once.' : 'Current status by due date. Follow-ups without a due date are excluded.'}
          </p>
        </>
      )}
    </Card>
  )
}

function Graph({ id, series, filter }: { id: DashboardWidgetId; series: Series; filter: RangeFilter }) {
  const { query } = filter
  switch (id) {
    case 'activity':
      return (
        <ActivityTrendCard
          filter={filter}
          points={series.points}
          title={WIDGET_LABELS.get(id)}
          aside={<DrillLink graph={id} to={`/analytics?${query}`} label="Analytics" />}
        />
      )
    case 'rates':
    case 'days':
      return <CohortTrend id={id} points={series.points} query={query} />
    case 'spending':
      return <BudgetVsSpendCard filter={filter} aside={<DrillLink graph={id} to={`/reports?report=budget-variance&${query}`} label="Report" />} />
    case 'sources':
      return <SourceCard filter={filter} />
    case 'follow-ups':
    case 'movement':
      return <EventTrend id={id} series={series} />
    case 'funnel':
      return (
        <Card>
          <CardTitle aside={<DrillLink graph={id} to={`/reports?report=funnel&${query}`} label="Report" />}>{WIDGET_LABELS.get(id)}</CardTitle>
          <FunnelChart {...conversionFunnel(filter.context)} />
        </Card>
      )
    case 'pipeline':
      return <PipelineSnapshotCard />
    case 'categories':
      return <CategoryBreakdownCard filter={filter} />
    default: {
      const unhandled: never = id
      throw new Error(`Unknown progress graph: ${String(unhandled)}`)
    }
  }
}

export function ProgressView({ filter }: { filter: RangeFilter }) {
  const { data } = useDataset()
  const widgets = resolveWidgets(data.profile.dashboard_widgets)
  const series = useMemo(() => progressSeries(filter.context), [filter.context])
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <RangePicker filter={filter} />
        <Link to="/settings/dashboard" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          Customize graphs
        </Link>
      </div>
      <Changes filter={filter} widgets={widgets} />
      {series.weekly && <p className="mb-3 text-xs text-stone-500">Weekly trends use the start date of each week. Spending stays monthly.</p>}
      <div className="grid gap-4">
        {graphRows(widgets).map((row) => (
          <div key={row[0]} className={row.length === 2 ? 'grid min-w-0 gap-4 lg:grid-cols-2' : 'min-w-0'}>
            {row.map((id) => <Graph key={id} id={id} series={series} filter={filter} />)}
          </div>
        ))}
      </div>
    </>
  )
}
