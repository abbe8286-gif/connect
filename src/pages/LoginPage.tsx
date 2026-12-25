import { useState, type FormEvent } from 'react'
import { Button, ErrorMessage, Field, Input } from '../components/ui'
import { useData } from '../data/DataProvider'
import { errorMessage } from '../lib/format'

export function LoginPage() {
  const { store } = useData()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await store.signIn(email.trim(), password)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-stone-50 px-4">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-8 w-8" />
          <h1 className="text-xl font-semibold">Sign in to Connect</h1>
        </div>
        <Field label="Email">
          {(id) => <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />}
        </Field>
        <Field label="Password">
          {(id) => (
            <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          )}
        </Field>
        <ErrorMessage message={error} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-center text-xs text-stone-500">Private app. Accounts are created by the owner in Supabase.</p>
      </form>
    </div>
  )
}

export function MfaChallengePage() {
  const { store } = useData()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!store.mfa) return
    setBusy(true)
    setError(null)
    try {
      await store.mfa.verifySignIn(code)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-stone-50 px-4">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Enter your authenticator code</h1>
        <p className="text-sm text-stone-600">Two-factor authentication is on for this account.</p>
        <Field label="6-digit code">
          {(id) => (
            <Input id={id} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" value={code} onChange={(e) => setCode(e.target.value)} autoFocus required />
          )}
        </Field>
        <ErrorMessage message={error} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Checking…' : 'Verify'}
        </Button>
        <Button variant="ghost" onClick={() => void store.signOut()}>
          Use a different account
        </Button>
      </form>
    </div>
  )
}

export function SetupRequiredPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-stone-50 px-4">
      <div className="flex max-w-md flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-700 shadow-sm">
        <h1 className="text-xl font-semibold text-stone-900">Setup required</h1>
        <p>
          This build has no backend configured. Set <code className="rounded bg-stone-100 px-1">VITE_SUPABASE_URL</code> and{' '}
          <code className="rounded bg-stone-100 px-1">VITE_SUPABASE_PUBLISHABLE_KEY</code> in the hosting environment and redeploy.
        </p>
        <p className="text-stone-500">
          To publish a demo instead, set <code className="rounded bg-stone-100 px-1">VITE_DEMO_MODE=true</code>. Demo data stays in each visitor's browser.
        </p>
      </div>
    </div>
  )
}
