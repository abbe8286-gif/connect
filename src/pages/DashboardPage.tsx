import { ArrowRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { WorkspaceActions } from '../components/AppShell'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { useDataset } from '../data/DataProvider'
import { computeKpis } from '../lib/analytics'
import { cn } from '../lib/cn'
import { formatNumber, formatPercent, NA } from '../lib/format'
import { formatMoney } from '../lib/money'
import { ProgressView } from './dashboard/ProgressView'
import { TodayView } from './dashboard/TodayView'

const views = [
  { id: 'today', label: 'Today' },
  { id: 'kpis', label: 'KPI cards' },
  { id: 'progress', label: 'Progress' },
] as const

function Metric({ label, value, detail, to, snapshot, warning }: {
  label: string
  value: number | string
  detail: string
  to: string
  snapshot?: boolean
  warning?: boolean
}) {
  return (
    <Link to={to} className={cn(
      'group flex min-w-0 flex-col gap-1 rounded-2xl border px-3 py-2.5 wrap-anywhere transition-colors md:gap-2 md:p-5',
      snapshot ? 'border-brand-800 bg-brand-800 text-white hover:bg-brand-700' : 'border-stone-200 bg-white hover:border-brand-500',
    )}>
      <span className="flex items-center justify-between gap-1 text-[13px] font-medium md:text-sm">
        {label}
        {snapshot && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />}
      </span>
      <strong className={cn('text-[22px] leading-tight font-semibold tracking-tight tabular-nums md:text-[26px]', warning && 'text-danger')}>{value}</strong>
      <span className={cn('mt-auto text-xs', snapshot ? 'text-brand-100' : 'text-stone-500')}>{detail}</span>
    </Link>
  )
}

function KpiCards({ filter }: { filter: ReturnType<typeof useRangeFilter> }) {
  const { context, query, preset } = filter
  const kpis = computeKpis(context)
  const { budget } = kpis
  const money = (minor: number) => formatMoney(minor, context.data.profile.base_currency)
  const funnel = `/reports?report=funnel&${query}`
  const over = budget !== null && budget.remainingMinor < 0
  return (
    <>
      <section aria-label="Current snapshot" className="grid grid-cols-2 gap-2.5 md:gap-4">
        <Metric snapshot label="Active connections" value={kpis.activeConnections} detail="Current snapshot" to="/pipeline" />
        <Metric snapshot label="Upcoming dates" value={kpis.upcomingDates} detail="All future plans" to="/dates?status=planned&range=all-time" />
      </section>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2 md:mt-6">
        <h2 className="text-lg font-semibold tracking-tight">{preset === 'this-month' || preset === 'last-month' ? 'Monthly results' : 'Period results'}</h2>
        <RangePicker filter={filter} />
      </div>
      <section aria-label="Results for the selected period" className="grid grid-cols-2 gap-2.5 md:gap-4 lg:grid-cols-4">
        <Metric label="New connections" value={kpis.newConnections} detail="First contact in period" to={`/connections?${query}`} />
        <Metric label="Completed dates" value={kpis.completedDates} detail="In this period" to={`/dates?status=completed&${query}`} />
        <Metric label={preset === 'this-month' ? 'Monthly spend' : 'Spent'} value={money(kpis.totalSpentMinor)} detail="Actual expenses" to={`/budget?${query}`} />
        <Metric
          label="Remaining budget"
          value={budget ? money(budget.remainingMinor) : NA}
          detail={budget ? `${over ? 'Over budget' : 'Limit'} · ${money(budget.limitMinor)}` : 'No full month budgeted'}
          to={`/budget?${query}`}
          warning={over}
        />
        <Metric
          label="Avg cost per completed date"
          value={kpis.avgCostPerCompletedDateMinor === null ? NA : money(kpis.avgCostPerCompletedDateMinor)}
          detail="Date-linked expenses only"
          to={`/reports?report=expenses-by-connection&${query}`}
        />
        <Metric label="First-date rate" value={formatPercent(kpis.firstDateRate)} detail={`Of ${kpis.cohortSize} new connections`} to={funnel} />
        <Metric label="Repeat dating rate" value={formatPercent(kpis.repeatDatingRate)} detail="2+ dates among those with 1+" to={funnel} />
        <Metric label="Avg days to first date" value={formatNumber(kpis.avgDaysToFirstDate, 1)} detail="From first contact" to={funnel} />
      </section>
      <p className="mt-3 text-xs text-stone-500">
        Dating rates and time to first date follow people first contacted in this period, including dates completed through today.
      </p>
    </>
  )
}

export function DashboardPage() {
  const { data } = useDataset()
  const [params, setParams] = useSearchParams()
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setClock(new Date())
    const timer = window.setInterval(tick, 60_000)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [])
  // Older links with just a reporting range still open the corresponding results.
  const fallback = params.has('range') || params.has('from') ? 'kpis' : 'today'
  const view = views.find((item) => item.id === params.get('view'))?.id ?? fallback
  const filter = useRangeFilter(view === 'progress' ? 'last-3-months' : 'this-month', clock)
  const date = new Intl.DateTimeFormat(undefined, {
    timeZone: data.profile.timezone, weekday: 'short', day: 'numeric', month: 'short',
  }).format(clock)

  return (
    <>
      <header className="mb-4 flex flex-wrap items-center gap-2 md:gap-5">
        <div className="max-[380px]:flex max-[380px]:w-full max-[380px]:items-center max-[380px]:justify-between">
          <h1 className="text-[27px] leading-tight font-semibold tracking-[-0.04em] md:text-[34px]">Home</h1>
          <p className="text-xs text-stone-500 md:text-sm">{date}</p>
        </div>
        <div role="group" aria-label="Home view" className="flex gap-0.5 rounded-[14px] bg-stone-100 p-1 max-md:ml-auto max-[380px]:w-full">
          {views.map(({ id, label }) => (
            <button
              key={id}
              aria-pressed={id === view}
              className={cn(
                'min-h-11 flex-1 rounded-[10px] px-2.5 text-[13px] font-semibold whitespace-nowrap md:px-4 md:text-sm',
                id === view ? 'bg-brand-800 text-white' : 'text-stone-600 hover:bg-brand-100',
              )}
              onClick={() => {
                const next = new URLSearchParams(params)
                next.set('view', id)
                setParams(next, { replace: true })
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <WorkspaceActions placement="home" />
      </header>
      {view === 'today' && <TodayView now={filter.context.now} />}
      {view === 'kpis' && <KpiCards filter={filter} />}
      {view === 'progress' && <ProgressView filter={filter} />}
    </>
  )
}
