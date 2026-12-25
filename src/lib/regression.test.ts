import { describe, expect, it } from 'vitest'
import { createDemoDataset } from '../data/demoSeed'
import {
  computeKpis,
  conversionFunnel,
  lastActivityDay,
  stageDurations,
  taskBucket,
  type AnalyticsContext,
} from './analytics'
import { localDate } from './period'
import { csvSafeText, REPORTS, toCsv } from './reports'
import type { Dataset, DateRecord, Expense, Task } from './types'

// The demo seed is generated relative to "now"; pinning it reproduces the dataset the owner
// reviewed on 25 Dec 2026 (handoff section 2, "Verified demo calculations").
const NOW = new Date('2026-12-25T14:00:00Z')
const seed = createDemoDataset(NOW)
const context = (from: string, to: string, data: Dataset = seed): AnalyticsContext => ({
  data,
  range: { from, to },
  today: '2026-12-25',
  now: NOW.toISOString(),
})

describe('handoff regression fixture', () => {
  it('December 2026 matches the verified figures', () => {
    const k = computeKpis(context('2026-12-01', '2026-12-31'))
    expect(k.newConnections).toBe(2)
    expect(k.activeConnections).toBe(7)
    expect(k.upcomingDates).toBe(3)
    expect(k.completedDates).toBe(2)
    expect(k.totalSpentMinor).toBe(150400)
    expect(k.budget?.limitMinor).toBe(200000)
    expect(k.budget?.remainingMinor).toBe(49600)
    expect(k.avgCostPerCompletedDateMinor).toBe(64000)
    expect(k.firstDateRate).toBe(0)
    expect(k.repeatDatingRate).toBeNull()
    expect(k.avgDaysToFirstDate).toBeNull()
  })

  it('October–December 2026 matches the verified figures', () => {
    const k = computeKpis(context('2026-10-01', '2026-12-31'))
    expect(k.newConnections).toBe(8)
    expect(k.completedDates).toBe(6)
    expect(k.totalSpentMinor).toBe(427950)
    expect(k.budget?.limitMinor).toBe(600000)
    expect(k.budget?.remainingMinor).toBe(172050)
    expect(k.avgCostPerCompletedDateMinor).toBe(51000)
  })

  it('December reports reconcile with the dashboard', () => {
    const dec = context('2026-12-01', '2026-12-31')
    const byConnection = REPORTS.find((r) => r.id === 'expenses-by-connection')!.build(dec)
    expect(byConnection.totals?.['spent']).toBe(150400)
    const variance = REPORTS.find((r) => r.id === 'budget-variance')!.build(dec).rows
    expect(variance).toEqual([{ month: '2026-12', scope: 'Overall', budget: 200000, actual: 150400, remaining: 49600 }])
    expect(toCsv(byConnection, 'SEK').split('\r\n').at(-1)).toBe('Total,2,1504.00,')
  })
})

const stamp = { owner_id: 'o', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }
const base: Dataset = { ...seed, connections: seed.connections.slice(0, 1), dates: [], expenses: [], budgets: [], activities: [], tasks: [], stageEvents: [] }
const connectionId = base.connections[0]!.id
const categoryId = seed.categories[0]!.id
const date = (id: string, startsAt: string, status: DateRecord['status']): DateRecord => ({
  ...stamp, id, connection_id: connectionId, starts_at: startsAt, ends_at: null, status, venue: null, planned_cost: 500, outcome: null, notes: null,
})
const expense = (id: string, spentOn: string, amount: number, dateId: string | null): Expense => ({
  ...stamp, id, connection_id: dateId ? connectionId : null, date_id: dateId, category_id: categoryId, spent_on: spentOn,
  amount, currency: 'SEK', exchange_rate: 1, base_amount: amount, description: null,
})

describe('financial edge cases', () => {
  it('handles no dates and no budget without NaN', () => {
    const k = computeKpis(context('2026-12-01', '2026-12-31', base))
    expect(k.completedDates).toBe(0)
    expect(k.avgCostPerCompletedDateMinor).toBeNull()
    expect(k.budget).toBeNull()
    expect(Number.isNaN(k.totalSpentMinor)).toBe(false)
  })

  it('sums several expenses per date, excludes cancelled/postponed dates from the average, never adds planned cost', () => {
    const data: Dataset = {
      ...base,
      dates: [date('d1', '2026-12-05T18:00:00Z', 'completed'), date('d2', '2026-12-06T18:00:00Z', 'cancelled'), date('d3', '2026-12-07T18:00:00Z', 'postponed')],
      expenses: [expense('e1', '2026-12-05', 100, 'd1'), expense('e2', '2026-12-05', 50.5, 'd1'), expense('e3', '2026-12-06', 80, 'd2'), expense('e4', '2026-12-10', 20, null)],
    }
    const k = computeKpis(context('2026-12-01', '2026-12-31', data))
    expect(k.completedDates).toBe(1)
    expect(k.avgCostPerCompletedDateMinor).toBe(15050)
    expect(k.totalSpentMinor).toBe(25050)
  })

  it('reports overspending as a negative remaining budget', () => {
    const data: Dataset = {
      ...base,
      expenses: [expense('e1', '2026-12-03', 2500, null)],
      budgets: [{ ...stamp, id: 'b', month: '2026-12-01', limit_amount: 2000, currency: 'SEK', connection_id: null }],
    }
    expect(computeKpis(context('2026-12-01', '2026-12-31', data)).budget?.remainingMinor).toBe(-50000)
  })

  it('assigns dates to local days across daylight-saving changes', () => {
    expect(localDate('2026-10-25T00:30:00Z', 'Europe/Stockholm')).toBe('2026-10-25')
    expect(localDate('2026-10-24T22:30:00Z', 'Europe/Stockholm')).toBe('2026-10-25')
    expect(localDate('2026-03-28T23:30:00Z', 'Europe/Stockholm')).toBe('2026-03-29')
  })
})

