import { useState, type FormEvent } from 'react'
import { TagChip } from '../../components/Tags'
import { Button, Card, CardTitle, ErrorMessage, Field, Input, Modal, Select } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { errorMessage } from '../../lib/format'
import { mergeTags, TAG_COLORS } from '../../lib/tags'
import type { Tag } from '../../lib/types'

function TagForm({ tag, close }: { tag: Tag | null; close: () => void }) {
  const { mutate } = useDataset()
  const [name, setName] = useState(tag?.name ?? '')
  const [category, setCategory] = useState(tag?.category ?? '')
  const [color, setColor] = useState(tag?.color ?? TAG_COLORS[0]!)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true); setError(null)
    try {
      const row = { name: name.trim(), category: category.trim() || null, color, archived_at: tag?.archived_at ?? null }
      await mutate(async (s) => { if (tag) await s.update('tags', tag.id, row); else await s.insert('tags', row) })
      close()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <Modal title={tag ? 'Edit tag' : 'Create tag'} open onClose={close}>
    <form onSubmit={save} className="flex flex-col gap-3">
      <Field label="Name">{(id) => <Input id={id} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Category" hint="Optional group for organizing tags.">{(id) => <Input id={id} maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} />}</Field>
      <fieldset><legend className="mb-2 text-sm font-medium">Color</legend>
        <div className="flex flex-wrap gap-2">{TAG_COLORS.map((c) => <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={color === c}
          onClick={() => setColor(c)} className={`h-8 w-8 rounded-full ${color === c ? 'ring-2 ring-stone-700 ring-offset-2' : ''}`} style={{ backgroundColor: c }} />)}
          <input type="color" aria-label="Custom color" value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
      </fieldset>
      <ErrorMessage message={error} />
      <Button type="submit" disabled={busy}>Save tag</Button>
    </form>
  </Modal>
}

export function TagSettings() {
  const { data, mutate } = useDataset()
  const [editing, setEditing] = useState<Tag | 'new' | null>(null)
  const [merging, setMerging] = useState<Tag | null>(null)
  const [target, setTarget] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(write: Parameters<typeof mutate>[0], done?: () => void) {
    setBusy(true); setError(null)
    try { await mutate(write); done?.() } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  const tags = [...data.tags].sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at) || (a.category ?? '').localeCompare(b.category ?? '') || a.name.localeCompare(b.name))
  return <Card>
    <CardTitle>Tags management</CardTitle>
    <p className="mb-3 text-sm text-stone-500">Organize connection tags. Archived tags remain visible on existing connections.</p>
    <ul className="divide-y divide-stone-100">
      {tags.map((tag) => <li key={tag.id} className="flex flex-wrap items-center gap-2 py-2">
        <TagChip tag={tag} />
        <span className="text-xs text-stone-500">{[tag.category, `${data.connectionTags.filter((a) => a.tag_id === tag.id).length} connections`].filter(Boolean).join(' · ')}</span>
        <div className="ml-auto flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(tag)}>Edit</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run((s) => s.update('tags', tag.id, { archived_at: tag.archived_at ? null : new Date().toISOString() }))}>{tag.archived_at ? 'Restore' : 'Archive'}</Button>
          {!tag.archived_at && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setMerging(tag); setTarget(''); setError(null) }}>Merge</Button>}
        </div>
      </li>)}
    </ul>
    {!tags.length && <p className="mb-3 text-sm text-stone-500">No tags yet.</p>}
    <ErrorMessage message={error} />
    <Button className="mt-3" onClick={() => setEditing('new')}>Create tag</Button>
    {editing && <TagForm key={editing === 'new' ? 'new' : editing.id} tag={editing === 'new' ? null : editing} close={() => setEditing(null)} />}
    {merging && <Modal title={`Merge ${merging.name}`} open onClose={() => setMerging(null)} confirmDiscard={false}>
      <div className="flex flex-col gap-3">
        <p className="text-sm">Move all assignments to the destination and archive the original tag. Duplicate assignments are removed.</p>
        <Select aria-label="Destination tag" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose destination</option>
          {tags.filter((t) => t.id !== merging.id && !t.archived_at).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <ErrorMessage message={error} />
        <Button disabled={!target || busy} onClick={() => void run((s) => s.loadAll().then((fresh) => mergeTags(s, fresh, merging.id, target)), () => setMerging(null))}>Merge tags</Button>
      </div>
    </Modal>}
  </Card>
}
