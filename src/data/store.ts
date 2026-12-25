import type { AppUser, Dataset, Inserts, MfaEnrollment, MfaFactor, MutableTable, ProfilePatch, RestoreMode } from '../lib/types'

export type StoreMode = 'supabase' | 'demo'

export interface MfaApi {
  listFactors(): Promise<MfaFactor[]>
  /** Starts TOTP enrollment; the factor becomes active after verifyEnrollment. */
  enroll(): Promise<MfaEnrollment>
  verifyEnrollment(factorId: string, code: string): Promise<void>
  unenroll(factorId: string): Promise<void>
  /** Completes sign-in for a password session that still needs a code. */
  verifySignIn(code: string): Promise<void>
}

export interface PhotoApi {
  /** Stores a prepared image as the connection's photo and deletes the one it replaces. */
  set(connectionId: string, image: Blob): Promise<void>
  /** Deletes the connection's photo, if any. */
  clear(connectionId: string): Promise<void>
  /** Displayable URLs keyed by photo path; Supabase URLs are signed and expire after an hour. */
  urls(paths: string[]): Promise<Record<string, string>>
}

/**
 * The app loads the owner's whole dataset (single user, modest volume) and computes
 * analytics client-side. Writes go through this interface and are followed by a reload,
 * so database-side effects (stage history, cascades) are always reflected.
 */
export interface DataStore {
  readonly mode: StoreMode
  getUser(): Promise<AppUser | null>
  onAuthChange(callback: (user: AppUser | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  loadAll(): Promise<Dataset>
  /** Returns the new record's id. */
  insert<T extends MutableTable>(table: T, row: Inserts[T]): Promise<string>
  update<T extends MutableTable>(table: T, id: string, patch: Partial<Inserts[T]>): Promise<void>
  remove(table: MutableTable, id: string): Promise<void>
  changeStage(connectionId: string, stageId: string, reason: string | null): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<void>
  /** Restores a validated backup in one transaction; returns inserted counts per collection. */
  restore(data: Dataset, mode: RestoreMode): Promise<Record<string, number>>
  readonly photos: PhotoApi
  /** Present only where supported (Supabase). */
  readonly mfa: MfaApi | null
  /** Present only in demo mode. */
  resetDemo?(): Promise<void>
}
