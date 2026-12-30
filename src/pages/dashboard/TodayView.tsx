import { ArrowRight, CalendarDays, ChevronRight, Clock3, MapPin, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useQuickAdd } from '../../components/QuickAdd'
import { Avatar, Button, Card, ErrorMessage, Modal, ProgressBar } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { dateDay } from '../../lib/analytics'
import { cn } from '../../lib/cn'
import { activityLabels } from '../../lib/connectionProfile'
import { errorMessage } from '../../lib/format'
import { formatMoney, toMinor } from '../../lib/money'
import { addDays, formatDateTime, formatDay, localDate } from '../../lib/period'
import { todayOverview, type TodayOverview } from '../../lib/today'
import type { DateRecord } from '../../lib/types'
import { Harbour } from './Harbour'

const plansUrl = '/dates?status=planned&range=all-time'
const linkStyle = 'inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline'
const headingStyle = 'text-[17px] leading-tight font-semibold tracking-tight md:text-lg'
const panelStyle = 'px-4 py-2.5 md:px-5 md:py-3'
const dateLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' })

function relativeDay(day: string, today: string) {
  if (day === today) return 'Today'
  if (day === addDays(today, 1)) return 'Tomorrow'
  return dateLabel(day, { month: 'short', day: 'numeric', year: day.slice(0, 4) !== today.slice(0, 4) ? 'numeric' : undefined })
}

function SectionLink({ to, children }: { to: string; children: string }) {
  return <Link to={to} className={linkStyle}>{children}<ChevronRight className="size-4" aria-hidden /></Link>
}

function PlanDetails({ date, onClose }: { date: DateRecord; onClose: () => void }) {
  const { data, lookups } = useDataset()
  const quickAdd = useQuickAdd()
  const person = lookups.connectionById.get(date.connection_id)
  return (
    <Modal title="Date details" open onClose={onClose} confirmDiscard={false}>
      <div className="flex flex-col gap-3 wrap-anywhere">
        <Link to={`/connections/${date.connection_id}`} className="flex min-h-11 items-center justify-between font-semibold text-brand-700">
          {person?.display_name ?? 'View profile'} <ChevronRight aria-hidden className="size-5" />
        </Link>
        <p className="flex items-center gap-2 text-sm"><CalendarDays className="size-4 shrink-0" aria-hidden />{formatDateTime(date.starts_at, data.profile.timezone)}</p>
        {date.venue && <p className="flex items-center gap-2 text-sm"><MapPin className="size-4 shrink-0" aria-hidden />{date.venue}</p>}
        {date.planned_cost !== null && <p className="text-sm text-stone-500">Estimated cost: {formatMoney(toMinor(date.planned_cost), data.profile.base_currency)}</p>}
        {date.notes && <p className="text-sm whitespace-pre-wrap">{date.notes}</p>}
        <Button onClick={() => quickAdd({ kind: 'date', date })}>Edit plan</Button>
        <Button variant="secondary" onClick={() => quickAdd({ kind: 'expense', connectionId: date.connection_id, dateId: date.id })}>Log expense</Button>
      </div>
    </Modal>
  )
}

interface PlanProps {
  overview: TodayOverview
  onOpen: (id: string) => void
}

