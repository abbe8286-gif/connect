import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type { AppUser, Dataset, Inserts, MutableTable, Profile, ProfilePatch } from '../lib/types'
import type { DataStore, MfaApi, PhotoApi } from './store'

const PAGE_SIZE = 1000
const PHOTO_BUCKET = 'connection-photos'
const SIGNED_URL_SECONDS = 3600

/** Turns Postgres constraint errors into messages the owner can act on. */
function friendlyError(error: { code?: string; message: string }): Error {
  switch (error.code) {
    case '23505':
      return new Error('This already exists (for example, a budget for the same month and scope).')
    case '23503':
      return new Error('A linked record no longer exists or belongs to another account. Reload and try again.')
    case '23514':
      return new Error('Some values are not allowed. Check amounts, dates and links.')
    case '42501':
      return new Error('Not permitted. Your session may have expired or needs your authenticator code; sign in again.')
    case 'mfa_verification_failed':
    case 'mfa_challenge_expired':
      return new Error('That code was not accepted. Use the current code from your authenticator app.')
    default:
      return /failed to fetch|networkerror|load failed/i.test(error.message)
        ? new Error('Could not reach Supabase. Check your internet connection and the project URL.')
        : new Error(error.message)
  }
}

export function createSupabaseStore(url: string, anonKey: string): DataStore {
  const client: SupabaseClient = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  })

  async function toAppUser(session: Session | null): Promise<AppUser | null> {
    if (!session) return null
    const { data } = await client.auth.mfa.getAuthenticatorAssuranceLevel()
    const mfaPending = data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2'
    return { id: session.user.id, email: session.user.email ?? null, mfaPending }
  }

  async function fetchAll<T>(table: string, orderBy: string): Promise<T[]> {
    const rows: T[] = []
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await client
        .from(table)
        .select('*')
        .order(orderBy, { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
      if (error) throw new Error(`Could not load ${table}: ${friendlyError(error).message}`)
      rows.push(...((data ?? []) as T[]))
      if (!data || data.length < PAGE_SIZE) return rows
    }
  }

  async function currentUserId(): Promise<string> {
    const { data } = await client.auth.getSession()
    const id = data.session?.user.id
    if (!id) throw new Error('Not signed in')
    return id
  }

  async function verifiedTotpFactorId(): Promise<string> {
    const { data, error } = await client.auth.mfa.listFactors()
    if (error) throw friendlyError(error)
    const factor = data.totp[0]
    if (!factor) throw new Error('No authenticator is set up for this account.')
    return factor.id
  }

  const mfa: MfaApi = {
    async listFactors() {
      const { data, error } = await client.auth.mfa.listFactors()
      if (error) throw friendlyError(error)
      return data.all
        .filter((f) => f.factor_type === 'totp')
        .map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null, status: f.status === 'verified' ? 'verified' : 'unverified' }))
    },
    async enroll() {
      // Clear abandoned enrollments so a new one can start.
      const { data: existing } = await client.auth.mfa.listFactors()
      for (const factor of existing?.all ?? []) {
        if (factor.factor_type === 'totp' && factor.status !== 'verified') await client.auth.mfa.unenroll({ factorId: factor.id })
      }
      const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` })
      if (error) throw friendlyError(error)
      return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
    },
    async verifyEnrollment(factorId, code) {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
      if (error) throw friendlyError(error)
    },
    async unenroll(factorId) {
      const { error } = await client.auth.mfa.unenroll({ factorId })
      if (error) throw friendlyError(error)
    },
    async verifySignIn(code) {
      const factorId = await verifiedTotpFactorId()
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
      if (error) throw friendlyError(error)
    },
  }

  async function photoPathOf(connectionId: string): Promise<string | null> {
    const { data, error } = await client.from('connections').select('photo_path').eq('id', connectionId).single()
    if (error) throw friendlyError(error)
    return (data as { photo_path: string | null }).photo_path
  }

  /** Best effort: a leftover file is invisible to the app and only reachable by its owner. */
  async function deletePhotoFile(path: string) {
    await client.storage.from(PHOTO_BUCKET).remove([path])
  }

  async function setPhotoPath(connectionId: string, path: string | null) {
    const { error } = await client.from('connections').update({ photo_path: path }).eq('id', connectionId)
    if (error) throw friendlyError(error)
  }

  const photos: PhotoApi = {
    async set(connectionId, image) {
      const [userId, previous] = await Promise.all([currentUserId(), photoPathOf(connectionId)])
      const path = `${userId}/${connectionId}/${crypto.randomUUID()}.jpg`
      const { error } = await client.storage
        .from(PHOTO_BUCKET)
        .upload(path, image, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false })
      if (error) throw new Error(`Could not upload the photo: ${friendlyError(error).message}`)
      try {
        await setPhotoPath(connectionId, path)
      } catch (e) {
        await deletePhotoFile(path)
        throw e
      }
      if (previous) await deletePhotoFile(previous)
    },
    async clear(connectionId) {
      const previous = await photoPathOf(connectionId)
      if (!previous) return
      await setPhotoPath(connectionId, null)
      await deletePhotoFile(previous)
    },
    async urls(paths) {
      if (paths.length === 0) return {}
      const { data, error } = await client.storage.from(PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS)
      if (error) throw friendlyError(error)
      return Object.fromEntries(data.flatMap((item) => (item.path && item.signedUrl ? [[item.path, item.signedUrl]] : [])))
    },
  }

  return {
    mode: 'supabase',
    mfa,
    photos,

    async getUser() {
      const { data } = await client.auth.getSession()
      return toAppUser(data.session)
    },

    onAuthChange(callback) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        // Supabase calls must not be awaited inside this callback; defer the MFA level lookup.
        setTimeout(() => void toAppUser(session).then(callback), 0)
      })
      return () => data.subscription.unsubscribe()
    },

    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw friendlyError(error)
    },

    async signOut() {
      const { error } = await client.auth.signOut()
      if (error) throw friendlyError(error)
    },

    async loadAll(): Promise<Dataset> {
      const userId = await currentUserId()
      const profileResult = await client
        .from('profiles')
        .select('id, base_currency, timezone, sources, date_outcomes, dashboard_widgets')
        .eq('id', userId)
        .single()
      if (profileResult.error) throw new Error(`Could not load profile: ${friendlyError(profileResult.error).message}`)

      const [stages, categories, connections, stageEvents, dates, expenses, budgets, activities, tasks, savedReports, tags, connectionTags] = await Promise.all([
        fetchAll<Dataset['stages'][number]>('stages', 'position'),
        fetchAll<Dataset['categories'][number]>('expense_categories', 'position'),
        fetchAll<Dataset['connections'][number]>('connections', 'created_at'),
        fetchAll<Dataset['stageEvents'][number]>('stage_events', 'changed_at'),
        fetchAll<Dataset['dates'][number]>('dates', 'starts_at'),
        fetchAll<Dataset['expenses'][number]>('expenses', 'spent_on'),
        fetchAll<Dataset['budgets'][number]>('budgets', 'month'),
        fetchAll<Dataset['activities'][number]>('activities', 'occurred_at'),
        fetchAll<Dataset['tasks'][number]>('tasks', 'created_at'),
        fetchAll<Dataset['savedReports'][number]>('saved_reports', 'name'),
        fetchAll<Dataset['tags'][number]>('tags', 'name'),
        fetchAll<Dataset['connectionTags'][number]>('connection_tags', 'created_at'),
      ])
      return {
        profile: profileResult.data as Profile,
        tags,
        connectionTags,
        stages,
        categories,
        connections,
        stageEvents,
        dates,
        expenses,
        budgets,
        activities,
        tasks,
        savedReports,
      }
    },

    async insert<T extends MutableTable>(table: T, row: Inserts[T]) {
      const { data, error } = await client.from(table).insert(row).select('id').single()
      if (error) throw friendlyError(error)
      return (data as { id: string }).id
    },

    async update<T extends MutableTable>(table: T, id: string, patch: Partial<Inserts[T]>) {
      const { error } = await client.from(table).update(patch as Record<string, unknown>).eq('id', id)
      if (error) throw friendlyError(error)
    },

    async remove(table, id) {
      const photo = table === 'connections' ? await photoPathOf(id) : null
      const { error } = await client.from(table).delete().eq('id', id)
      if (error) throw friendlyError(error)
      if (photo) await deletePhotoFile(photo)
    },

    async changeStage(connectionId, stageId, reason) {
      const { error } = await client.rpc('change_connection_stage', {
        p_connection_id: connectionId,
        p_stage_id: stageId,
        p_reason: reason,
      })
      if (error) throw friendlyError(error)
    },

    async updateProfile(patch: ProfilePatch) {
      const userId = await currentUserId()
      const { error } = await client.from('profiles').update(patch).eq('id', userId)
      if (error) throw friendlyError(error)
    },

    async restore(data, mode) {
      const { data: counts, error } = await client.rpc('restore_backup', { p_data: data, p_mode: mode })
      if (error) throw friendlyError(error)
      return counts as Record<string, number>
    },
  }
}
