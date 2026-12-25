export const DASHBOARD_WIDGETS = [
  { id: 'kpis', label: 'KPI cards' },
  { id: 'agenda', label: 'Upcoming dates & tasks' },
  { id: 'activity', label: 'Activity by month' },
  { id: 'spending', label: 'Spending vs budget' },
  { id: 'pipeline', label: 'Pipeline snapshot' },
  { id: 'categories', label: 'Spending by category' },
  { id: 'funnel', label: 'Conversion funnel' },
] as const

export type DashboardWidgetId = (typeof DASHBOARD_WIDGETS)[number]['id']

export const DEFAULT_WIDGETS: DashboardWidgetId[] = ['kpis', 'agenda', 'activity', 'spending', 'pipeline', 'categories']

const KNOWN = new Set<string>(DASHBOARD_WIDGETS.map((w) => w.id))

/** Saved layout with unknown ids dropped; null or empty falls back to the default. */
export function resolveWidgets(saved: readonly string[] | null): DashboardWidgetId[] {
  const valid = (saved ?? []).filter((id): id is DashboardWidgetId => KNOWN.has(id))
  return valid.length > 0 ? valid : DEFAULT_WIDGETS
}