function NextPlan({ overview: { next, today }, onOpen }: PlanProps) {
  const { data, lookups } = useDataset()
  const quickAdd = useQuickAdd()
  const tz = data.profile.timezone
  const name = next && lookups.connectionById.get(next.connection_id)?.display_name
  const hasPeople = data.connections.some((c) => !c.archived_at)
  const title = next ? `Date with ${name ?? 'a connection'}` : hasPeople ? 'Plan your next date' : 'Start a connection'
  const action = next ? 'View plan' : hasPeople ? 'Plan a date' : 'Add someone'
  return (
    <section className="relative isolate flex min-h-[198px] flex-col items-start justify-center overflow-hidden rounded-[18px] bg-[#124944] p-5 text-white md:min-h-[236px] md:p-7">
      <Harbour />
      <p className="flex items-center gap-2 text-[11px] font-semibold tracking-widest text-brand-100 uppercase">
        <Clock3 className="size-4" aria-hidden />
        {next ? `Up next · ${relativeDay(dateDay(next, tz), today)} ${new Date(next.starts_at).toLocaleTimeString(undefined, { timeZone: tz, timeStyle: 'short' })}` : 'No dates planned'}
      </p>
      <h2 className="mt-3 line-clamp-2 max-w-[63%] text-[clamp(1.5rem,3vw,2.25rem)] leading-tight tracking-tight wrap-anywhere [font-family:Georgia,serif]" title={title}>
        {title}
      </h2>
      {next?.venue && (
        <p className="mt-1.5 flex max-w-[56%] items-center gap-1.5 text-sm text-brand-50">
          <MapPin className="size-4 shrink-0" aria-hidden /><span className="truncate">{next.venue}</span>
        </p>
      )}
      <button
        className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-50 px-4 text-sm font-semibold text-brand-800 hover:bg-white"
        onClick={() => next ? onOpen(next.id) : quickAdd({ kind: hasPeople ? 'date' : 'connection' })}
      >
        {action} <ArrowRight className="size-4" aria-hidden />
      </button>
    </section>
  )
}

