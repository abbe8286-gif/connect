const DEFAULT_GRAPHS = [
  { id: 'activity', label: 'New connections & completed dates' },
  { id: 'rates', label: 'First-date & repeat-date rates' },
  { id: 'days', label: 'Average days to first date' },
  { id: 'spending', label: 'Budget vs. spending' },
  { id: 'sources', label: 'Source effectiveness' },
  { id: 'follow-ups', label: 'Follow-ups by due date' },
  { id: 'movement', label: 'Pipeline movement' },
  { id: 'funnel', label: 'Conversion funnel' },
] as const

export const DASHBOARD_WIDGETS = [
  ...DEFAULT_GRAPHS,
  { id: 'pipeline', label: 'Pipeline snapshot' },
  { id: 'categories', label: 'Spending by category' },
] as const

export type DashboardWidgetId = (typeof DASHBOARD_WIDGETS)[number]['id']

export const DEFAULT_WIDGETS: DashboardWidgetId[] = DEFAULT_GRAPHS.map((w) => w.id)

export const WIDGET_LABELS = new Map(DASHBOARD_WIDGETS.map((w) => [w.id, w.label]))

/** Keep the saved graph order. Legacy agenda and kpis now have their own Home tabs. */
export function resolveWidgets(saved: readonly string[] | null): DashboardWidgetId[] {
  const valid = [...new Set(saved)].filter((id): id is DashboardWidgetId => DASHBOARD_WIDGETS.some((w) => w.id === id))
  return valid.length > 0 ? valid : DEFAULT_WIDGETS
}

/** Pair adjacent graphs without changing the saved order. The funnel always has its own row. */
export function graphRows(widgets: readonly DashboardWidgetId[]) {
  const rows: DashboardWidgetId[][] = []
  for (const id of widgets) {
    const last = rows.at(-1)
    if (id !== 'funnel' && last?.length === 1 && last[0] !== 'funnel') last.push(id)
    else rows.push([id])
  }
  return rows
}
