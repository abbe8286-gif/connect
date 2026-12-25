import { beforeEach, describe, expect, it } from 'vitest'
import { createBackup, parseBackup, remapIds } from '../lib/backup'
import { computeKpis } from '../lib/analytics'
import type { Dataset } from '../lib/types'
import { createDemoDataset } from './demoSeed'
import { createDemoStore } from './demoStore'

const memory = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  },
})

const STORAGE_KEY = 'connect-crm-demo-v1'
const NOW = new Date('2026-12-25T14:00:00Z')

function seedStorage(data: Dataset = createDemoDataset(NOW)) {
  memory.set(STORAGE_KEY, JSON.stringify(data))
}

const totals = (data: Dataset) => {
  const k = computeKpis({ data, range: { from: '2026-10-01', to: '2026-12-31' }, today: '2026-12-25', now: NOW.toISOString() })
  return { spent: k.totalSpentMinor, completed: k.completedDates, remaining: k.budget?.remainingMinor }
}

beforeEach(() => {
  memory.clear()
  seedStorage()
})

describe('demo store workflows', () => {
  it('creates, moves and deletes a connection with history and cascades', async () => {
    const store = createDemoStore()
    const before = await store.loadAll()
    const [first, second] = before.stages
    await store.insert('connections', {
      display_name: 'Test', city: null, source: 'Hinge', first_contact_on: '2026-12-20', stage_id: first!.id, goals: null, notes: null, archived_at: null,
    })
    let data = await store.loadAll()
    const created = data.connections.find((c) => c.display_name === 'Test')!
    expect(data.stageEvents.filter((e) => e.connection_id === created.id)).toHaveLength(1)

    await store.changeStage(created.id, second!.id, 'Replied')
    data = await store.loadAll()
    const moved = data.stageEvents.filter((e) => e.connection_id === created.id).at(-1)!
    expect(moved).toMatchObject({ from_stage_id: first!.id, to_stage_id: second!.id, reason: 'Replied' })

    await store.insert('dates', {
      connection_id: created.id, starts_at: '2026-12-21T18:00:00Z', ends_at: null, status: 'completed', venue: null, planned_cost: null, outcome: 'Unsure', notes: null,
    })
    data = await store.loadAll()
    const dateId = data.dates.find((d) => d.connection_id === created.id)!.id
    const categoryId = data.categories[0]!.id
    await store.insert('expenses', {
      connection_id: created.id, date_id: dateId, category_id: categoryId, spent_on: '2026-12-21', amount: 10, currency: 'EUR', exchange_rate: 11.25, description: null,
    })
    await expect(
      store.insert('expenses', {
        connection_id: data.connections[0]!.id, date_id: dateId, category_id: categoryId, spent_on: '2026-12-21', amount: 5, currency: 'SEK', exchange_rate: 1, description: null,
      }),
    ).rejects.toThrow(/same connection/)
    await store.insert('activities', { connection_id: created.id, type: 'call', occurred_at: '2026-12-22T10:00:00Z', notes: null, date_id: dateId })
    await store.insert('tasks', { title: 'Follow up', connection_id: created.id, date_id: null, due_at: null, priority: 'normal', notes: null, completed_at: null })

    data = await store.loadAll()
    expect(data.expenses.find((e) => e.date_id === dateId)?.base_amount).toBe(112.5)

    await store.remove('connections', created.id)
    data = await store.loadAll()
    expect(data.dates.some((d) => d.connection_id === created.id)).toBe(false)
    expect(data.activities.some((a) => a.connection_id === created.id)).toBe(false)
    expect(data.tasks.some((t) => t.connection_id === created.id)).toBe(false)
    expect(data.stageEvents.some((e) => e.connection_id === created.id)).toBe(false)
    const kept = data.expenses.find((e) => e.amount === 10 && e.currency === 'EUR')!
    expect(kept).toMatchObject({ connection_id: null, date_id: null })
  })

  it('adds, replaces and removes a connection photo, and keeps photos out of plain updates', async () => {
    const store = createDemoStore()
    const stageId = (await store.loadAll()).stages[0]!.id
    const id = await store.insert('connections', {
      display_name: 'Photo', city: null, source: null, first_contact_on: '2026-12-20', stage_id: stageId, goals: null, notes: null, archived_at: null,
    })
    const photoOf = async () => (await store.loadAll()).connections.find((c) => c.id === id)!.photo_path
    expect(await photoOf()).toBeNull()

    await store.photos.set(id, new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }))
    const first = await photoOf()
    expect(first).toBe('data:image/jpeg;base64,/9j/')
    expect(await store.photos.urls([first!, 'owner/other/file.jpg'])).toEqual({ [first!]: first })

    await store.update('connections', id, { notes: 'Edited' })
    expect(await photoOf()).toBe(first)

    await store.photos.clear(id)
    expect(await photoOf()).toBeNull()
    await expect(store.photos.set('missing', new Blob([]))).rejects.toThrow(/not found/)
  })

  it('refuses to delete stages and categories that are in use', async () => {
    const store = createDemoStore()
    const data = await store.loadAll()
    await expect(store.remove('stages', data.connections[0]!.stage_id)).rejects.toThrow(/Hide it instead/)
    await expect(store.remove('expense_categories', data.expenses[0]!.category_id)).rejects.toThrow(/Deactivate/)
  })

  it('rejects a duplicate budget for the same month and scope', async () => {
    const store = createDemoStore()
    const existing = (await store.loadAll()).budgets[0]!
    await expect(store.insert('budgets', { month: existing.month, limit_amount: 1, currency: 'SEK', connection_id: null })).rejects.toThrow(/already exists/)
  })

  it('upgrades demo data saved by the earlier version without losing records', async () => {
    const legacy = createDemoDataset(NOW) as Partial<Dataset> & Dataset
    delete (legacy as Partial<Dataset>).activities
    delete (legacy as Partial<Dataset>).tasks
    delete (legacy as Partial<Dataset>).savedReports
    const legacyProfile = { ...legacy.profile } as Partial<Dataset['profile']>
    delete legacyProfile.date_outcomes
    delete legacyProfile.dashboard_widgets
    seedStorage({ ...legacy, profile: legacyProfile as Dataset['profile'] })

    const data = await createDemoStore().loadAll()
    expect(data.connections).toHaveLength(legacy.connections.length)
    expect(data.activities).toEqual([])
    expect(data.profile.date_outcomes.length).toBeGreaterThan(0)
    expect(totals(data)).toEqual(totals(legacy))
  })
})

