import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, CardTitle, ErrorMessage } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { DASHBOARD_WIDGETS, resolveWidgets, type DashboardWidgetId } from '../../lib/dashboardWidgets'
import { errorMessage } from '../../lib/format'

export function DashboardSettings() {
  const { data, mutate } = useDataset()
  const [error, setError] = useState<string | null>(null)
  const visible = resolveWidgets(data.profile.dashboard_widgets)
  const hidden = DASHBOARD_WIDGETS.filter((w) => !visible.includes(w.id)).map((w) => w.id)
  const label = new Map(DASHBOARD_WIDGETS.map((w) => [w.id, w.label]))

  function save(next: DashboardWidgetId[] | null) {
    setError(null)
    mutate((store) => store.updateProfile({ dashboard_widgets: next })).catch((e: unknown) => setError(errorMessage(e)))
  }

  function move(index: number, direction: -1 | 1) {
    const next = [...visible]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target]!, next[index]!]
    save(next)
  }

  return (
    <Card>
      <CardTitle
        aside={
          <Button variant="ghost" size="sm" onClick={() => save(null)}>
            Restore default
          </Button>
        }
      >
        Home dashboard
      </CardTitle>
      <ul className="flex flex-col gap-1 text-sm">
        {visible.map((id, index) => (
          <li key={id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked
              aria-label={`Show ${label.get(id)}`}
              disabled={visible.length === 1}
              onChange={() => save(visible.filter((w) => w !== id))}
            />
            <span className="flex-1">{label.get(id)}</span>
            <Button variant="ghost" size="sm" aria-label={`Move ${label.get(id)} up`} disabled={index === 0} onClick={() => move(index, -1)}>
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Move ${label.get(id)} down`} disabled={index === visible.length - 1} onClick={() => move(index, 1)}>
              <ArrowDown className="h-4 w-4" />
            </Button>
          </li>
        ))}
        {hidden.map((id) => (
          <li key={id} className="flex items-center gap-2 text-stone-500">
            <input type="checkbox" checked={false} aria-label={`Show ${label.get(id)}`} onChange={() => save([...visible, id])} />
            <span className="flex-1">{label.get(id)}</span>
          </li>
        ))}
      </ul>
      <ErrorMessage message={error} />
    </Card>
  )
}
