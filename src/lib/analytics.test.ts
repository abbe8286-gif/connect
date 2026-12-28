import { describe, expect, it } from 'vitest'
import { budgetFor, computeKpis, connectionSpending, monthlySeries, sourcePerformance, type AnalyticsContext } from './analytics'
import { REPORTS, toCsv } from './reports'
import type { Budget, Connection, Dataset, DateRecord, Expense, Stage } from './types'

const TZ = 'Europe/Stockholm'
const owner = 'owner'
const stamp = { owner_id: owner, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }

const stages: Stage[] = [
  { ...stamp, id: 's-new', name: 'New', position: 1, kind: 'active', color: '#000', hidden: false },
  { ...stamp, id: 's-dating', name: 'Dating', position: 2, kind: 'active', color: '#000', hidden: false },
  { ...stamp, id: 's-closed', name: 'Not compatible', position: 3, kind: 'closed', color: '#000', hidden: false },
]

function connection(id: string, firstContact: string, stageId: string, source: string, archived = false): Connection {
  return {
    ...stamp, id, display_name: id, city: null, source, first_contact_on: firstContact, stage_id: stageId,
    goals: null, notes: null, archived_at: archived ? '2026-03-01T00:00:00Z' : null, photo_path: null,
  }
}

function date(id: string, connectionId: string, startsAt: string, status: DateRecord['status']): DateRecord {
  return { ...stamp, id, connection_id: connectionId, starts_at: startsAt, ends_at: null, status, venue: null, planned_cost: 999, outcome: null, notes: null }
}

function expense(id: string, spentOn: string, amount: number, links: { c?: string; d?: string } = {}, rate = 1): Expense {
  return {
    ...stamp, id, connection_id: links.c ?? null, date_id: links.d ?? null, category_id: 'cat', spent_on: spentOn,
    amount, currency: rate === 1 ? 'SEK' : 'EUR', exchange_rate: rate, base_amount: Math.round(amount * rate * 100) / 100, description: null,
  }
}

function budget(month: string, limit: number, connectionId: string | null = null): Budget {
  return { ...stamp, id: `b-${month}-${connectionId}`, month, limit_amount: limit, currency: 'SEK', connection_id: connectionId }
}

// March 2026: A and B are new; A has two completed dates, B none. C is from February.
const data: Dataset = {
  tags: [],
  connectionTags: [],
  profile: { id: owner, base_currency: 'SEK', timezone: TZ, sources: [], date_outcomes: [], dashboard_widgets: null },
  stages,
  categories: [{ ...stamp, id: 'cat', label: 'Food', position: 1, active: true }],
  connections: [
    connection('A', '2026-03-02', 's-dating', 'Hinge'),
    connection('B', '2026-03-10', 's-new', 'Tinder'),
    connection('C', '2026-02-15', 's-closed', 'Hinge'),
    connection('D', '2026-02-20', 's-new', 'Hinge', true),
  ],
  stageEvents: [],
  dates: [
    date('d1', 'A', '2026-03-05T18:00:00Z', 'completed'),
    // 23:30 UTC on 31 March is already 1 April in Stockholm (UTC+2 after DST).
    date('d2', 'A', '2026-03-31T23:30:00Z', 'completed'),
    date('d3', 'C', '2026-03-20T18:00:00Z', 'completed'),
    date('d4', 'B', '2026-03-25T18:00:00Z', 'cancelled'),
    date('d5', 'B', '2026-04-20T18:00:00Z', 'planned'),
  ],
  expenses: [
    expense('e1', '2026-03-05', 100.1, { c: 'A', d: 'd1' }),
    expense('e2', '2026-03-20', 200.2, { c: 'C', d: 'd3' }),
    expense('e3', '2026-03-28', 0.3),
    expense('e4', '2026-04-01', 50, { c: 'A', d: 'd2' }),
    expense('e5', '2026-03-15', 10, { c: 'B' }, 11.5),
  ],
  budgets: [budget('2026-03-01', 500), budget('2026-04-01', 400), budget('2026-03-01', 100, 'A')],
  activities: [],
  tasks: [],
  savedReports: [],
}

const march: AnalyticsContext = {
  data,
  range: { from: '2026-03-01', to: '2026-03-31' },
  today: '2026-04-10',
  now: '2026-04-10T10:00:00Z',
}

