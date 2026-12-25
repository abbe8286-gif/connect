import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppUser, Connection, Dataset, DateRecord, ExpenseCategory, Stage } from '../lib/types'
import { createDemoStore } from './demoStore'
import type { DataStore } from './store'
import { createSupabaseStore } from './supabaseStore'

/** Demo mode is the default during development; a production build must opt in explicitly. */
const DEMO_ALLOWED = import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true'

function createStore(): DataStore | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY)?.trim()
  if (url && key) return createSupabaseStore(url, key)
  return DEMO_ALLOWED ? createDemoStore() : null
}

/** Null when a production build has no backend configured and demo mode was not enabled. */
export const configuredStore = createStore()

// Signed photo URLs last an hour; treat them as valid for 50 minutes and renew early.
const PHOTO_URL_VALID_MS = 50 * 60 * 1000
const PHOTO_URL_RENEW_MS = 20 * 60 * 1000
const PHOTO_URL_CHECK_MS = 5 * 60 * 1000

interface Lookups {
  stageById: Map<string, Stage>
  connectionById: Map<string, Connection>
  categoryById: Map<string, ExpenseCategory>
  dateById: Map<string, DateRecord>
}

interface DataContextValue {
  store: DataStore
  user: AppUser | null
  authReady: boolean
  data: Dataset | null
  lookups: Lookups
  /** Displayable URL per connection photo path; missing while loading or if unavailable. */
  photoUrls: Readonly<Record<string, string>>
  loadError: string | null
  reload: () => Promise<void>
  /** Runs a write, then reloads the dataset. Errors propagate to the caller for display. */
  mutate: (write: (store: DataStore) => Promise<void>) => Promise<void>
}

const DataContext = createContext<DataContextValue | null>(null)

function buildLookups(data: Dataset | null): Lookups {
  return {
    stageById: new Map(data?.stages.map((s) => [s.id, s])),
    connectionById: new Map(data?.connections.map((c) => [c.id, c])),
    categoryById: new Map(data?.categories.map((c) => [c.id, c])),
    dateById: new Map(data?.dates.map((d) => [d.id, d])),
  }
}

export function DataProvider({ store, children }: { store: DataStore; children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [data, setData] = useState<Dataset | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    store.getUser().then((current) => {
      if (!active) return
      setUser(current)
      setAuthReady(true)
    })
    const unsubscribe = store.onAuthChange((next) => {
      setUser(next)
      if (!next) setData(null)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [store])

  const reload = useCallback(async () => {
    try {
      setData(await store.loadAll())
      setLoadError(null)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load data')
    }
  }, [store])

  // Load once per signed-in identity, after any MFA step.
  const loadKey = user && !user.mfaPending ? user.id : null
  useEffect(() => {
    // Fetching from the backend is an external sync; state is only set after the request resolves.
    // oxlint-disable-next-line react/set-state-in-effect
    if (loadKey) void reload()
  }, [loadKey, reload])

  const mutate = useCallback(
    async (write: (s: DataStore) => Promise<void>) => {
      await write(store)
      await reload()
    },
    [store, reload],
  )

  const lookups = useMemo(() => buildLookups(data), [data])

  // Reusing still-valid URLs keeps images cached by the browser across reloads after writes.
  const photoCache = useRef(new Map<string, { url: string; expiresAt: number }>())
  const [photoUrls, setPhotoUrls] = useState<Readonly<Record<string, string>>>({})
  useEffect(() => {
    const cache = photoCache.current
    const connections = data?.connections ?? []
    let active = true
    const sync = () => {
      const now = Date.now()
      const due = connections.flatMap((c) => {
        const hit = c.photo_path ? cache.get(c.photo_path) : undefined
        return c.photo_path && (!hit || hit.expiresAt - now < PHOTO_URL_RENEW_MS) ? [c.photo_path] : []
      })
      if (due.length === 0) return
      store.photos
        .urls(due)
        .then((urls) => {
          const expiresAt = Date.now() + PHOTO_URL_VALID_MS
          for (const [path, url] of Object.entries(urls)) cache.set(path, { url, expiresAt })
          if (active) setPhotoUrls(Object.fromEntries([...cache].map(([path, entry]) => [path, entry.url])))
        })
        .catch(() => {
          // Photos are optional; initials are shown until the next attempt.
        })
    }
    sync()
    const timer = window.setInterval(sync, PHOTO_URL_CHECK_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [data, store])

  const value = useMemo<DataContextValue>(
    () => ({ store, user, authReady, data, lookups, photoUrls, loadError, reload, mutate }),
    [store, user, authReady, data, lookups, photoUrls, loadError, reload, mutate],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataContextValue {
  const context = useContext(DataContext)
  if (!context) throw new Error('useData must be used inside DataProvider')
  return context
}

/** For pages rendered under the authenticated shell, where the dataset is guaranteed loaded. */
export function useDataset(): DataContextValue & { data: Dataset } {
  const context = useData()
  if (!context.data) throw new Error('Dataset not loaded')
  return context as DataContextValue & { data: Dataset }
}
