import { useRef, useState } from 'react'
import { Button, Card, CardTitle, ErrorMessage, Input } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { BACKUP_COLLECTIONS, createBackup, parseBackup, remapIds, type BackupCounts, type BackupFile } from '../../lib/backup'
import { downloadFile, errorMessage } from '../../lib/format'
import { todayIn } from '../../lib/period'
import type { RestoreMode } from '../../lib/types'

const LABELS: Record<(typeof BACKUP_COLLECTIONS)[number], string> = {
  stages: 'Stages',
  categories: 'Categories',
  connections: 'Connections',
  tags: 'Tags',
  connectionTags: 'Tag assignments',
  stageEvents: 'Stage history',
  dates: 'Dates',
  expenses: 'Expenses',
  budgets: 'Budgets',
  activities: 'Activities',
  tasks: 'Tasks',
  savedReports: 'Saved reports',
}

export function BackupSettings() {
  const { data, store, mutate } = useDataset()
  const fileInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ name: string; backup: BackupFile; counts: BackupCounts; warnings: string[] } | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [mode, setMode] = useState<RestoreMode>('merge')
  const [confirmText, setConfirmText] = useState('')
  const [safetyCopy, setSafetyCopy] = useState(true)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function exportBackup(suffix = '') {
    const backup = createBackup(data, store.mode)
    downloadFile(`connect-backup_${todayIn(data.profile.timezone)}${suffix}.json`, JSON.stringify(backup, null, 2), 'application/json')
  }

  async function chooseFile(file: File | undefined) {
    setStatus(null)
    setErrors([])
    setPending(null)
    if (!file) return
    const result = parseBackup(await file.text())
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    setPending({ name: file.name, backup: result.backup, counts: result.counts, warnings: result.warnings })
    setMode('merge')
    setConfirmText('')
  }

  async function restore() {
    if (!pending) return
    setBusy(true)
    setErrors([])
    try {
      if (mode === 'replace' && safetyCopy) exportBackup('_before-restore')
      let counts: Record<string, number> = {}
      await mutate(async (s) => {
        // A replace gets fresh ids so it never collides with rows that still exist anywhere.
        counts = await s.restore(mode === 'replace' ? remapIds(pending.backup.data) : pending.backup.data, mode)
      })
      const added = Object.values(counts).reduce((a, b) => a + b, 0)
      setStatus(mode === 'replace' ? `Restored ${added} records from ${pending.name}.` : `Added ${added} missing records from ${pending.name}.`)
      setPending(null)
      if (fileInput.current) fileInput.current.value = ''
    } catch (e) {
      setErrors([`Restore failed and nothing was changed: ${errorMessage(e)}`])
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardTitle>Backup & restore</CardTitle>
      <div className="flex flex-col gap-3 text-sm text-stone-600">
        <p>
          The backup is a JSON file with all connections, dates, expenses, budgets, activities, tasks, stage history, settings and saved reports.
          It contains no passwords or keys. Store it somewhere private; free hosting should not be your only copy.
        </p>
        <Button variant="secondary" onClick={() => exportBackup()} className="self-start">
          Export backup (JSON)
        </Button>

        <div className="border-t border-stone-200 pt-3">
          <label className="mb-1 block font-medium text-stone-800" htmlFor="backup-file">
            Restore from a backup
          </label>
          <input
            ref={fileInput}
            id="backup-file"
            type="file"
            accept="application/json,.json"
            onChange={(e) => void chooseFile(e.target.files?.[0])}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-sm file:font-medium"
          />
          <p className="mt-1 text-xs text-stone-500">The file is checked completely before anything is written.</p>
        </div>

        {errors.length > 0 && <ErrorMessage message={errors.join(' ')} />}
        {status && <p className="rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-brand-800">{status}</p>}

        {pending && (
          <div className="flex flex-col gap-3 rounded-lg border border-stone-200 p-3">
            <p className="font-medium text-stone-800">
              {pending.name}
              {pending.backup.exported_at && (
                <span className="font-normal text-stone-500"> · exported {new Date(pending.backup.exported_at).toLocaleString()}</span>
              )}
              <span className="font-normal text-stone-500"> · from {pending.backup.source === 'demo' ? 'demo mode' : 'Supabase'}</span>
            </p>
            {pending.warnings.map((w) => (
              <p key={w} className="text-xs text-amber-700">
                {w}
              </p>
            ))}
            <table className="text-xs">
              <thead className="text-left text-stone-500">
                <tr>
                  <th className="font-medium">Section</th>
                  <th className="text-right font-medium">In backup</th>
                  <th className="text-right font-medium">Currently</th>
                </tr>
              </thead>
              <tbody>
                {BACKUP_COLLECTIONS.map((key) => (
                  <tr key={key}>
                    <td>{LABELS[key]}</td>
                    <td className="text-right tabular-nums">{pending.counts[key]}</td>
                    <td className="text-right tabular-nums">{data[key].length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pending.backup.source === 'demo' && store.mode === 'supabase' && (
              <p className="text-xs font-medium text-amber-700">This backup was made in demo mode and contains fictitious data.</p>
            )}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 font-medium text-stone-800">How to restore</legend>
              <label className="flex items-start gap-2">
                <input type="radio" name="mode" checked={mode === 'merge'} onChange={() => setMode('merge')} className="mt-1" />
                <span>
                  <strong>Merge</strong>: add records from the backup that are missing here; keep everything that exists. Use this to recover
                  deleted items from a backup of this account.
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} className="mt-1" />
                <span>
                  <strong>Replace</strong>: delete all current data and settings, then load the backup. Use this for a full recovery or moving to a
                  new account.
                </span>
              </label>
            </fieldset>
            {mode === 'replace' && (
              <div className="flex flex-col gap-2 rounded-lg bg-red-50 p-3 text-red-800">
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={safetyCopy} onChange={(e) => setSafetyCopy(e.target.checked)} />
                  Download a backup of the current data first (recommended)
                </label>
                <label className="text-xs" htmlFor="confirm-replace">
                  Type <strong>REPLACE</strong> to confirm
                </label>
                <Input id="confirm-replace" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="h-9 bg-white" />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPending(null)}>
                Cancel
              </Button>
              <Button
                variant={mode === 'replace' ? 'danger' : 'primary'}
                disabled={busy || (mode === 'replace' && confirmText !== 'REPLACE')}
                onClick={() => void restore()}
              >
                {busy ? 'Restoring…' : mode === 'replace' ? 'Replace all data' : 'Merge into current data'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}
