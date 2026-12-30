import { describe, expect, it } from 'vitest'
import { createDemoDataset } from '../data/demoSeed'
import { computeKpis, type AnalyticsContext } from './analytics'
import { DEFAULT_WIDGETS, graphRows, resolveWidgets } from './dashboardWidgets'
import { lastOfMonth, presetRange } from './period'
import { comparisonPeriods, progressComparison, progressSeries } from './progress'
import type { Dataset } from './types'

const now = '2026-12-25T14:00:00Z'
const today = '2026-12-25'
const seed = createDemoDataset(new Date(now))
const empty: Dataset = { ...seed, connections: [], dates: [], tasks: [], activities: [], budgets: [], expenses: [], stageEvents: [] }
const context = (data = seed, range = presetRange('last-3-months', today)): AnalyticsContext => ({ data, range, today, now })

describe('Progress series', () => {
  it('reconciles each month with the KPI cohort and independently counts completed dates', () => {
    const { points } = progressSeries(context())
    expect(points.map((p) => p.start)).toEqual(['2026-10-01', '2026-11-01', '2026-12-01'])
    for (const point of points) {
      const kpis = computeKpis(context(seed, { from: point.start, to: lastOfMonth(point.start) }))
      expect(point).toMatchObject({
        newConnections: kpis.newConnections,
        completedDates: kpis.completedDates,
        firstDateRate: kpis.firstDateRate,
        repeatDatingRate: kpis.repeatDatingRate,
        avgDaysToFirstDate: kpis.avgDaysToFirstDate,
      })
    }
    expect(points.at(-1)).toMatchObject({ completedDates: 2, firstDateRate: 0, repeatDatingRate: null, avgDaysToFirstDate: null })
  })

  it('tracks repeat dates past the period boundary, excludes future outcomes and keeps real zero-day averages', () => {
    const contact = { ...seed.connections[0]!, first_contact_on: '2026-10-31' }
    const date = { ...seed.dates[0]!, connection_id: contact.id }
    const data = {
      ...empty,
      connections: [contact],
      dates: [
        { ...date, starts_at: '2026-10-30T23:30:00Z' },
        { ...date, starts_at: '2026-12-26T12:00:00Z' },
      ],
    }
    const range = { from: '2026-10-30', to: '2026-10-31' }
    const { points } = progressSeries(context(data, range))
    expect(points[0]).toMatchObject({ firstDateRate: null, completedDates: 0, avgDaysToFirstDate: null })
    expect(points[1]).toMatchObject({ firstDateRate: 1, repeatDatingRate: 0, completedDates: 1, avgDaysToFirstDate: 0 })
    data.dates.push({ ...date, starts_at: '2026-12-10T12:00:00Z' })
    expect(progressSeries(context(data, range)).points[1]).toMatchObject({ repeatDatingRate: 1, completedDates: 1 })
  })

  it('groups tasks by local due date, not completion date, and counts each entry into a stage', () => {
    const task = seed.tasks[0]!
    const entry = { ...seed.stageEvents[0]!, changed_at: '2026-10-31T23:30:00Z' }
    const next = seed.stages[1]!.id
    const data: Dataset = {
      ...empty,
      tasks: [
        { ...task, due_at: null },
        { ...task, due_at: '2026-09-30T20:00:00Z' },
        { ...task, due_at: entry.changed_at, completed_at: '2026-12-05T15:00:00Z' },
        { ...task, due_at: '2026-12-30T15:00:00Z' },
      ],
      stageEvents: [
        entry,
        { ...entry, from_stage_id: entry.to_stage_id, to_stage_id: next, changed_at: '2026-11-03T10:00:00Z' },
        { ...entry, from_stage_id: next, changed_at: '2026-11-04T10:00:00Z' },
        { ...entry, changed_at: '2026-12-26T10:00:00Z' },
      ],
    }
    const { points, duePoints, stages } = progressSeries(context(data))
    expect(duePoints.map((p) => [p.completed, p.open])).toEqual([[0, 0], [1, 0], [0, 1]])
    expect(stages.map((s) => s.id)).toEqual([entry.to_stage_id, next])
    expect(points[1]!.entries).toEqual(new Map([[entry.to_stage_id, 2], [next, 1]]))
    expect(points[2]!.entries.size).toBe(0)
  })

  it('does not add empty future months to activity trends for upcoming follow-ups', () => {
    const data = { ...seed, tasks: [{ ...seed.tasks[0]!, due_at: '2027-02-12T10:00:00Z' }] }
    const { points, duePoints } = progressSeries(context(data, presetRange('all-time', today)))
    expect(points.at(-1)!.start).toBe('2026-12-01')
    expect(duePoints.at(-1)).toMatchObject({ start: '2027-02-01', open: 1 })
  })

  it('includes the final partial week, keeps empty weeks, and bounds all time to records', () => {
    const { points, duePoints } = progressSeries(context(seed, presetRange('last-30-days', today)))
    expect(points.map((p) => p.start)).toEqual(['2026-11-26', '2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24'])
    expect(duePoints.at(-1)!.open).toBe(1)
    const all = presetRange('all-time', today)
    expect(progressSeries(context(empty, all)).points).toEqual([])
    expect(progressSeries(context(seed, all)).points[0]!.start).toBe('2026-08-01')
  })
})

