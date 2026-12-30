import { Columns3, DatabaseBackup, FlaskConical, LayoutGrid, Shield, SlidersHorizontal, Tags } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import { Button, Card, CardTitle, ErrorMessage, Field, Input, ListRow, PageHeader, Select } from '../components/ui'
import { useIsMobile } from '../lib/useMediaQuery'
import { useDataset } from '../data/DataProvider'
import { errorMessage } from '../lib/format'
import { CURRENCIES } from '../lib/money'
import { BackupSettings } from './settings/BackupSettings'
import { CategorySettings } from './settings/CategorySettings'
import { DashboardSettings } from './settings/DashboardSettings'
import { SecuritySettings } from './settings/SecuritySettings'
import { StageSettings } from './settings/StageSettings'
import { TagSettings } from './settings/TagSettings'

const splitList = (value: string) => [...new Set(value.split(',').map((s) => s.trim()).filter(Boolean))]

function PreferenceSettings() {
  const { data, mutate } = useDataset()
  const [currency, setCurrency] = useState(data.profile.base_currency)
  const [timezone, setTimezone] = useState(data.profile.timezone)
  const [sources, setSources] = useState(data.profile.sources.join(', '))
  const [outcomes, setOutcomes] = useState(data.profile.date_outcomes.join(', '))
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const timezones = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone')
    return all.includes(data.profile.timezone) ? all : [data.profile.timezone, ...all]
  }, [data.profile.timezone])
  const currencyChanged = currency !== data.profile.base_currency

  async function save(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setSaved(false)
    if (currencyChanged && !window.confirm(`Change base currency to ${currency}? Existing expenses and budgets keep their recorded amounts and are not converted.`)) return
    try {
      await mutate((s) => s.updateProfile({ base_currency: currency, timezone, sources: splitList(sources), date_outcomes: splitList(outcomes) }))
      setSaved(true)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Card>
      <CardTitle>Preferences</CardTitle>
      <form onSubmit={save} className="flex flex-col gap-3">
        <Field label="Base currency" hint={currencyChanged ? 'Existing amounts are not converted when you change this.' : 'Totals and budgets use this currency.'}>
          {(id) => (
            <Select id={id} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {[...new Set([data.profile.base_currency, ...CURRENCIES])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Time zone" hint="Used to group dates, tasks and spending by day and month.">
          {(id) => (
            <Select id={id} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {timezones.map((tz) => (
                <option key={tz}>{tz}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Sources" hint="Comma-separated, e.g. Hinge, Friends, Event">
          {(id) => <Input id={id} value={sources} onChange={(e) => setSources(e.target.value)} />}
        </Field>
        <Field label="Date outcome values" hint="Offered when a date is completed. Existing outcomes are kept if you remove a value.">
          {(id) => <Input id={id} value={outcomes} onChange={(e) => setOutcomes(e.target.value)} />}
        </Field>
        <ErrorMessage message={error} />
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-sm text-brand-700">Saved</span>}
          <Button type="submit">Save preferences</Button>
        </div>
      </form>
    </Card>
  )
}

function DemoSettings() {
  const { store, reload } = useDataset()
  if (!store.resetDemo) return null
  return (
    <Card>
      <CardTitle>Demo mode</CardTitle>
      <div className="flex flex-col gap-3 text-sm text-stone-600">
        <p>
          Data lives only in this browser and is never sent anywhere. Add your Supabase URL and anon key to{' '}
          <code className="rounded bg-stone-100 px-1">.env.local</code> to use a real, private account. Demo data is never copied there automatically.
        </p>
        <Button
          variant="danger"
          className="self-start"
          onClick={async () => {
            if (!window.confirm('Reset demo data? All changes made in demo mode will be lost.')) return
            await store.resetDemo?.()
            await reload()
          }}
        >
          Reset demo data
        </Button>
      </div>
    </Card>
  )
}

const SECTIONS = [
  { id: 'account', label: 'Account & security', subtitle: 'Sign-in and two-factor authentication', icon: Shield, render: () => <SecuritySettings /> },
  { id: 'preferences', label: 'Preferences', subtitle: 'Currency, time zone, sources, outcomes', icon: SlidersHorizontal, render: () => <PreferenceSettings /> },
  {
    id: 'pipeline',
    label: 'Pipeline & categories',
    subtitle: 'Stages and expense categories',
    icon: Columns3,
    render: () => (
      <div className="flex flex-col gap-4">
        <StageSettings />
        <CategorySettings />
      </div>
    ),
  },
  { id: 'tags', label: 'Tags management', subtitle: 'Create and organize connection tags', icon: Tags, render: () => <TagSettings /> },
  { id: 'dashboard', label: 'Dashboard', subtitle: 'Choose and order Progress graphs', icon: LayoutGrid, render: () => <DashboardSettings /> },
  { id: 'backup', label: 'Backup & export', subtitle: 'Download or restore your data', icon: DatabaseBackup, render: () => <BackupSettings /> },
  { id: 'demo', label: 'Demo mode', subtitle: 'Reset fictitious data', icon: FlaskConical, render: () => <DemoSettings /> },
] as const

export function SettingsPage() {
  const isMobile = useIsMobile()
  const { section } = useParams()
  const { store } = useDataset()
  const sections = SECTIONS.filter((s) => s.id !== 'demo' || store.resetDemo)

  if (isMobile) {
    const current = sections.find((s) => s.id === section)
    if (current) {
      return (
        <>
          <PageHeader title={current.label} back={{ to: '/settings', label: 'Settings' }} />
          {current.render()}
        </>
      )
    }
    return (
      <>
        <PageHeader title="Settings" back={{ to: '/more', label: 'More' }} />
        <p className="mb-3 text-sm text-stone-500">
          {store.mode === 'demo' ? 'Demo mode: fictitious data stored only in this browser.' : 'Private account: data is stored in your Supabase project.'}
        </p>
        <ul className="flex flex-col gap-2">
          {sections.map(({ id, label, subtitle, icon: Icon }) => (
            <li key={id}>
              <ListRow to={`/settings/${id}`} icon={<Icon className="h-5 w-5" />} title={label} subtitle={subtitle} />
            </li>
          ))}
        </ul>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <PreferenceSettings />
          <StageSettings />
          <CategorySettings />
          <TagSettings />
        </div>
        <div className="flex flex-col gap-4">
          <SecuritySettings />
          <BackupSettings />
          <DashboardSettings />
          <DemoSettings />
        </div>
      </div>
    </>
  )
}
