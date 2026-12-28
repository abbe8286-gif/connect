import { SlidersHorizontal, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ActivityTrendCard, BudgetVsSpendCard, CategoryBreakdownCard } from '../components/charts'
import { FunnelChart } from '../components/FunnelChart'
import { TagFilter, readTagFilter, writeTagFilter } from '../components/Tags'
import { scopeByTags } from '../lib/tags'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { Button, Card, CardTitle, Field, Modal, PageHeader, Select, StatCard } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { useIsMobile } from '../lib/useMediaQuery'
import {
  activityByMonth,
  computeKpis,
  connectionSpending,
  conversionFunnel,
  dateOutcomeSummary,
  lastActivityDay,
  sourcePerformance,
  stageDurations,
  type AnalyticsContext,
} from '../lib/analytics'
import { formatNumber, formatPercent, NA } from '../lib/format'
import { formatMoney } from '../lib/money'
import { daysBetween, describeRange, formatDay, formatMonth } from '../lib/period'
import { ACTIVITY_TYPES, type Dataset } from '../lib/types'

const TYPE_COLORS: Record<string, string> = { message: '#0d9488', call: '#6366f1', meeting: '#a855f7', interaction: '#f97316', other: '#a3a3a3' }

/** Restricts the dataset to connections from one source, with their dates, expenses, activities and history. */
function bySource(data: Dataset, source: string): Dataset {
  if (!source) return data
  const ids = new Set(data.connections.filter((c) => (c.source || 'Unspecified') === source).map((c) => c.id))
  const keep = <T extends { connection_id: string | null }>(rows: T[]) => rows.filter((r) => r.connection_id !== null && ids.has(r.connection_id))
  return {
    ...data,
    connections: data.connections.filter((c) => ids.has(c.id)),
    dates: keep(data.dates),
    expenses: keep(data.expenses),
    activities: keep(data.activities),
    tasks: keep(data.tasks),
    stageEvents: data.stageEvents.filter((e) => ids.has(e.connection_id)),
    budgets: [],
  }
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={i === 0 ? 'py-1.5 pr-2 font-medium' : 'px-2 py-1.5 text-right font-medium'}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100 tabular-nums">{children}</tbody>
      </table>
    </div>
  )
}