describe('computeKpis', () => {
  const kpis = computeKpis(march)

  it('counts new connections by first contact date and snapshot actives excluding archived and closed', () => {
    expect(kpis.newConnections).toBe(2)
    expect(kpis.activeConnections).toBe(2)
  })

  it('counts completed dates by local day in the profile time zone', () => {
    // d2 falls on 1 April locally, so only d1 and d3 count for March.
    expect(kpis.completedDates).toBe(2)
    expect(kpis.upcomingDates).toBe(1)
  })

  it('sums spending exactly in minor units, including converted and general expenses', () => {
    // 100.10 + 200.20 + 0.30 + 115.00 = 415.60 (floats would give 415.59999…)
    expect(kpis.totalSpentMinor).toBe(41560)
  })

  it('compares the overall budget with spending in the same months only', () => {
    expect(kpis.budget).toEqual({ limitMinor: 50000, spentMinor: 41560, remainingMinor: 8440, months: 1 })
  })

  it('averages only expenses linked to completed dates, excluding general spending', () => {
    expect(kpis.avgCostPerCompletedDateMinor).toBe(Math.round((10010 + 20020) / 2))
  })

  it('computes cohort rates up to today', () => {
    expect(kpis.cohortSize).toBe(2)
    expect(kpis.firstDateRate).toBe(0.5)
    expect(kpis.repeatDatingRate).toBe(1)
    expect(kpis.avgDaysToFirstDate).toBe(3)
  })

  it('returns N/A (null) for empty denominators and missing budgets', () => {
    const empty = computeKpis({ ...march, range: { from: '2025-01-01', to: '2025-01-31' } })
    expect(empty.firstDateRate).toBeNull()
    expect(empty.repeatDatingRate).toBeNull()
    expect(empty.avgCostPerCompletedDateMinor).toBeNull()
    expect(empty.avgDaysToFirstDate).toBeNull()
    expect(empty.budget).toBeNull()
  })

  it('scopes a connection budget to that connection and keeps it out of the overall budget', () => {
    const range = { from: '2026-03-01', to: '2026-03-31' }
    expect(budgetFor(data, range, 'A')).toEqual({ limitMinor: 10000, spentMinor: 10010, remainingMinor: -10, months: 1 })
    expect(budgetFor(data, range, null)?.limitMinor).toBe(50000)
    expect(budgetFor(data, range, 'B')).toBeNull()
  })

  it('ignores budgets for months only partly inside the range', () => {
    const partial = computeKpis({ ...march, range: { from: '2026-03-10', to: '2026-04-30' } })
    expect(partial.budget?.limitMinor).toBe(40000)
    expect(partial.budget?.months).toBe(1)
  })
})

describe('series and breakdowns', () => {
  it('builds monthly points that reconcile with KPI totals', () => {
    const series = monthlySeries({ ...march, range: { from: '2026-01-01', to: '2026-12-31' } })
    const marchPoint = series.find((p) => p.month === '2026-03')!
    expect(marchPoint.spentMinor).toBe(computeKpis(march).totalSpentMinor)
    expect(marchPoint.completedDates).toBe(2)
    expect(marchPoint.budgetMinor).toBe(50000)
    expect(series.at(-1)!.month).toBe('2026-04')
  })

  it('groups source performance for the cohort only', () => {
    const rows = sourcePerformance(march)
    expect(rows).toEqual([
      { source: 'Hinge', connections: 1, withFirstDate: 1, firstDateRate: 1, spentMinor: 10010 },
      { source: 'Tinder', connections: 1, withFirstDate: 0, firstDateRate: 0, spentMinor: 11500 },
    ])
  })

  it('lists connection spending alphabetically, never ranked by amount', () => {
    expect(connectionSpending(march).map((r) => r.connection.id)).toEqual(['A', 'B', 'C'])
  })
})

describe('reports', () => {
  it('has unique ids', () => {
    expect(new Set(REPORTS.map((r) => r.id)).size).toBe(REPORTS.length)
  })

  it('every report builds and its CSV has one line per row plus header and totals', () => {
    for (const report of REPORTS) {
      const result = report.build(march)
      const lines = toCsv(result, 'SEK').split('\r\n')
      expect(lines.length).toBe(result.rows.length + 1 + (result.totals ? 1 : 0))
    }
  })

  it('monthly expenses totals agree with the KPI', () => {
    const result = REPORTS.find((r) => r.id === 'monthly-expenses')!.build(march)
    expect(result.totals?.['spent']).toBe(41560)
    expect(toCsv(result, 'SEK').split('\r\n').at(-1)).toBe('Total,,415.60')
  })

  it('budget variance scopes connection budgets to that connection', () => {
    const rows = REPORTS.find((r) => r.id === 'budget-variance')!.build(march).rows
    expect(rows).toContainEqual({ month: '2026-03', scope: 'A', budget: 10000, actual: 10010, remaining: -10 })
  })

  it('escapes CSV values', () => {
    const csv = toCsv({ columns: [{ key: 'a', label: 'A', kind: 'text' }], rows: [{ a: 'x, "y"' }] }, 'SEK')
    expect(csv).toBe('A\r\n"x, ""y"""')
  })
})
