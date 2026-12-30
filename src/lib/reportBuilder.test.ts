import { describe, expect, it } from 'vitest'
import { createDemoDataset } from '../data/demoSeed'
import { presetRange, RANGE_PRESETS } from './period'
import { buildContext, configRange, defaultConfig, runReport, validateConfig, type ReportConfig } from './reportBuilder'
import { toCsv } from './reports'

const NOW = new Date('2026-12-25T14:00:00Z')
const data = createDemoDataset(NOW)
const ctx = buildContext(data, '2026-12-25', NOW.toISOString())
const december: Pick<ReportConfig, 'range' | 'from' | 'to'> = { range: 'custom', from: '2026-12-01', to: '2026-12-31' }

describe('report builder', () => {
  it('groups December spending by category and reconciles with the dashboard total', () => {
    const result = runReport(
      { ...defaultConfig('expenses'), ...december, groupBy: { field: 'category' }, metrics: [{ op: 'sum', field: 'base_amount' }, { op: 'count' }] },
      ctx,
    )
    expect(result.totals?.['m0']).toBe(150400)
    expect(result.totals?.['m1']).toBe(4)
    const sum = result.rows.reduce((a, r) => a + Number(r['m0']), 0)
    expect(sum).toBe(150400)
    const csv = toCsv(result, 'SEK').split('\r\n')
    expect(csv[0]).toBe('Category,Sum of Amount (base currency) (SEK),Count')
    expect(csv.at(-1)).toBe('Total (4),1504.00,4')
  })

  it('does not inflate totals when grouping by a joined field', () => {
    const all = runReport({ ...defaultConfig('expenses'), groupBy: { field: 'source' }, metrics: [{ op: 'sum', field: 'base_amount' }] }, ctx)
    const flat = runReport({ ...defaultConfig('expenses'), columns: ['base_amount'] }, ctx)
    expect(all.rows.reduce((a, r) => a + Number(r['m0']), 0)).toBe(flat.totals?.['base_amount'])
    expect(all.rowCount).toBe(data.expenses.length)
  })

  it('applies typed filters and exposes the rows behind each group for drill-down', () => {
    const result = runReport(
      {
        ...defaultConfig('dates'),
        groupBy: { field: 'status' },
        metrics: [{ op: 'count' }, { op: 'distinct', field: 'connection' }],
        filters: [{ field: 'actual', op: 'gt', value: '300' }],
      },
      ctx,
    )
    const completed = result.rows.find((r) => r['group'] === 'completed')!
    expect(result.groups.get('completed')).toHaveLength(Number(completed['m0']))
    expect(result.groups.get('completed')!.every((r) => Number(r['actual']) > 30000)).toBe(true)
  })

  it('ignores a filter that is still missing its value instead of hiding every row', () => {
    const base = { ...defaultConfig('expenses'), ...december }
    const incomplete = runReport({ ...base, filters: [{ field: 'category', op: 'equals', value: '' }] }, ctx)
    expect(incomplete.rowCount).toBe(runReport(base, ctx).rowCount)
  })

  it('groups dates by month granularity and lists rows in row mode with sorting', () => {
    const byMonth = runReport({ ...defaultConfig('activities'), groupBy: { field: 'day', granularity: 'month' } }, ctx)
    expect(byMonth.rows.every((r) => /^\d{4}-\d{2}$/.test(String(r['group'])))).toBe(true)
    const rows = runReport({ ...defaultConfig('connections'), sort: { by: 'name', dir: 'asc' } }, ctx).rows
    expect(rows.map((r) => r['name'])).toEqual([...rows.map((r) => r['name'])].sort((a, b) => String(a).localeCompare(String(b))))
  })

  it('validates stored configurations and drops what no longer exists', () => {
    expect(validateConfig({ dataset: 'bank_accounts' }).warnings[0]).toMatch(/unknown dataset/)
    const { config, warnings } = validateConfig({
      dataset: 'expenses',
      columns: ['day', 'ssn'],
      groupBy: { field: 'category' },
      metrics: [{ op: 'sum', field: 'description' }, { op: 'sum', field: 'base_amount' }, { op: 'drop table' }],
      filters: [{ field: 'category', op: 'equals', value: 'Gifts' }, { field: 'x', op: 'equals' }],
      range: 'custom',
    })
    expect(config.columns).toEqual(['day'])
    expect(config.metrics).toEqual([{ op: 'sum', field: 'base_amount' }])
    expect(config.filters).toHaveLength(1)
    expect(config.range).toBe('all-time')
    expect(warnings.length).toBeGreaterThan(0)
  })

  it('the demo saved report is valid and reopens with the same configuration', () => {
    const saved = data.savedReports[0]!
    const { config, warnings } = validateConfig(saved.config)
    expect(warnings).toEqual([])
    expect(config).toMatchObject({ dataset: 'expenses', groupBy: { field: 'category' }, chart: 'bar' })
    expect(validateConfig(JSON.parse(JSON.stringify(config))).config).toEqual(config)
  })

  it('reopens every selectable range without widening saved reports to all time', () => {
    for (const { value } of RANGE_PRESETS) {
      const saved = { ...defaultConfig(), ...(value === 'custom' ? december : { range: value }) }
      const { config } = validateConfig(saved)
      expect(config.range).toBe(value)
      expect(configRange(config, ctx.today)).toEqual(
        value === 'custom' ? { from: december.from, to: december.to } : presetRange(value, ctx.today),
      )
    }
    expect(validateConfig({ ...defaultConfig(), range: 'unknown' }).config.range).toBe('all-time')
  })
})
