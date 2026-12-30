import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { Button, Card, CardTitle, ErrorMessage } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { DASHBOARD_WIDGETS, resolveWidgets, WIDGET_LABELS, type DashboardWidgetId } from '../../lib/dashboardWidgets'
import { errorMessage } from '../../lib/format'
import { useIsMobile } from '../../lib/useMediaQuery'

export function DashboardSettings() {
  const { data, mutate } = useDataset()
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { section } = useParams()
  const isMobile = useIsMobile()
  const panel = useRef<HTMLDivElement>(null)
  const visible = resolveWidgets(data.profile.dashboard_widgets)
  const hidden = DASHBOARD_WIDGETS.filter((w) => !visible.includes(w.id)).map((w) => w.id)

  // Desktop Settings renders all sections together, including when linked from Progress.
  useEffect(() => {
    if (!isMobile && section === 'dashboard') panel.current?.scrollIntoView({ block: 'start' })
  }, [section, isMobile])

  async function save(next: DashboardWidgetId[] | null) {
    setError(null)
    setSaving(true)
    try {
      await mutate((store) => store.updateProfile({ dashboard_widgets: next }))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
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
      <div ref={panel} className="scroll-mt-20">
        <CardTitle
          aside={
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => save(null)}>
              Restore default
            </Button>
          }
        >
          Progress graphs
        </CardTitle>
      </div>
      <p className="mb-3 text-sm text-stone-600">
        Choose and order the graphs on Home → Progress. Today and KPI cards always have their own tabs.
      </p>
      <fieldset disabled={saving} aria-busy={saving} aria-label="Progress graphs">
        <ul className="divide-y divide-stone-100 text-sm">
          {[...visible, ...hidden].map((id, index) => {
            const checked = index < visible.length
            const label = WIDGET_LABELS.get(id)
            return (
              <li key={id} className="flex items-center gap-1">
                <label className="flex min-h-11 flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-label={`Show ${label}`}
                    disabled={checked && visible.length === 1}
                    onChange={() => save(checked ? visible.filter((w) => w !== id) : [...visible, id])}
                  />
                  <span className={checked ? undefined : 'text-stone-500'}>{label}</span>
                </label>
                {checked && (
                  <>
                    <Button variant="ghost" size="sm" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                      <ArrowUp className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button variant="ghost" size="sm" aria-label={`Move ${label} down`} disabled={index === visible.length - 1} onClick={() => move(index, 1)}>
                      <ArrowDown className="h-4 w-4" aria-hidden />
                    </Button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </fieldset>
      <ErrorMessage message={error} />
    </Card>
  )
}
