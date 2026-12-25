import type { FunnelStep } from '../lib/analytics'
import { formatPercent } from '../lib/format'

/** Horizontal bars with the exact numbers as text, so the chart never relies on color or shape alone. */
export function FunnelChart({ cohort, steps }: { cohort: number; steps: FunnelStep[] }) {
  if (cohort === 0) return <p className="text-sm text-stone-500">No new connections in this range, so there is no cohort to follow.</p>
  return (
    <div>
      <ol className="flex flex-col gap-2">
        {steps.map((step) => (
          <li key={step.label} className="grid grid-cols-[minmax(5.5rem,11rem)_minmax(2rem,1fr)_5.5rem] items-center gap-2 text-sm">
            <span className="truncate text-stone-600" title={step.label}>
              {step.label}
            </span>
            <span className="h-3 rounded-full bg-stone-100">
              <span className="block h-full rounded-full bg-brand-600" style={{ width: `${((step.ofCohort ?? 0) * 100).toFixed(1)}%` }} />
            </span>
            <span className="text-right tabular-nums">
              {step.count} <span className="text-xs text-stone-500">({formatPercent(step.ofCohort)})</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-stone-500">
        Cohort: {cohort} connection{cohort === 1 ? '' : 's'} first contacted in the range; milestones counted up to today.
        {steps.some((s) => s.skippedPrevious > 0) &&
          ` Some reached a step without the previous one (${steps
            .filter((s) => s.skippedPrevious > 0)
            .map((s) => `${s.skippedPrevious} at "${s.label}"`)
            .join(', ')}).`}
      </p>
    </div>
  )
}
