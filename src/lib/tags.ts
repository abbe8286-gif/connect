import type { DataStore } from '../data/store'
import type { Dataset, Tag } from './types'

export const TAG_COLORS = ['#64748b', '#0d9488', '#0284c7', '#4f46e5', '#9333ea', '#db2777', '#dc2626', '#d97706', '#16a34a']

export function tagsFor(data: Dataset, connectionId: string): Tag[] {
  const ids = new Set(data.connectionTags.filter((a) => a.connection_id === connectionId).map((a) => a.tag_id))
  return data.tags.filter((t) => ids.has(t.id)).sort((a, b) => a.name.localeCompare(b.name))
}

export function matchesTags(data: Dataset, connectionId: string, ids: string[], mode: 'any' | 'all'): boolean {
  if (!ids.length) return true
  const assigned = new Set(data.connectionTags.filter((a) => a.connection_id === connectionId).map((a) => a.tag_id))
  return mode === 'all' ? ids.every((id) => assigned.has(id)) : ids.some((id) => assigned.has(id))
}

export async function changeTags(store: DataStore, data: Dataset, connections: string[], add: string[], remove: string[]) {
  const selected = new Set(connections)
  const removed = new Set(remove)
  const existing = new Set(data.connectionTags.filter((a) => selected.has(a.connection_id)).map((a) => a.connection_id + ':' + a.tag_id))
  for (const a of data.connectionTags) {
    if (selected.has(a.connection_id) && removed.has(a.tag_id)) await store.remove('connection_tags', a.id)
  }
  for (const connection_id of selected) for (const tag_id of new Set(add)) {
    if (!existing.has(connection_id + ':' + tag_id)) await store.insert('connection_tags', { connection_id, tag_id })
  }
}

/** Move each assignment to the destination, skipping connections already carrying it. */
export async function mergeTags(store: DataStore, data: Dataset, source: string, target: string) {
  if (source === target) throw new Error('Choose a different destination tag')
  const targetConnections = new Set(data.connectionTags.filter((t) => t.tag_id === target).map((t) => t.connection_id))
  for (const a of data.connectionTags.filter((t) => t.tag_id === source)) {
    if (targetConnections.has(a.connection_id)) await store.remove('connection_tags', a.id)
    else await store.update('connection_tags', a.id, { tag_id: target })
  }
  await store.update('tags', source, { archived_at: new Date().toISOString() })
}

/** Scope related records by a set of connection ids, preserving one row per record. */
export function scopeByTags(data: Dataset, ids: string[], mode: 'any' | 'all'): Dataset {
  if (!ids.length) return data
  const connections = data.connections.filter((c) => matchesTags(data, c.id, ids, mode))
  const allowed = new Set(connections.map((c) => c.id))
  const keep = <T extends { connection_id: string | null }>(rows: T[]) => rows.filter((r) => r.connection_id !== null && allowed.has(r.connection_id))
  return { ...data, connections, connectionTags: keep(data.connectionTags), dates: keep(data.dates),
    expenses: keep(data.expenses), activities: keep(data.activities), tasks: keep(data.tasks),
    stageEvents: keep(data.stageEvents), budgets: keep(data.budgets) }
}
