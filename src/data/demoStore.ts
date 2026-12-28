import { baseAmount } from '../lib/money'
import { DATASET_KEY, type Dataset, type Inserts, type MutableTable, type ProfilePatch } from '../lib/types'
import { createDemoDataset, DEFAULT_DATE_OUTCOMES, DEMO_OWNER_ID } from './demoSeed'
import type { DataStore } from './store'

const STORAGE_KEY = 'connect-crm-demo-v1'

type Row = Record<string, unknown>

/** Upgrades demo data saved by earlier versions in place, keeping every existing record. */
export function normalizeDataset(data: Partial<Dataset> & Pick<Dataset, 'profile'>): Dataset {
  return {
    ...data,
    profile: {
      ...data.profile,
      date_outcomes: data.profile.date_outcomes ?? [...DEFAULT_DATE_OUTCOMES],
      dashboard_widgets: data.profile.dashboard_widgets ?? null,
    },
    stages: (data.stages ?? []).map((s) => ({ ...s, hidden: s.hidden ?? false })),
    categories: data.categories ?? [],
    tags: data.tags ?? [],
    connectionTags: data.connectionTags ?? [],
    connections: (data.connections ?? []).map((c) => ({ ...c, photo_path: c.photo_path ?? null })),
    stageEvents: data.stageEvents ?? [],
    dates: data.dates ?? [],
    expenses: data.expenses ?? [],
    budgets: data.budgets ?? [],
    activities: data.activities ?? [],
    tasks: data.tasks ?? [],
    savedReports: data.savedReports ?? [],
  }
}

function read(): Dataset {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (raw) {
    try {
      return normalizeDataset(JSON.parse(raw) as Dataset)
    } catch {
      // Corrupt demo data is simply re-seeded.
    }
  }
  const seeded = createDemoDataset()
  write(seeded)
  return seeded
}

function write(data: Dataset) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
}

function rowsOf(data: Dataset, table: MutableTable): Row[] {
  return data[DATASET_KEY[table]] as unknown as Row[]
}

const hasId = (rows: readonly { id: string }[], id: unknown) => rows.some((r) => r.id === id)