describe('backup and restore', () => {
  it('round-trips through export, validation and replace restore with identical totals', async () => {
    const store = createDemoStore()
    const original = await store.loadAll()
    const file = JSON.stringify(createBackup(original, 'demo', NOW))
    const parsed = parseBackup(file)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.counts.connections).toBe(original.connections.length)
    expect(parsed.counts.expenses).toBe(original.expenses.length)

    await store.update('connections', original.connections[0]!.id, { display_name: 'Changed' })
    await store.restore(remapIds(parsed.backup.data), 'replace')
    const restored = await store.loadAll()
    expect(restored.connections).toHaveLength(original.connections.length)
    expect(restored.connections.some((c) => c.display_name === 'Changed')).toBe(false)
    expect(restored.connections.some((c) => c.id === original.connections[0]!.id)).toBe(false)
    expect(totals(restored)).toEqual(totals(original))
  })

  it('merge restore adds only missing records', async () => {
    const store = createDemoStore()
    const original = await store.loadAll()
    const backup = createBackup(original, 'demo', NOW)
    await store.remove('expenses', original.expenses[0]!.id)
    const counts = await store.restore(backup.data, 'merge')
    expect(counts['expenses']).toBe(1)
    expect(counts['connections']).toBe(0)
    expect((await store.loadAll()).expenses).toHaveLength(original.expenses.length)
  })

  it('rejects malformed or inconsistent backups before anything is written', () => {
    expect(parseBackup('not json')).toMatchObject({ ok: false })
    expect(parseBackup(JSON.stringify({ app: 'other', data: {} }))).toMatchObject({ ok: false })
    const data = createDemoDataset(NOW)
    const linked = data.expenses.find((e) => e.date_id)!
    const broken = { ...data, expenses: data.expenses.map((e) => (e.id === linked.id ? { ...e, connection_id: data.connections.at(-1)!.id } : e)) }
    const result = parseBackup(JSON.stringify(createBackup(broken, 'demo', NOW)))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/date's connection/)
    const newer = parseBackup(JSON.stringify({ ...createBackup(data, 'demo', NOW), schema_version: 99 }))
    expect(newer).toMatchObject({ ok: false })
  })

  it('accepts version 1 backups (before activities and tasks) with a warning', () => {
    const data = createDemoDataset(NOW) as Partial<Dataset>
    delete data.activities
    delete data.tasks
    delete data.savedReports
    const result = parseBackup(JSON.stringify({ app: 'connect-crm', mode: 'demo', exported_at: NOW.toISOString(), data }))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.warnings[0]).toMatch(/Older backup/)
      expect(result.counts.activities).toBe(0)
    }
  })

  it('remapping ids keeps every reference consistent', () => {
    const data = createDemoDataset(NOW)
    const remapped = remapIds(data)
    expect(remapped.connections[0]!.id).not.toBe(data.connections[0]!.id)
    expect(parseBackup(JSON.stringify(createBackup(remapped, 'demo', NOW))).ok).toBe(true)
    expect(totals(remapped)).toEqual(totals(data))
  })
})
