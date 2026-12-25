import { useEffect, useState } from 'react'
import { applyUpdate, onUpdateReady } from '../lib/serviceWorker'

export function UpdateBanner() {
  const [ready, setReady] = useState(false)
  useEffect(() => onUpdateReady(setReady), [])
  if (!ready) return null
  return (
    <div role="status" className="flex items-center justify-center gap-3 bg-brand-700 px-4 py-2 text-xs font-medium text-white">
      A new version of Connect is available.
      <button className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25" onClick={applyUpdate}>
        Reload to update
      </button>
    </div>
  )
}