/** Mirrors the database constraints from supabase/migrations so demo mode fails the same way. */
function validate(data: Dataset, table: MutableTable, row: Row, id: string | null) {
  const dateMustMatch = () => {
    if (!row['date_id']) return
    const date = data.dates.find((d) => d.id === row['date_id'])
    if (!date) throw new Error('Unknown date')
    if (date.connection_id !== row['connection_id']) throw new Error("A linked date must belong to the same connection")
  }
  switch (table) {
    case 'connections':
      if (!hasId(data.stages, row['stage_id'])) throw new Error('Unknown stage')
      return
    case 'dates':
      if (!hasId(data.connections, row['connection_id'])) throw new Error('Unknown connection')
      return
    case 'expenses':
      if (row['connection_id'] && !hasId(data.connections, row['connection_id'])) throw new Error('Unknown connection')
      if (!hasId(data.categories, row['category_id'])) throw new Error('Unknown category')
      dateMustMatch()
      return
    case 'budgets': {
      const duplicate = data.budgets.some(
        (b) => b.id !== id && b.month === row['month'] && (b.connection_id ?? null) === (row['connection_id'] ?? null),
      )
      if (duplicate) throw new Error('A budget for this month and scope already exists')
      return
    }
    case 'activities':
      if (!hasId(data.connections, row['connection_id'])) throw new Error('Unknown connection')
      dateMustMatch()
      return
    case 'tasks':
      if (row['connection_id'] && !hasId(data.connections, row['connection_id'])) throw new Error('Unknown connection')
      if (row['date_id'] && !row['connection_id']) throw new Error('A task linked to a date needs a connection')
      dateMustMatch()
      return
    case 'tags':
      if (!String(row['name'] ?? '').trim()) throw new Error('Tag name is required')
      if (data.tags.some((t) => t.id !== id && t.name.toLowerCase() === String(row['name']).trim().toLowerCase())) throw new Error('A tag with this name already exists')
      return
    case 'connection_tags':
      if (!hasId(data.connections, row['connection_id']) || !hasId(data.tags, row['tag_id'])) throw new Error('Unknown connection or tag')
      if (data.connectionTags.some((t) => t.id !== id && t.connection_id === row['connection_id'] && t.tag_id === row['tag_id'])) throw new Error('Tag already assigned')
      return
    case 'saved_reports':
    case 'stages':
    case 'expense_categories':
      return
    default: {
      const unhandled: never = table
      throw new Error(`Unknown table: ${String(unhandled)}`)
    }
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`
}

function withDerived(table: MutableTable, row: Row): Row {
  if (table !== 'expenses') return row
  return { ...row, base_amount: baseAmount(Number(row['amount']), Number(row['exchange_rate'])) }
}

export function createDemoStore(): DataStore {
  const user = { id: DEMO_OWNER_ID, email: null, mfaPending: false }

  function logStage(data: Dataset, connectionId: string, from: string | null, to: string, reason: string | null) {
    data.stageEvents.push({
      id: crypto.randomUUID(),
      owner_id: DEMO_OWNER_ID,
      connection_id: connectionId,
      from_stage_id: from,
      to_stage_id: to,
      reason,
      changed_at: new Date().toISOString(),
    })
  }

  function setPhoto(connectionId: string, photo: string | null) {
    const data = read()
    const connection = data.connections.find((c) => c.id === connectionId)
    if (!connection) throw new Error('Connection not found')
    connection.photo_path = photo
    try {
      write(data)
    } catch {
      throw new Error('Demo storage in this browser is full. Remove some photos or reset the demo data.')
    }
  }

  return {
    mode: 'demo',
    mfa: null,
    // Demo photos are stored inline as data URLs, so the "path" is already displayable.
    photos: {
      async set(connectionId, image) {
        setPhoto(connectionId, await blobToDataUrl(image))
      },
      async clear(connectionId) {
        setPhoto(connectionId, null)
      },
      async urls(paths) {
        return Object.fromEntries(paths.filter((p) => p.startsWith('data:image/')).map((p) => [p, p]))
      },
    },
    async getUser() {
      return user
    },
    onAuthChange() {
      return () => {}
    },
    async signIn() {},
    async signOut() {},

    async loadAll() {
      return read()
    },

    async insert<T extends MutableTable>(table: T, row: Inserts[T]) {
      const data = read()
      const record = row as unknown as Row
      validate(data, table, record, null)
      const now = new Date().toISOString()
      const id = crypto.randomUUID()
      const extra = table === 'connections' ? { photo_path: null } : {}
      const created = withDerived(table, { ...record, ...extra, id, owner_id: DEMO_OWNER_ID, created_at: now, updated_at: now })
      rowsOf(data, table).push(created)
      if (table === 'connections') logStage(data, id, null, String(created['stage_id']), null)
      write(data)
      return id
    },

    async update<T extends MutableTable>(table: T, id: string, patch: Partial<Inserts[T]>) {
      const data = read()
      const rows = rowsOf(data, table)
      const index = rows.findIndex((r) => r['id'] === id)
      const existing = rows[index]
      if (!existing) throw new Error('Record not found')
      const next = withDerived(table, { ...existing, ...(patch as Row), updated_at: new Date().toISOString() })
      validate(data, table, next, id)
      rows[index] = next
      if (table === 'connections' && next['stage_id'] !== existing['stage_id']) {
        logStage(data, id, String(existing['stage_id']), String(next['stage_id']), null)
      }
      write(data)
    },

    async remove(table, id) {
      const data = read()
      switch (table) {
        case 'connections': {
          data.connections = data.connections.filter((c) => c.id !== id)
          data.connectionTags = data.connectionTags.filter((t) => t.connection_id !== id)
          data.dates = data.dates.filter((d) => d.connection_id !== id)
          data.stageEvents = data.stageEvents.filter((e) => e.connection_id !== id)
          data.budgets = data.budgets.filter((b) => b.connection_id !== id)
          data.activities = data.activities.filter((a) => a.connection_id !== id)
          data.tasks = data.tasks.filter((t) => t.connection_id !== id)
          data.expenses = data.expenses.map((e) => (e.connection_id === id ? { ...e, connection_id: null, date_id: null } : e))
          break
        }
        case 'tags':
          data.tags = data.tags.filter((t) => t.id !== id)
          data.connectionTags = data.connectionTags.filter((t) => t.tag_id !== id)
          break
        case 'dates':
          data.dates = data.dates.filter((d) => d.id !== id)
          data.expenses = data.expenses.map((e) => (e.date_id === id ? { ...e, date_id: null } : e))
          data.activities = data.activities.map((a) => (a.date_id === id ? { ...a, date_id: null } : a))
          data.tasks = data.tasks.map((t) => (t.date_id === id ? { ...t, date_id: null } : t))
          break
        case 'stages':
          if (data.connections.some((c) => c.stage_id === id) || data.stageEvents.some((e) => e.to_stage_id === id || e.from_stage_id === id)) {
            throw new Error('This stage is used by connections or history. Hide it instead.')
          }
          data.stages = data.stages.filter((s) => s.id !== id)
          break
        case 'expense_categories':
          if (data.expenses.some((e) => e.category_id === id)) throw new Error('This category is used by expenses. Deactivate it instead.')
          data.categories = data.categories.filter((c) => c.id !== id)
          break
        case 'connection_tags':
        case 'expenses':
        case 'budgets':
        case 'activities':
        case 'tasks':
        case 'saved_reports': {
          const key = DATASET_KEY[table]
          ;(data as unknown as Record<string, Row[]>)[key] = rowsOf(data, table).filter((r) => r['id'] !== id)
          break
        }
        default: {
          const unhandled: never = table
          throw new Error(`Unknown table: ${String(unhandled)}`)
        }
      }
      write(data)
    },

    async changeStage(connectionId, stageId, reason) {
      const data = read()
      const connection = data.connections.find((c) => c.id === connectionId)
      if (!connection) throw new Error('Connection not found')
      if (!hasId(data.stages, stageId)) throw new Error('Unknown stage')
      if (connection.stage_id === stageId) return
      logStage(data, connectionId, connection.stage_id, stageId, reason)
      connection.stage_id = stageId
      connection.updated_at = new Date().toISOString()
      write(data)
    },

    async updateProfile(patch: ProfilePatch) {
      const data = read()
      data.profile = { ...data.profile, ...patch }
      write(data)
    },

    async restore(backup, mode) {
      const current = read()
      const incoming = normalizeDataset(backup)
      const counts: Record<string, number> = {}
      const collections = ['stages', 'categories', 'connections', 'tags', 'connectionTags', 'stageEvents', 'dates', 'expenses', 'budgets', 'activities', 'tasks', 'savedReports'] as const
      const next: Dataset =
        mode === 'replace'
          ? { ...normalizeDataset({ profile: { ...current.profile, ...incoming.profile, id: DEMO_OWNER_ID } }) }
          : current
      for (const key of collections) {
        const existing = new Set((next[key] as { id: string }[]).map((r) => r.id))
        const added = (incoming[key] as { id: string }[])
          .filter((r) => !existing.has(r.id))
          .map((r) => ({ ...r, owner_id: DEMO_OWNER_ID }))
        ;(next as unknown as Record<string, unknown[]>)[key] = [...(next[key] as unknown[]), ...added]
        counts[key] = added.length
      }
      next.expenses = next.expenses.map((e) => ({ ...e, base_amount: baseAmount(Number(e.amount), Number(e.exchange_rate)) }))
      write(next)
      return counts
    },

    async resetDemo() {
      localStorage.removeItem(STORAGE_KEY)
    },
  }
}
