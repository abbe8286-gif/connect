import { ArrowUpRight, CalendarPlus, ListPlus, MessageSquarePlus, Receipt, Shuffle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useDataset } from '../data/DataProvider'
import { cn } from '../lib/cn'
import { connectionProfile, inactiveDaysFor, type ConnectionProfile } from '../lib/connectionProfile'
import { formatMoney, toMinor } from '../lib/money'
import { formatDateTime, formatDay } from '../lib/period'
import type { Connection } from '../lib/types'
import { useQuickAdd } from './QuickAdd'
import { ConnectionTagChips } from './Tags'
import { TaskRow } from './TaskRow'
import { Avatar, Badge, Button, Card, CardTitle, ErrorMessage } from './ui'

export function ProfileHeader({ profile, onEditTags }: { profile: ConnectionProfile; onEditTags?: () => void }) {
  const { data, lookups, photoUrls } = useDataset()
  const quickAdd = useQuickAdd()
  const { connection, lastActivity, today } = profile
  const stage = lookups.stageById.get(connection.stage_id)
  const inactiveDays = inactiveDaysFor(connection, stage, lastActivity, today)
  const metadata = [connection.source, connection.city, `First contact ${formatDay(connection.first_contact_on)}`]

  return (
    <div className={cn('flex flex-col items-center gap-2 text-center wrap-anywhere', onEditTags && 'md:flex-row md:gap-4 md:text-left')}>
      <Avatar name={connection.display_name} src={connection.photo_path ? photoUrls[connection.photo_path] : null} size={onEditTags ? 'xl' : 'lg'} />
      <div className={cn('flex min-w-0 max-w-full flex-col items-center gap-1.5', onEditTags && 'md:items-start')}>
        <h2 className="text-2xl font-semibold tracking-tight">{connection.display_name}</h2>
        <p className="text-sm text-stone-500">{metadata.filter(Boolean).join(' · ')}</p>
        <div className={cn('flex max-w-full flex-wrap items-center justify-center gap-2', onEditTags && 'md:justify-start')}>
          {stage && <Badge color={stage.color}>{stage.name}</Badge>}
          {connection.archived_at && <Badge>Archived</Badge>}
          {inactiveDays !== null && <Badge color="#a65a14">Inactive {inactiveDays} days</Badge>}
          <Button variant="ghost" className="px-2 text-sm text-brand-700" onClick={() => quickAdd({ kind: 'stage', connection })}>
            <Shuffle className="h-4 w-4" aria-hidden /> Change stage
          </Button>
        </div>
        <div className={cn('flex max-w-full flex-wrap items-center justify-center gap-2 empty:hidden', onEditTags && 'md:justify-start')}>
          <ConnectionTagChips data={data} id={connection.id} />
          {onEditTags && <Button size="sm" variant="ghost" onClick={onEditTags}>Edit tags</Button>}
        </div>
      </div>
    </div>
  )
}

const actions = [
  { kind: 'date', label: 'Plan date', icon: CalendarPlus },
  { kind: 'activity', label: 'Log activity', icon: MessageSquarePlus },
  { kind: 'task', label: 'Add task', icon: ListPlus },
  { kind: 'expense', label: 'Log expense', icon: Receipt },
] as const

export function ProfileActions({ connectionId }: { connectionId: string }) {
  const quickAdd = useQuickAdd()
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
        {actions.map(({ kind, label, icon: Icon }) => (
          <Button
            key={kind}
            variant={kind === 'date' ? 'primary' : 'secondary'}
            className="h-auto min-h-11 min-w-0 px-2 py-2 text-sm leading-tight max-[359px]:text-xs md:h-auto"
            onClick={() => quickAdd({ kind, connectionId })}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden /> {label}
          </Button>
        ))}
      </div>
    </div>
  )
}

export function ProfileOverview({
  profile,
  onError,
  onShowTasks,
}: {
  profile: ConnectionProfile
  onError: (message: string | null) => void
  onShowTasks?: () => void
}) {
  const { data } = useDataset()
  const quickAdd = useQuickAdd()
  const { nextDate, latestInteraction, openTasks } = profile
  const tz = data.profile.timezone
  const cardStyle = cn('wrap-anywhere', !onShowTasks && 'rounded-none border-0 border-t p-0 pt-3 shadow-none')
  const tasksLink = 'inline-flex min-h-9 items-center text-xs font-medium text-brand-700 hover:underline'

  return (
    <>
      <Card className={cardStyle}>
        <CardTitle>Next date</CardTitle>
        {nextDate ? (
          <button className="w-full text-left" onClick={() => quickAdd({ kind: 'date', date: nextDate })}>
            <span className="block font-medium">{nextDate.venue ?? 'Date'}</span>
            <span className="block text-sm text-stone-500">{formatDateTime(nextDate.starts_at, tz)}</span>
            {nextDate.planned_cost !== null && (
              <span className="block text-xs text-stone-500">Planned ~{formatMoney(toMinor(nextDate.planned_cost), data.profile.base_currency)} (estimate)</span>
            )}
          </button>
        ) : (
          <p className="text-sm text-stone-500">None planned.</p>
        )}
      </Card>
      <Card className={cardStyle}>
        <CardTitle>Most recent interaction</CardTitle>
        {latestInteraction ? (
          <>
            <p className={cn('text-sm font-medium', !onShowTasks && 'line-clamp-3')}>{latestInteraction.label}</p>
            <p className="text-xs text-stone-500">{formatDateTime(latestInteraction.at, tz)}</p>
          </>
        ) : (
          <p className="text-sm text-stone-500">No interactions logged yet.</p>
        )}
      </Card>
      <Card className={cardStyle}>
        <CardTitle
          aside={onShowTasks ? (
            <button className={tasksLink} onClick={onShowTasks}>All tasks ›</button>
          ) : (
            <Link className={tasksLink} to={`/connections/${profile.connection.id}?tab=tasks`}>All tasks ›</Link>
          )}
        >
          {onShowTasks ? 'Upcoming tasks' : `Open tasks (${openTasks.length})`}
        </CardTitle>
        {openTasks.length === 0 ? (
          <p className="text-sm text-stone-500">No open tasks.</p>
        ) : (
          <ul className="-mx-3 divide-y divide-stone-100">
            {openTasks.slice(0, 3).map(({ task, bucket }) => (
              <TaskRow key={task.id} task={task} bucket={bucket} onError={onError} compact />
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

export function QuickProfile({ connection }: { connection: Connection }) {
  const { data } = useDataset()
  const [error, setError] = useState<string | null>(null)
  const profile = connectionProfile(data, connection)

  return (
    <div className="flex flex-col gap-3">
      <ProfileHeader profile={profile} />
      <ProfileActions connectionId={connection.id} />
      <Link to={`/connections/${connection.id}`} className="inline-flex min-h-11 items-center justify-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
        View full profile <ArrowUpRight className="h-4 w-4" aria-hidden />
      </Link>
      <ErrorMessage message={error} />
      <ProfileOverview profile={profile} onError={setError} />
      <dl className="flex flex-wrap justify-between gap-3 border-t border-stone-200 pt-3 text-sm">
        <div>
          <dt className="text-stone-500">Completed dates</dt>
          <dd className="font-medium">{profile.completed.length}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Last activity</dt>
          <dd className="font-medium">{profile.lastActivity ? formatDay(profile.lastActivity) : '—'}</dd>
        </div>
      </dl>
    </div>
  )
}
