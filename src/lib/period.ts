/** Inclusive range of local calendar dates, both YYYY-MM-DD. */
export interface DateRange {
  from: string
  to: string
}

export const RANGE_PRESETS = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'last-30-days', label: 'Last 30 days' },
  { value: 'last-3-months', label: 'Last 3 months' },
  { value: 'last-6-months', label: 'Last 6 months' },
  { value: 'last-12-months', label: 'Last 12 months' },
  { value: 'this-year', label: 'This year' },
  { value: 'all-time', label: 'All time' },
  { value: 'custom', label: 'Custom' },
] as const

export type RangePreset = (typeof RANGE_PRESETS)[number]['value']

const ALL_TIME: DateRange = { from: '1900-01-01', to: '9999-12-31' }

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function dateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    formatterCache.set(timeZone, formatter)
  }
  return formatter
}

/** Local calendar date (YYYY-MM-DD) of an instant in the given time zone. */
export function localDate(instant: string | Date, timeZone: string): string {
  const date = typeof instant === 'string' ? new Date(instant) : instant
  return dateFormatter(timeZone).format(date)
}

export function todayIn(timeZone: string, now: Date = new Date()): string {
  return localDate(now, timeZone)
}

export function monthKey(localDay: string): string {
  return localDay.slice(0, 7)
}

export function firstOfMonth(localDay: string): string {
  return `${monthKey(localDay)}-01`
}

export function lastOfMonth(localDay: string): string {
  const [year, month] = localDay.split('-').map(Number) as [number, number]
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${monthKey(localDay)}-${String(days).padStart(2, '0')}`
}

export function addMonths(localDay: string, months: number): string {
  const [year, month] = localDay.split('-').map(Number) as [number, number]
  const date = new Date(Date.UTC(year, month - 1 + months, 1))
  return date.toISOString().slice(0, 10)
}

/** Calendar-day arithmetic on local date strings, independent of DST. */
export function addDays(localDay: string, days: number): string {
  const date = new Date(`${localDay}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function presetRange(preset: Exclude<RangePreset, 'custom'>, today: string): DateRange {
  switch (preset) {
    case 'this-month':
      return { from: firstOfMonth(today), to: lastOfMonth(today) }
    case 'last-month': {
      const start = addMonths(today, -1)
      return { from: start, to: lastOfMonth(start) }
    }
    case 'last-30-days':
      return { from: addDays(today, -29), to: today }
    case 'last-3-months':
      return { from: addMonths(today, -2), to: lastOfMonth(today) }
    case 'last-6-months':
      return { from: addMonths(today, -5), to: lastOfMonth(today) }
    case 'last-12-months':
      return { from: addMonths(today, -11), to: lastOfMonth(today) }
    case 'this-year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }
    case 'all-time':
      return ALL_TIME
    default: {
      const unhandled: never = preset
      throw new Error(`Unknown range preset: ${String(unhandled)}`)
    }
  }
}

export function inRange(localDay: string, range: DateRange): boolean {
  return localDay >= range.from && localDay <= range.to
}

export function isMonthInside(month: string, range: DateRange): boolean {
  return firstOfMonth(month) >= range.from && lastOfMonth(month) <= range.to
}

/** Month keys (YYYY-MM) from start to end inclusive. */
export function monthsBetween(startDay: string, endDay: string): string[] {
  const months: string[] = []
  let cursor = firstOfMonth(startDay)
  const last = firstOfMonth(endDay)
  while (cursor <= last && months.length < 600) {
    months.push(monthKey(cursor))
    cursor = addMonths(cursor, 1)
  }
  return months
}

export function describeRange(range: DateRange): string {
  if (range.from === ALL_TIME.from && range.to === ALL_TIME.to) return 'All time'
  return `${formatDay(range.from)} – ${formatDay(range.to)}`
}

export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000)
}

export function formatDay(localDay: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${localDay}T00:00:00Z`),
  )
}

export function formatMonth(month: string): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(
    new Date(`${month.slice(0, 7)}-01T00:00:00Z`),
  )
}

export function formatDateTime(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(instant),
  )
}

/** Value for <input type="datetime-local"> showing an instant in the given time zone. */
export function toLocalInputValue(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant))
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/** Converts a datetime-local value interpreted in the given time zone to an ISO instant. */
export function fromLocalInputValue(value: string, timeZone: string): string {
  const asUtc = Date.parse(`${value}:00Z`)
  // Offset of the zone at (approximately) that moment; second pass handles DST boundaries.
  let instant = asUtc - zoneOffsetMs(asUtc, timeZone)
  instant = asUtc - zoneOffsetMs(instant, timeZone)
  return new Date(instant).toISOString()
}

function zoneOffsetMs(instant: number, timeZone: string): number {
  const local = toLocalInputValue(new Date(instant).toISOString(), timeZone)
  const seconds = new Date(instant).getUTCSeconds() * 1000 + new Date(instant).getUTCMilliseconds()
  return Date.parse(`${local}:00Z`) + seconds - instant
}