function Week({ overview: { days, today, week }, onOpen }: PlanProps) {
  const { data, lookups } = useDataset()
  const quickAdd = useQuickAdd()
  const tz = data.profile.timezone
  const [selected, setSelected] = useState<string | null>(null)
  const visible = selected ? week.filter((item) => dateDay(item, tz) === selected) : week
  return (
    <Card className={panelStyle}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={headingStyle}>Next 7 days</h2>
        {selected ? <button className={linkStyle} onClick={() => setSelected(null)}>Show week</button> : <SectionLink to={plansUrl}>All dates</SectionLink>}
      </div>
      <div className="my-2 grid grid-cols-7">
        {days.map((day) => {
          const count = week.filter((date) => dateDay(date, tz) === day).length
          return (
            <button
              key={day}
              onClick={() => setSelected(day === selected ? null : day)}
              aria-pressed={selected === day}
              aria-current={day === today ? 'date' : undefined}
              aria-label={`${formatDay(day)}, ${count} planned`}
              className={cn('flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl text-sm',
                selected === day ? 'bg-brand-700 text-white' : day === today ? 'bg-brand-100' : 'hover:bg-stone-100')}
            >
              <span className="text-[11px]">{dateLabel(day, { weekday: 'short' })}</span>
              <strong className="font-semibold">{Number(day.slice(-2))}</strong>
              <span className={cn('size-1 rounded-full', count > 0 && 'bg-current')} />
            </button>
          )
        })}
      </div>
      {visible.length ? (
        <ul className="divide-y divide-stone-100">
          {visible.slice(0, 3).map((date) => {
            const day = dateDay(date, tz)
            const time = new Date(date.starts_at).toLocaleTimeString(undefined, { timeZone: tz, timeStyle: 'short' })
            return (
              <li key={date.id}>
                <button onClick={() => onOpen(date.id)} className="flex min-h-[70px] w-full items-center gap-3 rounded-xl text-left hover:bg-stone-50">
                  <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50">
                    <span className="text-[11px] uppercase">{dateLabel(day, { month: 'short' })}</span>
                    <strong className="text-base">{Number(day.slice(-2))}</strong>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{lookups.connectionById.get(date.connection_id)?.display_name}</span>
                    <span className="block truncate text-xs text-stone-500">{[relativeDay(day, today), time, date.venue].filter(Boolean).join(' · ')}</span>
                  </span>
                  <ChevronRight className="size-4 text-stone-500" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="pt-2 text-sm text-stone-500">{selected ? `No plans on ${formatDay(selected)}.` : 'No plans in the next seven days.'}</p>
      )}
      {visible.length > 3 && <SectionLink to={plansUrl}>View all plans</SectionLink>}
      {(selected || !visible.length) && (
        <button className={linkStyle} onClick={() => quickAdd({ kind: 'date', day: selected ?? undefined })}>
          <Plus className="size-4" aria-hidden /> Plan a date
        </button>
      )}
    </Card>
  )
}

function FollowUps({ tasks, today }: Pick<TodayOverview, 'tasks' | 'today'>) {
  const { data, lookups, mutate } = useDataset()
  const quickAdd = useQuickAdd()
  const [lastDone, setLastDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const done = data.tasks.find((task) => task.id === lastDone && task.completed_at)
  async function mark(id: string, complete: boolean) {
    setSaving(true)
    setError(null)
    try {
      await mutate((store) => store.update('tasks', id, { completed_at: complete ? new Date().toISOString() : null }))
      setLastDone(complete ? id : null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card className={panelStyle}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={headingStyle}>Follow-ups <span className="ml-1 rounded-lg bg-stone-100 px-2 py-1 text-xs">{tasks.length}</span></h2>
        <SectionLink to="/tasks?view=all">View all</SectionLink>
      </div>
      <ErrorMessage message={error} />
      <ul className="divide-y divide-stone-100">
        {tasks.slice(0, 3).map(({ task, bucket }) => {
          const person = task.connection_id && lookups.connectionById.get(task.connection_id)
          const due = task.due_at ? relativeDay(localDate(task.due_at, data.profile.timezone), today) : 'No due date'
          return (
            <li key={task.id} className="flex min-h-16 items-center gap-1">
              <label className="-ml-2.5 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <input type="checkbox" className="size-5 cursor-pointer accent-brand-700" aria-label={`Complete ${task.title}`}
                  checked={false} disabled={saving} onChange={() => void mark(task.id, true)} />
              </label>
              <button className="min-h-11 min-w-0 flex-1 text-left hover:underline" onClick={() => quickAdd({ kind: 'task', task })}>
                <span className="block truncate text-sm font-semibold">{task.title}</span>
                <span className="block truncate text-xs text-stone-500">
                  {task.priority === 'high' && 'High priority · '}{person ? person.display_name : 'Personal task'}
                </span>
              </button>
              <span className={cn('max-w-24 text-right text-xs font-medium', bucket === 'overdue' ? 'text-warning' : 'text-stone-500')}
                title={task.due_at ? formatDateTime(task.due_at, data.profile.timezone) : undefined}>
                {bucket === 'overdue' ? 'Overdue' : due}
              </span>
            </li>
          )
        })}
      </ul>
      {done && <div role="status" className="flex items-center justify-between gap-3 text-sm">
        <span className="truncate">Completed: {done.title}</span>
        <button className={linkStyle} disabled={saving} onClick={() => void mark(done.id, false)}>Undo</button>
      </div>}
      {!tasks.length && <button className={linkStyle} onClick={() => quickAdd({ kind: 'task' })}><Plus className="size-4" /> Add follow-up</button>}
    </Card>
  )
}

function MonthlyBudget({ kpis, month }: { kpis: TodayOverview['kpis']; month: string }) {
  const { data } = useDataset()
  const quickAdd = useQuickAdd()
  const money = (amount: number) => formatMoney(amount, data.profile.base_currency)
  const budget = kpis.budget
  const over = budget && budget.remainingMinor < 0
  return (
    <Card className={panelStyle}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={headingStyle}>{month} budget</h2>
        <SectionLink to="/budget">Budget</SectionLink>
      </div>
      <p className="mb-3 text-sm text-stone-500">
        <strong className={cn('mr-1 text-2xl font-semibold tracking-tight wrap-anywhere tabular-nums', over ? 'text-danger' : 'text-stone-900')}>
          {money(budget ? Math.abs(budget.remainingMinor) : kpis.totalSpentMinor)}
        </strong>
        {!budget ? 'spent' : over ? 'over budget' : 'left'}
      </p>
      {budget ? (
        <>
          <ProgressBar value={budget.spentMinor} max={budget.limitMinor} tone={over ? 'danger' : 'brand'} label="Budget used" />
          <div className="mt-2 mb-1 flex flex-wrap justify-between gap-1 text-[13px] text-stone-500">
            <span>{money(budget.spentMinor)} spent</span><span>of {money(budget.limitMinor)}</span>
          </div>
        </>
      ) : <button className={linkStyle} onClick={() => quickAdd({ kind: 'budget' })}>Set a budget <ArrowRight className="size-4" /></button>}
    </Card>
  )
}

function RecentActivity({ recent, today }: Pick<TodayOverview, 'recent' | 'today'>) {
  const { data, lookups, photoUrls } = useDataset()
  const quickAdd = useQuickAdd()
  return (
    <Card className={panelStyle}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={headingStyle}>Recent activity</h2>
        <SectionLink to="/activities?range=all-time">View all</SectionLink>
      </div>
      {!recent.length && <button className={linkStyle} onClick={() => quickAdd({ kind: 'activity' })}><Plus className="size-4" /> Log activity</button>}
      <ul className="divide-y divide-stone-100">
        {recent.map((activity) => {
          const person = lookups.connectionById.get(activity.connection_id)
          const type = activityLabels.get(activity.type)
          return (
            <li key={activity.id}>
              <Link to={`/connections/${activity.connection_id}`} className="flex min-h-16 items-center gap-3 rounded-xl hover:bg-stone-50">
                <Avatar name={person?.display_name ?? 'Unknown'} src={person?.photo_path ? photoUrls[person.photo_path] : null} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{person?.display_name ?? 'Unknown'}</p>
                  <p className="truncate text-xs text-stone-500">{[type, activity.notes].filter(Boolean).join(' · ')}</p>
                </div>
                <span className="text-xs text-stone-500">{relativeDay(localDate(activity.occurred_at, data.profile.timezone), today)}</span>
                <ChevronRight className="size-4 text-stone-500" aria-hidden />
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

export function TodayView({ now }: { now: string }) {
  const { data, lookups } = useDataset()
  const [planId, setPlanId] = useState<string | null>(null)
  const overview = useMemo(() => todayOverview(data, now), [data, now])
  const { today, kpis, activityCount } = overview
  const month = dateLabel(today, { month: 'long' })
  const plan = planId && lookups.dateById.get(planId)
  return (
    <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-[minmax(0,1.47fr)_minmax(19rem,1fr)] lg:gap-5">
      <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-4">
        <NextPlan overview={overview} onOpen={setPlanId} />
        <FollowUps tasks={overview.tasks} today={today} />
        <div className="order-3"><RecentActivity recent={overview.recent} today={today} /></div>
      </div>
      <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-4">
        <div className="order-2 lg:order-none"><Week key={today} overview={overview} onOpen={setPlanId} /></div>
        <MonthlyBudget kpis={kpis} month={month} />
        <Card className={cn(panelStyle, 'order-4')}>
          <div className="flex items-center justify-between gap-2">
            <h2 className={headingStyle}>{month}</h2>
            <SectionLink to="/analytics?range=this-month">Analytics</SectionLink>
          </div>
          <dl className="mb-1 flex justify-between gap-3">
            {[['New connections', kpis.newConnections], ['Dates completed', kpis.completedDates], ['Activities', activityCount]].map(([label, value]) => (
              <div className="flex flex-col-reverse justify-end" key={label}>
                <dt className="text-xs text-stone-500">{label}</dt><dd className="text-2xl font-semibold tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
      {plan && <PlanDetails date={plan} onClose={() => setPlanId(null)} />}
    </div>
  )
}
