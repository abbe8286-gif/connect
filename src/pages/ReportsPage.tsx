import { cn } from '../lib/cn'
import { Download, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { ReportBuilder } from '../components/ReportBuilder'
import { TagFilter, readTagFilter, writeTagFilter } from '../components/Tags'
import { scopeByTags } from '../lib/tags'
import { Button, Card, EmptyState, ListRow, PageHeader, Segmented } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { downloadFile, formatPercent, NA } from '../lib/format'
import { formatMoney } from '../lib/money'
import { formatDay } from '../lib/period'
import { REPORTS, toCsv, type Cell, type ColumnKind } from '../lib/reports'
import { useIsMobile } from '../lib/useMediaQuery'

function renderCell(cell: Cell, kind: ColumnKind, currency: string): string {
  if (cell === null) return kind === 'text' ? '' : NA
  if (typeof cell === 'string') return kind === 'date' ? formatDay(cell) : cell
  switch (kind) {
    case 'money':
      return formatMoney(cell, currency)
    case 'percent':
      return formatPercent(cell)
    case 'number':
    case 'text':
    case 'date':
      return String(cell)
    default: {
      const unhandled: never = kind
      return String(unhandled)
    }
  }
}

export function ReportsPage() {
  const { data } = useDataset()
  const filter = useRangeFilter('this-year')
  const [params, setParams] = useSearchParams()
  const isMobile = useIsMobile()
  const isBuilder = params.get('report') === 'builder'
  const savedId = params.get('saved')
  const report = REPORTS.find((r) => r.id === params.get('report')) ?? REPORTS[0]!
  const tagFilter = readTagFilter(params)
  const result = report.build({ ...filter.context, data: scopeByTags(data, tagFilter.ids, tagFilter.mode) })
  const currency = data.profile.base_currency
  const rightAligned = (kind: ColumnKind) => kind === 'money' || kind === 'number' || kind === 'percent'

  // The builder remounts only when a report is picked from the list, not when it saves itself.
  const [builderKey, setBuilderKey] = useState(0)
  function openReport(id: string, saved?: string | null) {
    setBuilderKey((k) => k + 1)
    selectReport(id, saved)
  }

  function selectReport(id: string, saved?: string | null) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('report', id)
        if (saved) next.set('saved', saved)
        else next.delete('saved')
        return next
      },
      { replace: true },
    )
  }

  function exportCsv() {
    const stamp = report.usesRange ? `_${filter.range.from}_${filter.range.to}`.replace('_1900-01-01_9999-12-31', '_all-time') : ''
    downloadFile(`connect_${report.id}${stamp}.csv`, toCsv(result, currency), 'text/csv;charset=utf-8')
  }

  if (isMobile && !params.get('report')) {
    const showSaved = params.get('list') === 'saved'
    return (
      <>
        <PageHeader
          title="Reports"
          eyebrow="Workspace"
          back={{ to: '/more', label: 'More' }}
          actions={
            <Link to="/reports?report=builder" className="inline-flex h-11 items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 text-sm font-medium">
              Create report <Plus className="h-4 w-4" aria-hidden />
            </Link>
          }
        />
        <div className="mb-3">
          <Segmented
            label="Report type"
            value={showSaved ? 'saved' : 'predefined'}
            onChange={(next) => setParams(next === 'saved' ? { list: 'saved' } : {}, { replace: true })}
            options={[
              { value: 'predefined', label: 'Predefined' },
              { value: 'saved', label: `My saved reports ${data.savedReports.length}` },
            ]}
          />
        </div>
        <ul className="flex flex-col gap-2">
          {showSaved
            ? [...data.savedReports]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((r) => (
                  <li key={r.id}>
                    <ListRow to={`/reports?report=builder&saved=${r.id}`} title={r.name} subtitle="Custom report" />
                  </li>
                ))
            : REPORTS.map((r) => (
                <li key={r.id}>
                  <ListRow to={`/reports?report=${r.id}`} title={r.title} subtitle={r.description} />
                </li>
              ))}
          {showSaved && data.savedReports.length === 0 && <EmptyState title="No saved reports yet">Use Create report to build and save one.</EmptyState>}
          <li>
            <ListRow to="/reports?report=builder" title="Custom report workflow" subtitle="Dataset → fields & metrics → filters → preview → save or export" />
          </li>
        </ul>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={isMobile ? (isBuilder ? 'Report builder' : report.title) : 'Reports'}
        back={isMobile ? { to: '/reports', label: 'Reports' } : undefined}
        description={isMobile ? undefined : 'Predefined reports and your own saved reports. Exports contain exactly the rows shown.'}
      />
      <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Reports" className="flex gap-1 overflow-x-auto max-md:hidden lg:flex-col">
          <button
            onClick={() => openReport('builder')}
            aria-current={isBuilder && !savedId}
            className={cn(
              'shrink-0 rounded-lg px-3 py-2 text-left text-sm font-medium',
              isBuilder && !savedId ? 'bg-brand-700 text-white' : 'border border-brand-600 text-brand-800 hover:bg-brand-50',
            )}
          >
            + Report builder
          </button>
          {data.savedReports.length > 0 && <p className="hidden px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400 lg:block">Saved</p>}
          {[...data.savedReports]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((r) => (
              <button
                key={r.id}
                onClick={() => openReport('builder', r.id)}
                aria-current={isBuilder && savedId === r.id}
                className={cn(
                  'shrink-0 truncate rounded-lg px-3 py-2 text-left text-sm',
                  isBuilder && savedId === r.id ? 'bg-brand-50 font-medium text-brand-800' : 'text-stone-600 hover:bg-stone-100',
                )}
              >
                {r.name}
              </button>
            ))}
          <p className="hidden px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400 lg:block">Predefined</p>
          {REPORTS.map((r) => (
            <button
              key={r.id}
              onClick={() => selectReport(r.id)}
              aria-current={!isBuilder && r.id === report.id}
              className={cn(
                'shrink-0 rounded-lg px-3 py-2 text-left text-sm',
                !isBuilder && r.id === report.id ? 'bg-brand-50 font-medium text-brand-800' : 'text-stone-600 hover:bg-stone-100',
              )}
            >
              {r.title}
            </button>
          ))}
        </nav>

        {isBuilder ? (
          <div className="min-w-0">
            <ReportBuilder key={builderKey} initialSavedId={savedId} onSavedChange={(id) => selectReport('builder', id)} />
          </div>
        ) : (
        <Card className="min-w-0">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">{report.title}</h2>
              <p className="text-sm text-stone-500">{report.description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <TagFilter data={data} ids={tagFilter.ids} mode={tagFilter.mode} onChange={(ids, mode) => setParams((p) => writeTagFilter(p, ids, mode), { replace: true })} />
              {report.usesRange && <RangePicker filter={filter} />}
              <Button variant="secondary" size="sm" onClick={exportCsv} disabled={result.rows.length === 0}>
                <Download className="h-4 w-4" /> CSV
              </Button>
            </div>
          </div>

          {result.rows.length === 0 ? (
            <EmptyState title="No rows for this report" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                  <tr>
                    {result.columns.map((c) => (
                      <th key={c.key} className={cn('px-2 py-2 font-medium', rightAligned(c.kind) && 'text-right')}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {result.rows.map((row, index) => (
                    <tr key={index}>
                      {result.columns.map((c) => (
                        <td key={c.key} className={cn('px-2 py-2', rightAligned(c.kind) && 'text-right tabular-nums')}>
                          {renderCell(row[c.key] ?? null, c.kind, currency)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {result.totals && (
                  <tfoot className="border-t-2 border-stone-200 font-semibold">
                    <tr>
                      {result.columns.map((c) => (
                        <td key={c.key} className={cn('px-2 py-2', rightAligned(c.kind) && 'text-right tabular-nums')}>
                          {result.totals![c.key] === null ? '' : renderCell(result.totals![c.key] ?? null, c.kind, currency)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {result.note && <p className="mt-3 text-xs text-stone-500">{result.note}</p>}
        </Card>
        )}
      </div>
    </>
  )
}
