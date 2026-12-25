import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ActivityTrendCard, BudgetVsSpendCard, CategoryBreakdownCard, PipelineSnapshotCard } from '../components/charts'
import { FunnelChart } from '../components/FunnelChart'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { TaskRow } from '../components/TaskRow'
import { Avatar, Badge, Card, CardTitle, EmptyState, PageHeader, ProgressBar, StatCard } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { computeKpis, conversionFunnel, taskBucket } from '../lib/analytics'
import { resolveWidgets, type DashboardWidgetId } from '../lib/dashboardWidgets'
import { formatNumber, formatPercent, NA } from '../lib/format'
import { formatMoney } from '../lib/money'
import { describeRange, formatDateTime } from '../lib/period'
import { useIsMobile } from '../lib/useMediaQuery'

type RangeFilter = ReturnType<typeof useRangeFilter>

function KpiLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="block rounded-xl transition-shadow hover:shadow-md">
      {children}
    </Link>
  )
}

function useMoney() {
  const { data } = useDataset()
  return (minor: number) => formatMoney(minor, data.profile.base_currency)
}

/** Spend vs. overall budget for the whole budgeted months in range, with explicit over-budget wording. */
function BudgetProgressCard({ filter }: { filter: RangeFilter }) {
  const money = useMoney()
  const budget = computeKpis(filter.context).budget
  if (!budget) {
    return (
      <Card>
        <CardTitle>Budget</CardTitle>
        <p className="text-sm text-stone-500">No overall budget covers a whole month in this range.</p>
        <Link to="/budget" className="mt-2 inline-flex min-h-9 items-center text-sm font-medium text-brand-700">
          Set a budget →
        </Link>
      </Card>
    )
  }
  const over = budget.remainingMinor < 0
  const percent = budget.limitMinor > 0 ? Math.round((budget.spentMinor / budget.limitMinor) * 1000) / 10 : null
  return (
    <Link to={`/budget?${filter.query}`} className="block rounded-2xl">
      <Card className="hover:border-stone-300">
        <CardTitle aside={<span className={over ? 'text-sm font-semibold text-danger' : 'text-sm font-medium text-stone-600'}>{percent === null ? '—' : `${percent}%`}</span>}>
          {budget.months === 1 ? 'Monthly budget' : `Budget · ${budget.months} months`}
        </CardTitle>
        <ProgressBar value={budget.spentMinor} max={budget.limitMinor} tone={over ? 'danger' : 'brand'} label="Budget used" />
        <p className="mt-2 text-sm text-stone-600">
          {money(budget.spentMinor)} of {money(budget.limitMinor)} spent ·{' '}
          {over ? <strong className="text-danger">{money(-budget.remainingMinor)} over budget</strong> : `${money(budget.remainingMinor)} left`}
        </p>
      </Card>
    </Link>
  )
}

function KpiWidget({ filter }: { filter: RangeFilter }) {
  const money = useMoney()
  const isMobile = useIsMobile()
  const { query, range, preset } = filter
  const kpis = computeKpis(filter.context)
  const period = describeRange(range)
  return (
    <div className="flex flex-col gap-3 lg:col-span-2">
      <div className="grid grid-cols-2 gap-3 max-[339px]:grid-cols-1 lg:grid-cols-4">
        <KpiLink to="/pipeline">
          <StatCard label="Active connections" value={kpis.activeConnections} detail="Current snapshot" />
        </KpiLink>
        <KpiLink to="/dates?status=planned&range=all-time">
          <StatCard label="Upcoming dates" value={kpis.upcomingDates} detail="Planned, from now on" />
        </KpiLink>
        <KpiLink to={`/budget?${query}`}>
          <StatCard label={preset === 'this-month' ? 'Monthly spend' : 'Spent'} value={money(kpis.totalSpentMinor)} detail={`Actual expenses · ${period}`} />
        </KpiLink>
        <KpiLink to={`/budget?${query}`}>
          <StatCard
            label="Remaining budget"
            value={kpis.budget ? money(kpis.budget.remainingMinor) : NA}
            tone={kpis.budget && kpis.budget.remainingMinor < 0 ? 'warning' : undefined}
            detail={kpis.budget ? (kpis.budget.remainingMinor < 0 ? 'Over budget' : `of ${money(kpis.budget.limitMinor)}`) : 'No budget for this period'}
          />
        </KpiLink>
      </div>
      <BudgetProgressCard filter={filter} />
      <details open={!isMobile} className="group">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-xl px-1 text-sm font-semibold text-stone-700 md:hidden">
          More metrics
          <span className="text-xs font-normal text-stone-500 group-open:hidden">6 more</span>
        </summary>
        <div className="mt-1 grid grid-cols-2 gap-3 max-[339px]:grid-cols-1 md:mt-0 md:grid-cols-3 xl:grid-cols-6">
          <KpiLink to={`/connections?${query}`}>
            <StatCard label="New connections" value={kpis.newConnections} detail={`First contact in ${period}`} />
          </KpiLink>
          <KpiLink to={`/dates?status=completed&${query}`}>
            <StatCard label="Completed dates" value={kpis.completedDates} detail={period} />
          </KpiLink>
          <KpiLink to={`/reports?report=expenses-by-connection&${query}`}>
        <StatCard
          label="Avg cost per completed date"
          value={kpis.avgCostPerCompletedDateMinor === null ? NA : money(kpis.avgCostPerCompletedDateMinor)}
          detail="Date-linked expenses only"
        />
      </KpiLink>
      <KpiLink to={`/reports?report=funnel&${query}`}>
        <StatCard label="First-date rate" value={formatPercent(kpis.firstDateRate)} detail={`Cohort: ${kpis.cohortSize} new in range, dates up to today`} />
      </KpiLink>
      <KpiLink to={`/reports?report=funnel&${query}`}>
        <StatCard label="Repeat dating rate" value={formatPercent(kpis.repeatDatingRate)} detail="2+ dates among those with 1+" />
      </KpiLink>
      <KpiLink to={`/reports?report=funnel&${query}`}>
        <StatCard
          label="Avg days to first date"
          value={formatNumber(kpis.avgDaysToFirstDate, kpis.avgDaysToFirstDate !== null && kpis.avgDaysToFirstDate < 10 ? 1 : 0)}
          detail="From first contact, same cohort"
        />
      </KpiLink>
        </div>
      </details>
    </div>
  )
}