describe('Progress comparisons', () => {
  it('uses equal, adjacent completed day ranges for a partial month and for custom dates', () => {
    expect(comparisonPeriods(presetRange('this-month', today), today)).toEqual({
      current: { from: '2026-12-01', to: '2026-12-24' },
      previous: { from: '2026-11-07', to: '2026-11-30' },
    })
    expect(comparisonPeriods({ from: '2024-03-01', to: '2024-03-02' }, today)?.previous).toEqual({ from: '2024-02-28', to: '2024-02-29' })
  })

  it('does not infer a change for all time, today only, future ranges, or missing history', () => {
    expect(progressComparison(context(seed, presetRange('all-time', today)))).toBeNull()
    expect(comparisonPeriods({ from: today, to: today }, today)).toBeNull()
    expect(comparisonPeriods({ from: '2027-01-01', to: '2027-01-10' }, today)).toBeNull()
    expect(progressComparison(context(seed, presetRange('last-12-months', today)))).toBeNull()
    expect(progressComparison(context(empty))).toBeNull()
  })

  it('uses absolute differences with zero baselines and exact minor currency units', () => {
    const data = {
      ...empty,
      connections: [{ ...seed.connections[0]!, first_contact_on: '2026-12-08' }],
      expenses: [
        { ...seed.expenses[0]!, spent_on: '2026-11-25', base_amount: 20.02 },
        { ...seed.expenses[0]!, spent_on: '2026-12-03', base_amount: 18.15 },
        { ...seed.expenses[0]!, spent_on: today, base_amount: 9999 },
      ],
    }
    expect(progressComparison(context(data, presetRange('this-month', today)))).toMatchObject({
      newConnections: 1, completedDates: 0, spentMinor: -187,
    })
  })
})

describe('Progress graph preferences', () => {
  it('preserves the order of legacy graphs, drops tabs, and ignores duplicates and unknown ids', () => {
    expect(resolveWidgets(['agenda', 'categories', 'kpis', 'activity', 'old', 'pipeline', 'activity'])).toEqual(['categories', 'activity', 'pipeline'])
    expect(resolveWidgets(['days'])).toEqual(['days'])
    expect(resolveWidgets(null)).toEqual(DEFAULT_WIDGETS)
    expect(resolveWidgets(['agenda', 'kpis'])).toEqual(DEFAULT_WIDGETS)
    expect(resolveWidgets([])).toEqual(['activity', 'rates', 'days', 'spending', 'sources', 'follow-ups', 'movement', 'funnel'])
  })

  it('keeps the funnel full width after reordering without moving any graph', () => {
    expect(graphRows(['pipeline', 'funnel', 'sources', 'categories', 'movement'])).toEqual([
      ['pipeline'], ['funnel'], ['sources', 'categories'], ['movement'],
    ])
  })
})
