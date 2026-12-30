import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRangeFilter } from '../../components/RangePicker'
import { createDemoDataset } from '../../data/demoSeed'
import { ProgressView } from './ProgressView'

const now = new Date('2026-12-25T14:00:00Z')
const data = createDemoDataset(now)
vi.mock('../../data/DataProvider', () => ({ useDataset: () => ({ data }) }))

function ProgressPage() {
  const filter = useRangeFilter('last-3-months')
  return <ProgressView filter={filter} />
}

function render(query = '') {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[`/?${query}`]}><ProgressPage /></MemoryRouter>)
}

describe('Progress home view', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })

  afterEach(() => {
    vi.useRealTimers()
    data.profile.dashboard_widgets = null
  })

  it('renders named graphs and preserves the parent range on drill-downs', () => {
    const html = render()
    expect(html.match(/<h2\b/g)).toHaveLength(8)
    expect(html).toContain('aria-label="Date range"')
    expect(html).toContain('aria-label="Stage entries:')
    expect(html).toContain('aria-label="First-date rate by source"')
    expect(html).toContain('href="/settings/dashboard"')
    expect(html).toContain('href="/analytics?range=last-3-months"')
    expect(html).toContain('href="/reports?report=funnel&amp;range=last-3-months"')
  })

  it('keeps partial-month spending but excludes the monthly budget for custom dates', () => {
    const html = render('from=2026-12-10&to=2026-12-24')
    expect(html).toContain('No overall budget covers a whole month in range.')
    expect(html).toContain('href="/reports?report=sources&amp;from=2026-12-10&amp;to=2026-12-24"')
  })

  it('renders only saved graphs, including older snapshot/category preferences', () => {
    data.profile.dashboard_widgets = ['kpis', 'categories', 'agenda', 'pipeline']
    const html = render('range=last-6-months')
    expect(html.match(/<h2\b/g)).toHaveLength(2)
    expect(html).toContain('Spending by category')
    expect(html).toContain('Snapshot')
    expect(html).not.toContain('Conversion funnel')
  })

  it('shows empty states without spurious changes and falls back for malformed custom links', () => {
    const empty = render('from=2020-01-01&to=2020-01-10')
    expect(empty).toContain('No follow-ups due in this range.')
    expect(empty).toContain('No new connections or completed dates in this range.')
    expect(empty).not.toContain('Change:')
    expect(render('range=custom')).toContain('href="/analytics?range=last-3-months"')
    expect(render('from=2026-02-31&to=2026-03-01')).toContain('href="/analytics?range=last-3-months"')
  })
})
