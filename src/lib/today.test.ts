import { describe, expect, it } from 'vitest'
import { createDemoDataset } from '../data/demoSeed'
import { todayOverview } from './today'

const now = '2026-12-30T15:00:00.000Z'
const data = createDemoDataset(new Date(now))

describe('Today', () => {
  it('keeps the current month independent of plans crossing the year boundary', () => {
    const overview = todayOverview(data, now)
    expect(overview.days).toHaveLength(7)
    expect(overview.days.at(-1)).toBe('2027-01-05')
    expect(overview.next?.venue).toBe('Coffee')
    expect(overview.week.map((d) => d.venue)).toEqual(['Coffee', 'Picnic'])
    expect(overview.kpis.upcomingDates).toBe(3)
    expect(overview.kpis.totalSpentMinor).toBe(150400)
    expect(overview.kpis.budget?.remainingMinor).toBe(49600)
  })

  it('uses the profile timezone, excludes stale or cancelled plans and keeps the next plan beyond this week', () => {
    const date = data.dates[0]!
    const later = { ...date, starts_at: '2027-01-07T00:00:00Z', status: 'planned' as const }
    const overview = todayOverview({
      ...data,
      dates: [
        later,
        { ...later, starts_at: '2026-12-30T20:00:00Z' },
        { ...later, starts_at: '2027-01-01T20:00:00Z', status: 'cancelled' },
      ],
    }, '2026-12-30T23:30:00Z')
    expect(overview.today).toBe('2026-12-31')
    expect(overview.week).toEqual([])
    expect(overview.next).toBe(later)
  })

  it('orders open follow-ups by due time, leaving undated tasks last and ignoring future interactions', () => {
    const undated = { ...data.tasks[0]!, due_at: null }
    const future = { ...data.activities[0]!, occurred_at: '2027-01-01T10:00:00Z' }
    const overview = todayOverview({ ...data, tasks: [undated, ...data.tasks.slice(1)], activities: [future, ...data.activities] }, now)
    expect(overview.tasks.map((item) => item.bucket)).toEqual(['overdue', 'today', 'upcoming', 'someday'])
    expect(overview.recent).toHaveLength(2)
    expect(overview.recent).not.toContain(future)
    expect(overview.activityCount).toBe(6)
  })

  it('supports accounts without dates, expenses or budgets', () => {
    const overview = todayOverview({ ...data, dates: [], expenses: [], budgets: [] }, now)
    expect(overview.next).toBeUndefined()
    expect(overview.kpis.budget).toBeNull()
    expect(overview.kpis.totalSpentMinor).toBe(0)
  })
})
