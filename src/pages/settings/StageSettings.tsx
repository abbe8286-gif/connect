import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, ErrorMessage, FormActions, Input, Modal, Select } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { errorMessage } from '../../lib/format'
import type { Stage, StageKind } from '../../lib/types'

function HideStage({ stage, onClose }: { stage: Stage; onClose: () => void }) {
  const { data, mutate } = useDataset()
  const inStage = data.connections.filter((c) => c.stage_id === stage.id)
  const targets = data.stages.filter((s) => s.id !== stage.id && !s.hidden).sort((a, b) => a.position - b.position)
  const [target, setTarget] = useState(targets[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await mutate(async (store) => {
        for (const c of inStage) await store.changeStage(c.id, target, `Stage "${stage.name}" was hidden`)
        await store.update('stages', stage.id, { hidden: true })
      })
      onClose()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Hidden stages are no longer offered for moves. Stage history that mentions <strong>{stage.name}</strong> is kept as is.
      </p>
      {inStage.length > 0 && (
        <label className="flex flex-col gap-1">
          <span>
            Move the {inStage.length} connection{inStage.length === 1 ? '' : 's'} currently in this stage to:
          </span>
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            {targets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <span className="text-xs text-stone-500">Each move is recorded in that connection's stage history.</span>
        </label>
      )}
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || (inStage.length > 0 && !target)} onClick={() => void confirm()}>
          Hide stage
        </Button>
      </FormActions>
    </div>
  )
}

export function StageSettings() {
  const { data, mutate } = useDataset()
  const [error, setError] = useState<string | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [hiding, setHiding] = useState<Stage | null>(null)
  const [newName, setNewName] = useState('')
  const stages = [...data.stages].sort((a, b) => a.position - b.position)
  const usage = (id: string) =>
    data.connections.filter((c) => c.stage_id === id).length + data.stageEvents.filter((e) => e.to_stage_id === id || e.from_stage_id === id).length

  async function run(write: Parameters<typeof mutate>[0]) {
    setError(null)
    try {
      await mutate(write)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  function move(index: number, direction: -1 | 1) {
    const a = stages[index]
    const b = stages[index + direction]
    if (!a || !b) return
    void run(async (store) => {
      await store.update('stages', a.id, { position: b.position })
      await store.update('stages', b.id, { position: a.position })
    })
  }

  function saveName(stage: Stage) {
    const name = names[stage.id]?.trim()
    if (!name || name === stage.name) return
    void run((store) => store.update('stages', stage.id, { name }))
  }

  return (
    <Card>
      <CardTitle>Pipeline stages</CardTitle>
      <p className="mb-3 text-xs text-stone-500">
        Renaming keeps history (it refers to stages by id). Stages used by connections or history can be hidden but not deleted.
      </p>
      <ul className="flex flex-col gap-2">
        {stages.map((stage, index) => {
          const used = usage(stage.id)
          return (
            <li key={stage.id} className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                aria-label={`Color for ${stage.name}`}
                value={stage.color}
                onChange={(e) => void run((store) => store.update('stages', stage.id, { color: e.target.value }))}
                className="h-8 w-8 shrink-0 cursor-pointer rounded border border-stone-300"
              />
              <Input
                aria-label="Stage name"
                value={names[stage.id] ?? stage.name}
                onChange={(e) => setNames((n) => ({ ...n, [stage.id]: e.target.value }))}
                onBlur={() => saveName(stage)}
                onKeyDown={(e) => e.key === 'Enter' && saveName(stage)}
                maxLength={60}
                className="h-8 min-w-36 flex-1"
              />
              <Select
                aria-label={`Type of ${stage.name}`}
                value={stage.kind}
                onChange={(e) => void run((store) => store.update('stages', stage.id, { kind: e.target.value as StageKind }))}
                className="h-8 w-auto"
              >
                <option value="active">Active</option>
                <option value="closed">Closed</option>
              </Select>
              {stage.hidden && <Badge>Hidden</Badge>}
              <span className="flex">
                <Button variant="ghost" size="sm" aria-label={`Move ${stage.name} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Move ${stage.name} down`} disabled={index === stages.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                {stage.hidden ? (
                  <Button variant="ghost" size="sm" aria-label={`Show ${stage.name}`} onClick={() => void run((store) => store.update('stages', stage.id, { hidden: false }))}>
                    <Eye className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={`Hide ${stage.name}`} onClick={() => setHiding(stage)}>
                    <EyeOff className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-700"
                  aria-label={`Delete ${stage.name}`}
                  disabled={used > 0}
                  title={used > 0 ? 'In use; hide it instead' : 'Delete'}
                  onClick={() => window.confirm(`Delete stage "${stage.name}"?`) && void run((store) => store.remove('stages', stage.id))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!newName.trim()) return
          const position = Math.max(0, ...stages.map((s) => s.position)) + 1
          void run(async (store) => {
            await store.insert('stages', { name: newName.trim(), kind: 'active', color: '#64748b', position, hidden: false })
          }).then(() => setNewName(''))
        }}
      >
        <Input aria-label="New stage name" placeholder="New stage name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} className="h-9" />
        <Button type="submit" variant="secondary" size="sm" className="h-9">
          Add stage
        </Button>
      </form>
      <ErrorMessage message={error} />
      <Modal title={hiding ? `Hide "${hiding.name}"` : ''} open={hiding !== null} onClose={() => setHiding(null)}>
        {hiding && <HideStage stage={hiding} onClose={() => setHiding(null)} />}
      </Modal>
    </Card>
  )
}