function AgendaWidget({ filter }: { filter: RangeFilter }) {
  const { data, lookups, photoUrls } = useDataset()
  const { now } = filter.context
  const upcoming = data.dates
    .filter((d) => d.status === 'planned' && d.starts_at > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 5)
  const tasks = data.tasks
    .map((task) => ({ task, bucket: taskBucket(task, now, data.profile.timezone) }))
    .filter(({ bucket }) => bucket === 'overdue' || bucket === 'today' || bucket === 'upcoming')
    .sort((a, b) => (a.task.due_at ?? '').localeCompare(b.task.due_at ?? ''))
    .slice(0, 5)
  return (
    <Card className="lg:col-span-2">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <CardTitle aside={<Link to="/dates?status=planned&range=all-time" className="inline-flex min-h-9 items-center text-xs font-medium text-brand-700">View all ›</Link>}>
            Next dates
          </CardTitle>
          {upcoming.length === 0 ? (
            <p className="text-sm text-stone-500">No planned dates.</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {upcoming.map((d) => {
                const connection = lookups.connectionById.get(d.connection_id)
                const name = connection?.display_name ?? 'Unknown'
                return (
                  <li key={d.id}>
                    <Link to={`/connections/${d.connection_id}`} className="flex min-h-14 items-center gap-3 py-2 text-sm">
                      <Avatar name={name} src={connection?.photo_path ? photoUrls[connection.photo_path] : null} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{name}</span>
                        <span className="block truncate text-xs text-stone-500">
                          {[d.venue, formatDateTime(d.starts_at, data.profile.timezone)].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <Badge>Planned</Badge>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="min-w-0">
          <CardTitle aside={<Link to="/tasks?view=all" className="inline-flex min-h-9 items-center text-xs font-medium text-brand-700">All tasks ›</Link>}>Upcoming tasks</CardTitle>
          {tasks.length === 0 ? (
            <p className="text-sm text-stone-500">No open tasks with a due date.</p>
          ) : (
            <ul className="-mx-3 divide-y divide-stone-100">
              {tasks.map(({ task, bucket }) => (
                <TaskRow key={task.id} task={task} bucket={bucket} onError={() => {}} compact />
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  )
}

function FunnelWidget({ filter }: { filter: RangeFilter }) {
  const funnel = conversionFunnel(filter.context)
  return (
    <Card>
      <CardTitle aside={<Link to={`/reports?report=funnel&${filter.query}`} className="inline-flex min-h-10 items-center text-xs font-medium text-brand-700">Details</Link>}>
        Conversion funnel
      </CardTitle>
      <FunnelChart cohort={funnel.cohort} steps={funnel.steps} />
    </Card>
  )
}

function Widget({ id, filter }: { id: DashboardWidgetId; filter: RangeFilter }) {
  switch (id) {
    case 'kpis':
      return <KpiWidget filter={filter} />
    case 'agenda':
      return <AgendaWidget filter={filter} />
    case 'activity':
      return <ActivityTrendCard filter={filter} />
    case 'spending':
      return <BudgetVsSpendCard filter={filter} />
    case 'pipeline':
      return <PipelineSnapshotCard />
    case 'categories':
      return <CategoryBreakdownCard filter={filter} />
    case 'funnel':
      return <FunnelWidget filter={filter} />
    default: {
      const unhandled: never = id
      throw new Error(`Unknown widget: ${String(unhandled)}`)
    }
  }
}

export function DashboardPage() {
  const { data } = useDataset()
  const filter = useRangeFilter()

  if (data.connections.length === 0 && data.expenses.length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
        <EmptyState title="Nothing here yet">Use Quick add to record your first connection, then plan a date or log an expense.</EmptyState>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Overview"
        eyebrow={new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: data.profile.timezone }).format(new Date())}
        actions={<RangePicker filter={filter} />}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {resolveWidgets(data.profile.dashboard_widgets).map((id) => (
          <Widget key={id} id={id} filter={filter} />
        ))}
      </div>
    </>
  )
}
