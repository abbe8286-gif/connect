import { useEffect, useState } from 'react'
import { Button, Card, CardTitle, ErrorMessage, Field, Input } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import type { MfaApi } from '../../data/store'
import { errorMessage } from '../../lib/format'
import type { MfaEnrollment, MfaFactor } from '../../lib/types'

function MfaPanel({ mfa }: { mfa: MfaApi }) {
  const [factors, setFactors] = useState<MfaFactor[] | null>(null)
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function refresh() {
    try {
      setFactors((await mfa.listFactors()).filter((f) => f.status === 'verified'))
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  useEffect(() => {
    let active = true
    mfa
      .listFactors()
      .then((list) => active && setFactors(list.filter((f) => f.status === 'verified')))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [mfa])

  async function step(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (factors === null) return <p className="text-sm text-stone-500">{error ?? 'Checking two-factor status…'}</p>

  return (
    <div className="flex flex-col gap-3 text-sm text-stone-600">
      {factors.length > 0 ? (
        <>
          <p>
            <strong className="text-brand-700">Two-factor authentication is on.</strong> The database rejects data access from sessions that have
            not entered a code.
          </p>
          {factors.map((f) => (
            <div key={f.id} className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2">
              <span>{f.friendlyName ?? 'Authenticator app'}</span>
              <Button
                variant="ghost"
                size="sm"
                className="text-red-700"
                disabled={busy}
                onClick={() =>
                  window.confirm('Turn off two-factor authentication for this account?') &&
                  void step(async () => {
                    await mfa.unenroll(f.id)
                    await refresh()
                  })
                }
              >
                Remove
              </Button>
            </div>
          ))}
        </>
      ) : enrollment ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void step(async () => {
              await mfa.verifyEnrollment(enrollment.factorId, code)
              setEnrollment(null)
              setCode('')
              await refresh()
            })
          }}
        >
          <p>Scan the code with an authenticator app (1Password, Google Authenticator, …), then enter the 6-digit code.</p>
          <img src={enrollment.qrCode} alt="QR code for your authenticator app" className="h-44 w-44 self-center rounded-lg border border-stone-200 bg-white p-2" />
          <p className="break-all text-xs text-stone-500">
            Or enter this key manually: <code className="rounded bg-stone-100 px-1">{enrollment.secret}</code>
          </p>
          <Field label="Code from the app">
            {(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" value={code} onChange={(e) => setCode(e.target.value)} required />}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEnrollment(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Turn on
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p>Add a second step at sign-in with an authenticator app. Recommended before entering real data.</p>
          <Button className="self-start" disabled={busy} onClick={() => void step(async () => setEnrollment(await mfa.enroll()))}>
            Set up two-factor authentication
          </Button>
        </>
      )}
      <ErrorMessage message={error} />
    </div>
  )
}

export function SecuritySettings() {
  const { store, user } = useDataset()
  return (
    <Card>
      <CardTitle>Account & security</CardTitle>
      {store.mfa ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-stone-600">Signed in as {user?.email}. Password changes and account deletion are done in Supabase.</p>
          <MfaPanel mfa={store.mfa} />
        </div>
      ) : (
        <p className="text-sm text-stone-600">Demo mode has no account. Sign-in, two-factor authentication and server security apply once Supabase is connected.</p>
      )}
    </Card>
  )
}
