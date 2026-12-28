import { useState } from 'react'
import { Button, ErrorMessage, Input, Modal, Select } from './ui'
import { useDataset } from '../data/DataProvider'
import { changeTags, matchesTags, tagsFor } from '../lib/tags'
import { errorMessage } from '../lib/format'
import type { Dataset, Tag } from '../lib/types'

export function TagChip({ tag }: { tag: Tag }) {
  return <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium text-stone-800"
    style={{ borderColor: tag.color, backgroundColor: tag.color + '18' }}>
    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
    <span className="truncate">{tag.name}{tag.archived_at ? ' · archived' : ''}</span>
  </span>
}

export function ConnectionTagChips({ data, id }: { data: Dataset; id: string }) {
  const tags = tagsFor(data, id)
  return tags.length ? <span className="flex flex-wrap gap-1">{tags.map((tag) => <TagChip key={tag.id} tag={tag} />)}</span> : null
}

function TagOptions({ tags, selected, onChange }: { tags: Tag[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState('')
  const visible = tags.filter((t) => (t.name + ' ' + (t.category ?? '')).toLowerCase().includes(query.toLowerCase()))
  return <div className="flex flex-col gap-2">
    <Input type="search" aria-label="Search tags" placeholder="Search tags or categories" value={query} onChange={(e) => setQuery(e.target.value)} />
    <div className="max-h-64 overflow-y-auto">
      {visible.map((tag) => <label key={tag.id} className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-stone-50">
        <input type="checkbox" checked={selected.includes(tag.id)} onChange={(e) => onChange(e.target.checked ? [...selected, tag.id] : selected.filter((id) => id !== tag.id))} />
        <TagChip tag={tag} /><span className="text-xs text-stone-500">{tag.category}</span>
      </label>)}
      {!visible.length && <p className="py-3 text-sm text-stone-500">No matching tags. Manage tags in Settings.</p>}
    </div>
  </div>
}

export function TagFilter({ data, ids, mode, onChange }: { data: Dataset; ids: string[]; mode: 'any' | 'all'; onChange: (ids: string[], mode: 'any' | 'all') => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [draftMode, setDraftMode] = useState<'any' | 'all'>('any')
  return <>
    <Button variant="secondary" onClick={() => { setDraft(ids); setDraftMode(mode); setOpen(true) }}>Tags{ids.length ? ` (${ids.length})` : ''}</Button>
    <Modal title="Filter by tags" open={open} onClose={() => setOpen(false)} confirmDiscard={false}>
      <div className="flex flex-col gap-3">
        <Select aria-label="Tag matching" value={draftMode} onChange={(e) => setDraftMode(e.target.value as 'any' | 'all')}>
          <option value="any">Match any selected tag</option><option value="all">Match all selected tags</option>
        </Select>
        <TagOptions tags={data.tags} selected={draft} onChange={setDraft} />
        <div className="flex gap-2"><Button variant="secondary" onClick={() => setDraft([])}>Clear</Button>
          <Button className="flex-1" onClick={() => { onChange(draft, draftMode); setOpen(false) }}>Apply filter</Button></div>
      </div>
    </Modal>
  </>
}

export function TagEditor({ connectionIds, onClose }: { connectionIds: string[]; onClose: () => void }) {
  const { data, mutate } = useDataset()
  const single = connectionIds.length === 1
  const initial = single ? tagsFor(data, connectionIds[0]!).map((t) => t.id) : []
  const [selected, setSelected] = useState(initial)
  const [operation, setOperation] = useState<'add' | 'remove'>('add')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setError(null)
    try {
      const add = single ? selected.filter((id) => !initial.includes(id)) : operation === 'add' ? selected : []
      const remove = single ? initial.filter((id) => !selected.includes(id)) : operation === 'remove' ? selected : []
      await mutate(async (store) => changeTags(store, await store.loadAll(), connectionIds, add, remove))
      onClose()
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  const options = data.tags.filter((t) => !t.archived_at || initial.includes(t.id) || operation === 'remove')
  return <Modal title={single ? 'Edit connection tags' : 'Bulk edit tags'} open onClose={onClose} confirmDiscard={false}>
    <div className="flex flex-col gap-3">
      {!single && <Select aria-label="Bulk operation" value={operation} onChange={(e) => { setOperation(e.target.value as 'add' | 'remove'); setSelected([]) }}>
        <option value="add">Assign tags</option><option value="remove">Remove tags</option>
      </Select>}
      <TagOptions tags={options} selected={selected} onChange={setSelected} />
      <ErrorMessage message={error} />
      <Button disabled={busy || (!single && !selected.length)} onClick={() => void save()}>Save tags</Button>
    </div>
  </Modal>
}

export function readTagFilter(params: URLSearchParams) {
  return { ids: params.getAll('tag'), mode: params.get('tagMode') === 'all' ? 'all' as const : 'any' as const }
}
export function writeTagFilter(params: URLSearchParams, ids: string[], mode: 'any' | 'all') {
  const next = new URLSearchParams(params)
  next.delete('tag'); next.delete('tagMode')
  for (const id of ids) next.append('tag', id)
  if (ids.length && mode === 'all') next.set('tagMode', 'all')
  return next
}
export { matchesTags }