describe('activity, funnel, stage history and tasks', () => {
  it('last activity counts logged activities and completed dates, not planned dates, stage changes or expenses', () => {
    const data: Dataset = {
      ...base,
      dates: [date('past', '2026-12-01T18:00:00Z', 'completed'), date('future', '2026-12-28T18:00:00Z', 'planned')],
      expenses: [expense('e', '2026-12-20', 10, null)],
      activities: [{ ...stamp, id: 'a', connection_id: connectionId, type: 'message', occurred_at: '2026-12-10T10:00:00Z', notes: null, date_id: null }],
      stageEvents: [{ id: 's', owner_id: 'o', connection_id: connectionId, from_stage_id: null, to_stage_id: seed.stages[0]!.id, reason: null, changed_at: '2026-12-22T10:00:00Z' }],
    }
    expect(lastActivityDay(data, connectionId, '2026-12-25')).toBe('2026-12-10')
    expect(lastActivityDay({ ...data, activities: [] }, connectionId, '2026-12-25')).toBe('2026-12-01')
  })

  it('funnel uses the acquisition cohort and reports out-of-order progress instead of hiding it', () => {
    const funnel = conversionFunnel(context('2026-08-01', '2026-12-31'))
    expect(funnel.cohort).toBe(10)
    expect(funnel.steps[0]!.count).toBe(10)
    const counts = funnel.steps.map((s) => s.count)
    expect(counts[3]).toBeLessThanOrEqual(counts[2]!)
    const empty = conversionFunnel(context('2020-01-01', '2020-01-31'))
    expect(empty.cohort).toBe(0)
    expect(empty.steps.every((s) => s.ofCohort === null)).toBe(true)
  })

  it('stage durations come from consecutive history events', () => {
    const [s1, s2] = seed.stages
    const data: Dataset = {
      ...base,
      stageEvents: [
        { id: '1', owner_id: 'o', connection_id: connectionId, from_stage_id: null, to_stage_id: s1!.id, reason: null, changed_at: '2026-12-01T10:00:00Z' },
        { id: '2', owner_id: 'o', connection_id: connectionId, from_stage_id: s1!.id, to_stage_id: s2!.id, reason: null, changed_at: '2026-12-11T10:00:00Z' },
      ],
    }
    const rows = stageDurations(context('1900-01-01', '9999-12-31', data))
    expect(rows.find((r) => r.stageId === s1!.id)).toMatchObject({ completedStays: 1, avgDays: 10 })
    expect(rows.find((r) => r.stageId === s2!.id)).toMatchObject({ currentCount: 1, avgCurrentDays: 14 })
  })

  it('classifies tasks by due time in the profile time zone', () => {
    const task = (due: string | null, done = false): Task => ({
      ...stamp, id: 't', title: 't', connection_id: null, date_id: null, due_at: due, priority: 'normal', notes: null, completed_at: done ? due : null,
    })
    const now = '2026-12-25T14:00:00Z' // 15:00 in Stockholm
    expect(taskBucket(task('2026-12-25T13:00:00Z'), now, 'Europe/Stockholm')).toBe('overdue')
    expect(taskBucket(task('2026-12-25T22:30:00Z'), now, 'Europe/Stockholm')).toBe('today')
    expect(taskBucket(task('2026-12-25T23:30:00Z'), now, 'Europe/Stockholm')).toBe('upcoming') // 00:30 on the 26th locally
    expect(taskBucket(task(null), now, 'Europe/Stockholm')).toBe('someday')
    expect(taskBucket(task('2026-12-20T10:00:00Z', true), now, 'Europe/Stockholm')).toBe('completed')
  })

  it('every report builds on the seed and exports one CSV line per row', () => {
    for (const report of REPORTS) {
      const result = report.build(context('2026-01-01', '2026-12-31'))
      expect(toCsv(result, 'SEK').split('\r\n').length).toBe(result.rows.length + 1 + (result.totals ? 1 : 0))
    }
  })
})

describe('CSV safety', () => {
  it('neutralizes spreadsheet formulas in text cells', () => {
    expect(csvSafeText('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`)
    expect(csvSafeText('+46 70')).toBe(`'+46 70`)
    expect(csvSafeText('Dinner')).toBe('Dinner')
    const csv = toCsv({ columns: [{ key: 'n', label: 'Note', kind: 'text' }, { key: 'm', label: 'Amount', kind: 'money' }], rows: [{ n: '@SUM(A1)', m: -1050 }] }, 'SEK')
    expect(csv.split('\r\n')[1]).toBe(`'@SUM(A1),-10.50`)
  })
})
