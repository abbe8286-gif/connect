import { DATE_STATUSES, type Dataset } from './types'

export const BACKUP_SCHEMA_VERSION = 3

export interface BackupFile {
  app: 'connect-crm'
  schema_version: number
  exported_at: string
  source: 'supabase' | 'demo'
  data: Dataset
}

export const BACKUP_COLLECTIONS = [
  'stages',
  'categories',
  'connections',
  'tags',
  'connectionTags',
  'stageEvents',
  'dates',
  'expenses',
  'budgets',
  'activities',
  'tasks',
  'savedReports',
] as const satisfies readonly (keyof Dataset)[]

export type BackupCounts = Record<(typeof BACKUP_COLLECTIONS)[number], number>

export function createBackup(data: Dataset, source: BackupFile['source'], now = new Date()): BackupFile {
  return { app: 'connect-crm', schema_version: BACKUP_SCHEMA_VERSION, exported_at: now.toISOString(), source, data }
}

export function countRecords(data: Dataset): BackupCounts {
  return Object.fromEntries(BACKUP_COLLECTIONS.map((key) => [key, data[key].length])) as BackupCounts
}

export type ParseResult =
  | { ok: true; backup: BackupFile; counts: BackupCounts; warnings: string[] }
  | { ok: false; errors: string[] }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Validates a backup before anything is written: structure, required fields and that every
 * reference points at a record inside the same backup. Version 1 files (before activities,
 * tasks and saved reports existed) are upgraded with empty collections.
 */
export function parseBackup(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['The file is not valid JSON.'] }
  }
  if (!isObject(raw) || raw['app'] !== 'connect-crm' || !isObject(raw['data'])) {
    return { ok: false, errors: ['This is not a Connect backup file.'] }
  }
  const version = typeof raw['schema_version'] === 'number' ? raw['schema_version'] : 1
  if (version > BACKUP_SCHEMA_VERSION) {
    return { ok: false, errors: [`The backup is from a newer app version (schema ${version}). Update the app first.`] }
  }

  const input = raw['data']
  const errors: string[] = []
  const warnings: string[] = []
  if (version < BACKUP_SCHEMA_VERSION) warnings.push(`Older backup format (schema ${version}); missing sections are treated as empty.`)

  const list = (key: string): Record<string, unknown>[] => {
    const value = input[key]
    if (value === undefined) return []
    if (!Array.isArray(value) || !value.every(isObject)) {
      errors.push(`Section "${key}" is malformed.`)
      return []
    }
    return value
  }
  const profile = isObject(input['profile']) ? input['profile'] : null
  if (!profile) errors.push('Profile settings are missing.')

  const sections = Object.fromEntries(BACKUP_COLLECTIONS.map((key) => [key, list(key)])) as Record<(typeof BACKUP_COLLECTIONS)[number], Record<string, unknown>[]>
  const ids = (key: (typeof BACKUP_COLLECTIONS)[number]) => new Set(sections[key].map((r) => r['id']))
  const stageIds = ids('stages')
  const categoryIds = ids('categories')
  const connectionIds = ids('connections')
  const tagIds = ids('tags')
  const dateIds = ids('dates')
  const dateConnection = new Map(sections.dates.map((d) => [d['id'], d['connection_id']]))

  for (const key of BACKUP_COLLECTIONS) {
    const seen = new Set<unknown>()
    for (const row of sections[key]) {
      if (typeof row['id'] !== 'string') errors.push(`A record in "${key}" has no id.`)
      else if (seen.has(row['id'])) errors.push(`Duplicate id ${row['id']} in "${key}".`)
      seen.add(row['id'])
    }
  }

  const missing = (what: string, row: Record<string, unknown>) => errors.push(`${what} (record ${String(row['id'])}).`)
  for (const c of sections.connections) {
    if (!stageIds.has(c['stage_id'])) missing('A connection points at a stage that is not in the backup', c)
    if (typeof c['display_name'] !== 'string' || !c['display_name'].trim()) missing('A connection has no name', c)
  }
  const pairs = new Set<string>()
  for (const a of sections.connectionTags) {
    if (!connectionIds.has(a['connection_id']) || !tagIds.has(a['tag_id'])) missing('A tag assignment points at a missing connection or tag', a)
    const pair = String(a['connection_id']) + ':' + String(a['tag_id'])
    if (pairs.has(pair)) missing('Duplicate tag assignment', a)
    pairs.add(pair)
  }
  for (const e of sections.stageEvents) {
    if (!connectionIds.has(e['connection_id'])) missing('Stage history points at a missing connection', e)
  }
  for (const d of sections.dates) {
    if (!connectionIds.has(d['connection_id'])) missing('A date points at a missing connection', d)
    if (!DATE_STATUSES.includes(d['status'] as never)) missing('A date has an unknown status', d)
  }
  for (const e of sections.expenses) {
    if (!categoryIds.has(e['category_id'])) missing('An expense points at a missing category', e)
    if (e['connection_id'] !== null && e['connection_id'] !== undefined && !connectionIds.has(e['connection_id'])) missing('An expense points at a missing connection', e)
    if (e['date_id'] !== null && e['date_id'] !== undefined) {
      if (!dateIds.has(e['date_id'])) missing('An expense points at a missing date', e)
      else if (dateConnection.get(e['date_id']) !== e['connection_id']) missing("A date-linked expense does not use the date's connection", e)
    }
    const amount = Number(e['amount'])
    if (!Number.isFinite(amount) || amount <= 0) missing('An expense has an invalid amount', e)
  }
  for (const a of sections.activities) {
    if (!connectionIds.has(a['connection_id'])) missing('An activity points at a missing connection', a)
  }
  for (const t of sections.tasks) {
    if (t['connection_id'] !== null && t['connection_id'] !== undefined && !connectionIds.has(t['connection_id'])) missing('A task points at a missing connection', t)
  }

  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 20) }

  const data = {
    profile: {
      sources: [],
      date_outcomes: [],
      dashboard_widgets: null,
      ...profile,
    },
    ...Object.fromEntries(
      BACKUP_COLLECTIONS.map((key) => [key, key === 'stages' ? sections.stages.map((s) => ({ hidden: false, ...s })) : sections[key]]),
    ),
  } as unknown as Dataset

  const source = raw['source'] === 'supabase' || raw['mode'] === 'supabase' ? 'supabase' : 'demo'
  const exportedAt = typeof raw['exported_at'] === 'string' ? raw['exported_at'] : ''
  return {
    ok: true,
    backup: { app: 'connect-crm', schema_version: BACKUP_SCHEMA_VERSION, exported_at: exportedAt, source, data },
    counts: countRecords(data),
    warnings,
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/**
 * Gives every record a fresh id (and rewrites all references) so a backup can replace the
 * data in any account, including one that still holds the original rows.
 */
export function remapIds(data: Dataset, newId: () => string = () => crypto.randomUUID()): Dataset {
  const keep = new Set([data.profile.id])
  const mapping = new Map<string, string>()
  const { profile, ...records } = data
  const json = JSON.stringify(records).replace(UUID, (id) => {
    if (keep.has(id)) return id
    let next = mapping.get(id)
    if (!next) {
      next = newId()
      mapping.set(id, next)
    }
    return next
  })
  return { profile, ...(JSON.parse(json) as Omit<Dataset, 'profile'>) }
}
