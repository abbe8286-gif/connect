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
  insert<T extends MutableTable>(table: T, row: Inserts[T]): Promise<void>
  update<T extends MutableTable>(table: T, id: string, patch: Partial<Inserts[T]>): Promise<void>
  remove(table: MutableTable, id: string): Promise<void>
  changeStage(connectionId: string, stageId: string, reason: string | null): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<void>
  /** Restores a validated backup in one transaction; returns inserted counts per collection. */
  restore(data: Dataset, mode: RestoreMode): Promise<Record<string, number>>
  /** Present only where supported (Supabase). */
  readonly mfa: MfaApi | null
  /** Present only in demo mode. */
  resetDemo?(): Promise<void>
}