export function AnalyticsPage() {
  const isMobile = useIsMobile()
  const { data: fullData } = useDataset()
  const filter = useRangeFilter('this-year')
  const [params, setParams] = useSearchParams()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const source = params.get('source') ?? ''
  const tagFilter = readTagFilter(params)
  const data = useMemo(() => bySource(scopeByTags(fullData, tagFilter.ids, tagFilter.mode), source), [fullData, source, tagFilter.ids, tagFilter.mode])
  const tagControl = <TagFilter data={fullData} ids={tagFilter.ids} mode={tagFilter.mode} onChange={(ids, mode) => setParams((p) => writeTagFilter(p, ids, mode), { replace: true })} />
  const context: AnalyticsContext = { ...filter.context, data }
  const currency = data.profile.base_currency
  const money = (minor: number) => formatMoney(minor, currency)
  const period = describeRange(filter.range)

  const funnel = conversionFunnel(context)
  const sources = sourcePerformance(context)
  const outcomes = dateOutcomeSummary(context)
  const activity = activityByMonth(context).map((p) => ({ month: formatMonth(p.month), ...p.byType }))
  const durations = stageDurations(context).filter((r) => r.completedStays > 0 || r.currentCount > 0)
  const spending = connectionSpending(context)
  const inactive = data.connections
    .filter((c) => c.archived_at === null && data.stages.find((s) => s.id === c.stage_id)?.kind === 'active')
    .map((c) => {
      const last = lastActivityDay(data, c.id, filter.today)
      return { connection: c, last, days: daysBetween(last ?? c.first_contact_on, filter.today) }
    })
    .filter((r) => r.days >= 30)
    .sort((a, b) => b.days - a.days)
  const allSources = [...new Set(fullData.connections.map((c) => c.source || 'Unspecified'))].sort()
  const statusTotal = Object.values(outcomes.byStatus).reduce((a, b) => a + b, 0)
  const kpis = computeKpis(context)
  const scopedFilter = { ...filter, context }
  const maxSource = Math.max(1, ...sources.map((s) => s.connections))

  function setSource(value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set('source', value)
        else next.delete('source')
        return next
      },
      { replace: true },
    )
  }

  const sourceSelect = (
    <Select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className="md:w-auto">
      <option value="">All sources</option>
      {allSources.map((s) => (
        <option key={s}>{s}</option>
      ))}
    </Select>
  )

  return (
    <>
      <PageHeader
        title="Analytics"
        eyebrow={isMobile ? undefined : period}
        back={isMobile ? { to: '/more', label: 'More' } : undefined}
        actions={
          <>
            <Button variant="secondary" className="md:hidden" onClick={() => setFiltersOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" /> Filters{source || tagFilter.ids.length ? ' (active)' : ''}
            </Button>
            <div className="hidden items-center gap-2 md:flex">
              {tagControl}
              {sourceSelect}
              <RangePicker filter={filter} />
            </div>
          </>
        }
      />
      {source && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-stone-500">
          <button onClick={() => setSource('')} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-brand-50 px-3 font-medium text-brand-800" aria-label={`Remove source filter ${source}`}>
            Source: {source} <X className="h-3.5 w-3.5" aria-hidden />
          </button>
          Connections from {source} and their records only; general expenses and budgets are excluded.
        </p>
      )}

      <p className="mb-3 text-xs text-stone-500 md:hidden">Period: {period}</p>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="First-date rate"
          value={formatPercent(kpis.firstDateRate)}
          detail={kpis.cohortSize ? `${funnel.steps[3]?.count ?? 0} of ${kpis.cohortSize} new connections` : 'No new connections in range'}
        />
        <StatCard label="Completed dates" value={kpis.completedDates} detail="In the selected range" />
        <StatCard
          label="Repeat dating rate"
          value={formatPercent(kpis.repeatDatingRate)}
          detail={funnel.steps[3]?.count ? `${funnel.steps[4]?.count ?? 0} of ${funnel.steps[3].count} with a first date` : 'Needs a completed first date'}
        />
        <StatCard
          label="Days to first date"
          value={formatNumber(kpis.avgDaysToFirstDate, kpis.avgDaysToFirstDate !== null && kpis.avgDaysToFirstDate < 10 ? 1 : 0)}
          detail="Average, same cohort, up to today"
        />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <ActivityTrendCard filter={scopedFilter} title="New connections & completed dates" />
        <BudgetVsSpendCard filter={scopedFilter} />
      </div>

      <Modal title="Analytics filters" open={filtersOpen} onClose={() => setFiltersOpen(false)} confirmDiscard={false}>
        <div className="flex flex-col gap-3 pb-2">
          {tagControl}
          <Field label="Source">{() => sourceSelect}</Field>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-stone-700">Period</span>
            <RangePicker filter={filter} />
          </div>
          <div className="sticky bottom-0 -mx-5 mt-2 flex gap-2 border-t border-stone-100 bg-white px-5 pt-3">
            <Button variant="secondary" className="flex-1" onClick={() => { setParams((p) => { const next = writeTagFilter(p, [], 'any'); next.delete('source'); return next }, { replace: true }) }}>
              Clear
            </Button>
            <Button className="flex-1" onClick={() => setFiltersOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle aside={<Link to={`/reports?report=funnel&${filter.query}`} className="inline-flex min-h-10 items-center text-xs font-medium text-brand-700">Report</Link>}>
            Conversion funnel · {period}
          </CardTitle>
          <FunnelChart cohort={funnel.cohort} steps={funnel.steps} />
        </Card>

        <Card>
          <CardTitle aside={<span className="text-xs text-stone-500">Cohort: first contact in range</span>}>Source effectiveness</CardTitle>
          {sources.length === 0 ? (
            <p className="text-sm text-stone-500">No new connections in this range.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {sources.map((s) => (
                <li key={s.source}>
                  <Link to={`/connections?source=${encodeURIComponent(s.source)}&${filter.query}`} className="block rounded-lg px-1 py-1.5 hover:bg-stone-50">
                    <span className="grid grid-cols-[minmax(4.5rem,7rem)_minmax(2rem,1fr)_2rem] items-center gap-2 text-sm">
                      <span className="truncate font-medium">{s.source}</span>
                      <span className="h-2.5 rounded-full bg-stone-100">
                        <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(s.connections / maxSource) * 100}%` }} />
                      </span>
                      <span className="text-right tabular-nums">{s.connections}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-stone-500">
                      {s.withFirstDate} with a first date · {formatPercent(s.firstDateRate)} · {money(s.spentMinor)} spent
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-stone-500">Counts and rates describe where you met people, not the people. Ignores the source filter.</p>
        </Card>

        <Card>
          <CardTitle aside={<Link to={`/reports?report=date-outcomes&${filter.query}`} className="inline-flex min-h-10 items-center text-xs font-medium text-brand-700">Report</Link>}>
            Date outcomes · {period}
          </CardTitle>
          {statusTotal === 0 ? (
            <p className="text-sm text-stone-500">No dates in this range.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Table head={['Status', 'Dates', 'Share']}>
                {(['completed', 'cancelled', 'postponed', 'planned'] as const).map((s) => (
                  <tr key={s}>
                    <td className="py-1.5 pr-2">
                      <Link to={`/dates?status=${s}&${filter.query}`} className="capitalize hover:underline">
                        {s}
                      </Link>
                    </td>
                    <td className="px-2 text-right">{outcomes.byStatus[s]}</td>
                    <td className="px-2 text-right">{formatPercent(outcomes.byStatus[s] / statusTotal)}</td>
                  </tr>
                ))}
              </Table>
              <Table head={['Outcome (completed)', 'Dates']}>
                {outcomes.byOutcome.length === 0 ? (
                  <tr>
                    <td className="py-1.5 text-stone-500" colSpan={2}>
                      No completed dates
                    </td>
                  </tr>
                ) : (
                  outcomes.byOutcome.map((o) => (
                    <tr key={o.outcome}>
                      <td className="py-1.5 pr-2">{o.outcome}</td>
                      <td className="px-2 text-right">{o.count}</td>
                    </tr>
                  ))
                )}
              </Table>
            </div>
          )}
        </Card>

        <CategoryBreakdownCard filter={scopedFilter} data={data} />

        <Card>
          <CardTitle aside={<Link to={`/activities?${filter.query}`} className="inline-flex min-h-10 items-center text-xs font-medium text-brand-700">Activities</Link>}>
            Activity by type · {period}
          </CardTitle>
          {activity.length === 0 ? (
            <p className="text-sm text-stone-500">No logged activities in this range.</p>
          ) : (
            <div className="h-56" role="img" aria-label={`Activities per month: ${activityByMonth(context).map((p) => `${formatMonth(p.month)} ${p.total}`).join('; ')}`}>
              <ResponsiveContainer>
                <BarChart data={activity}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={12} width={28} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {ACTIVITY_TYPES.map((t) => (
                    <Bar key={t.value} dataKey={t.value} name={t.label} stackId="a" fill={TYPE_COLORS[t.value]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <CardTitle aside={<span className="text-xs text-stone-500">Snapshot · 30+ days</span>}>Inactive connections</CardTitle>
          {inactive.length === 0 ? (
            <p className="text-sm text-stone-500">Every active connection has had an interaction in the last 30 days.</p>
          ) : (
            <Table head={['Connection', 'Last interaction', 'Days']}>
              {inactive.map((r) => (
                <tr key={r.connection.id}>
                  <td className="py-1.5 pr-2">
                    <Link to={`/connections/${r.connection.id}`} className="hover:underline">
                      {r.connection.display_name}
                    </Link>
                  </td>
                  <td className="px-2 text-right">{r.last ? formatDay(r.last) : 'None'}</td>
                  <td className="px-2 text-right">{r.days}</td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-2 text-xs text-stone-500">Interactions are logged activities and completed dates.</p>
        </Card>

        <Card>
          <CardTitle aside={<Link to="/reports?report=stage-durations" className="inline-flex min-h-10 items-center text-xs font-medium text-brand-700">Report</Link>}>
            Time in stage (history)
          </CardTitle>
          {durations.length === 0 ? (
            <p className="text-sm text-stone-500">No stage history yet.</p>
          ) : (
            <Table head={['Stage', 'Past stays', 'Avg days', 'Now', 'Avg so far']}>
              {durations.map((r) => (
                <tr key={r.stageId}>
                  <td className="py-1.5 pr-2">{r.name}</td>
                  <td className="px-2 text-right">{r.completedStays}</td>
                  <td className="px-2 text-right">{r.avgDays === null ? NA : formatNumber(r.avgDays, 1)}</td>
                  <td className="px-2 text-right">{r.currentCount}</td>
                  <td className="px-2 text-right">{r.avgCurrentDays === null ? NA : formatNumber(r.avgCurrentDays, 1)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle aside={<Link to={`/reports?report=expenses-by-connection&${filter.query}`} className="inline-flex min-h-10 items-center text-xs font-medium text-brand-700">Report</Link>}>
            Expenses by connection · {period}
          </CardTitle>
          {spending.length === 0 ? (
            <p className="text-sm text-stone-500">No connection-linked spending or completed dates in this range.</p>
          ) : (
            <Table head={['Connection', 'Completed dates', 'Spent', 'Avg per completed date']}>
              {spending.map((r) => (
                <tr key={r.connection.id}>
                  <td className="py-1.5 pr-2">
                    <Link to={`/connections/${r.connection.id}`} className="hover:underline">
                      {r.connection.display_name}
                    </Link>
                  </td>
                  <td className="px-2 text-right">{r.completedDates}</td>
                  <td className="px-2 text-right">{money(r.spentMinor)}</td>
                  <td className="px-2 text-right">{r.avgPerCompletedDateMinor === null ? NA : money(r.avgPerCompletedDateMinor)}</td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-2 text-xs text-stone-500">Alphabetical on purpose: spending records your outgoings and is never used to rank anyone.</p>
        </Card>
      </div>
    </>
  )
}
