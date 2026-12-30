import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useDataset } from '../data/DataProvider'
import type { AnalyticsContext } from '../lib/analytics'
import { describeRange, presetRange, RANGE_PRESETS, todayIn, type DateRange, type RangePreset } from '../lib/period'
import { Input, Select } from './ui'

function isDay(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const day = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value
}

function isPreset(value: string | null): value is Exclude<RangePreset, 'custom'> {
  return value !== 'custom' && RANGE_PRESETS.some((p) => p.value === value)
}

/** Date range kept in the URL (?range=… or ?from=…&to=…) so filtered views are linkable. */
export function useRangeFilter(defaultPreset: Exclude<RangePreset, 'custom'> = 'this-month', clock?: Date) {
  const { data } = useDataset()
  const [params, setParams] = useSearchParams()
  const today = todayIn(data.profile.timezone, clock)
  const from = params.get('from')
  const to = params.get('to')
  const rawPreset = params.get('range')
  const preset: RangePreset = isDay(from) && isDay(to) && from <= to ? 'custom' : isPreset(rawPreset) ? rawPreset : defaultPreset

  const range: DateRange = useMemo(() => {
    if (preset === 'custom') return { from: from!, to: to! }
    return presetRange(preset, today)
  }, [preset, from, to, today])

  function setPreset(next: RangePreset) {
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        updated.delete('from')
        updated.delete('to')
        updated.delete('range')
        if (next === 'custom') {
          updated.set('from', range.from > '1900-01-01' ? range.from : today)
          updated.set('to', range.to < '9999-12-31' ? range.to : today)
        } else {
          updated.set('range', next)
        }
        return updated
      },
      { replace: true },
    )
  }

  function setCustom(next: DateRange) {
    if (next.from > next.to) return
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        updated.delete('range')
        updated.set('from', next.from)
        updated.set('to', next.to)
        return updated
      },
      { replace: true },
    )
  }

  const context: AnalyticsContext = useMemo(
    () => ({ data, range, today, now: (clock ?? new Date()).toISOString() }),
    [data, range, today, clock],
  )

  return { range, preset, today, setPreset, setCustom, context, query: rangeQuery(preset, range) }
}

export function rangeQuery(preset: RangePreset, range: DateRange): string {
  return preset === 'custom' ? `from=${range.from}&to=${range.to}` : `range=${preset}`
}

export function RangePicker({ filter }: { filter: ReturnType<typeof useRangeFilter> }) {
  const { preset, range, setPreset, setCustom } = filter
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="Date range"
        value={preset}
        onChange={(e) => setPreset(e.target.value as RangePreset)}
        className="w-auto"
      >
        {RANGE_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </Select>
      {preset === 'custom' ? (
        <>
          <Input
            aria-label="From"
            type="date"
            value={range.from}
            max={range.to}
            onChange={(e) => e.target.value && setCustom({ from: e.target.value, to: range.to })}
            className="w-auto"
          />
          <Input
            aria-label="To"
            type="date"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && setCustom({ from: range.from, to: e.target.value })}
            className="w-auto"
          />
        </>
      ) : (
        preset !== 'all-time' && <span className="text-xs text-stone-500">{describeRange(range)}</span>
      )}
    </div>
  )
}
