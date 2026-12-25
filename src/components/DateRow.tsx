import { Link } from 'react-router'
import { useDataset } from '../data/DataProvider'
import { formatMoney, sumMinor, toMinor } from '../lib/money'
import type { DateRecord } from '../lib/types'
import { STATUS_COLORS } from './CalendarView'
import { useQuickAdd } from './QuickAdd'
import { Badge, Button } from './ui'

/** One date with a calendar tile; planned cost is shown as an estimate, completed dates show actual linked spending. */
export function DateRow({ date }: { date: DateRecord }) {
  const { data, lookups } = useDataset()
  const quickAdd = useQuickAdd()
  const tz = data.profile.timezone
  const currency = data.profile.base_currency
  const instant = new Date(date.starts_at)
  const month = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: tz }).format(instant)
  const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', timeZone: tz }).format(instant)
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: tz }).format(instant)
  const name = lookups.connectionById.get(date.connection_id)?.display_name ?? 'Unknown'
  const spent = sumMinor(
    data.expenses.filter((e) => e.date_id === date.id),
    (e) => e.base_amount,
  )
  const stale = date.status === 'planned' && date.starts_at < new Date().toISOString()

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <span aria-hidden className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50 leading-none text-brand-800">
        <span className="text-[10px] font-semibold uppercase">{month}</span>
        <span className="text-lg font-semibold">{day}</span>
      </span>
      <button className="min-w-0 flex-1 text-left" onClick={() => quickAdd({ kind: 'date', date })} aria-label={`Open date with ${name}, ${time}`}>
        <span className="block truncate text-sm font-semibold">
          {name}
          {date.venue && <span className="font-normal text-stone-500"> · {date.venue}</span>}
        </span>
        <span className="block truncate text-xs text-stone-500">
          {time}
          {date.status === 'completed' && date.outcome ? ` · ${date.outcome}` : ''}
          {' · '}
          {date.status === 'completed' || spent > 0
            ? `Actual ${formatMoney(spent, currency)}`
            : date.planned_cost !== null
              ? `Planned ~${formatMoney(toMinor(date.planned_cost), currency)}`
              : 'No estimate'}
        </span>
        {stale && <span className="block text-xs font-medium text-warning">Past date still planned · update status</span>}
      </button>
      <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
        <Badge color={STATUS_COLORS[date.status]}>{date.status === 'planned' ? 'Planned' : date.status[0]!.toUpperCase() + date.status.slice(1)}</Badge>
        {date.status === 'completed' && (
          <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => quickAdd({ kind: 'expense', dateId: date.id })} aria-label={`Add expense for date with ${name}`}>
            + Expense
          </Button>
        )}
      </span>
      <Link to={`/connections/${date.connection_id}`} className="sr-only">
        Open {name}
      </Link>
    </li>
  )
}
