import { Camera, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useDataset } from '../data/DataProvider'
import { emptyToNull, errorMessage } from '../lib/format'
import { preparePhoto } from '../lib/image'
import { baseAmount, CURRENCIES, formatMoney, parseAmount, parseRate, sumMinor, toMinor } from '../lib/money'
import { firstOfMonth, formatDateTime, fromLocalInputValue, todayIn, toLocalInputValue } from '../lib/period'
import {
  ACTIVITY_TYPES,
  DATE_STATUSES,
  TASK_PRIORITIES,
  type Activity,
  type ActivityType,
  type Budget,
  type Connection,
  type DateRecord,
  type DateStatus,
  type Expense,
  type Task,
  type TaskPriority,
} from '../lib/types'
import { Avatar, Button, ErrorMessage, Field, FormActions, Input, Select, Textarea } from './ui'

function useSubmit(onDone: () => void) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function run(action: () => Promise<void>, done = onDone) {
    setSaving(true)
    setError(null)
    try {
      await action()
      done()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return { error, setError, saving, run }
}

/** Stages offered for new moves: visible ones, plus the current stage even if hidden. */
function DeleteButton({ label, confirm, disabled, onConfirm }: { label: string; confirm: string; disabled: boolean; onConfirm: () => void }) {
  return (
    <Button
      variant="ghost"
      className="text-danger max-md:basis-full md:mr-auto"
      disabled={disabled}
      onClick={() => {
        if (window.confirm(confirm)) onConfirm()
      }}
    >
      <Trash2 className="h-4 w-4" /> {label}
    </Button>
  )
}

function useSortedStages(includeId?: string) {
  const { data } = useDataset()
  return useMemo(
    () => [...data.stages].filter((s) => !s.hidden || s.id === includeId).sort((a, b) => a.position - b.position),
    [data.stages, includeId],
  )
}

function useSelectableConnections(includeId?: string | null) {
  const { data } = useDataset()
  return useMemo(
    () =>
      data.connections
        .filter((c) => c.archived_at === null || c.id === includeId)
        .sort((a, b) => a.display_name.localeCompare(b.display_name)),
    [data.connections, includeId],
  )
}

type PhotoChange = { kind: 'keep' } | { kind: 'set'; blob: Blob; preview: string } | { kind: 'clear' }

function PhotoPicker({
  name,
  currentUrl,
  change,
  onChange,
  onError,
}: {
  name: string
  currentUrl: string | null
  change: PhotoChange
  onChange: (change: PhotoChange) => void
  onError: (message: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preparing, setPreparing] = useState(false)
  const shown = change.kind === 'set' ? change.preview : change.kind === 'clear' ? null : currentUrl

  useEffect(() => {
    if (change.kind !== 'set') return
    return () => URL.revokeObjectURL(change.preview)
  }, [change])

  async function pick(file: File) {
    setPreparing(true)
    try {
      const blob = await preparePhoto(file)
      onChange({ kind: 'set', blob, preview: URL.createObjectURL(blob) })
    } catch (e) {
      onError(errorMessage(e))
    } finally {
      setPreparing(false)
    }
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar name={name || '?'} src={shown} size="lg" />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={preparing} onClick={() => inputRef.current?.click()}>
          <Camera className="h-4 w-4" /> {preparing ? 'Preparing…' : shown ? 'Change photo' : 'Add photo'}
        </Button>
        {shown && (
          <Button variant="ghost" className="text-danger" onClick={() => onChange({ kind: 'clear' })}>
            Remove
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a photo"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void pick(file)
        }}
      />
    </div>
  )
}

export function ConnectionForm({ connection, onDone }: { connection?: Connection; onDone: () => void }) {
  const { data, mutate, reload, photoUrls } = useDataset()
  const stages = useSortedStages(connection?.stage_id)
  const today = todayIn(data.profile.timezone)
  const [name, setName] = useState(connection?.display_name ?? '')
  const [source, setSource] = useState(connection?.source ?? '')
  const [city, setCity] = useState(connection?.city ?? '')
  const [firstContact, setFirstContact] = useState(connection?.first_contact_on ?? today)
  const [stageId, setStageId] = useState(connection?.stage_id ?? stages[0]?.id ?? '')
  const [goals, setGoals] = useState(connection?.goals ?? '')
  const [notes, setNotes] = useState(connection?.notes ?? '')
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' })
  // Set once a new connection is saved, so a retry after a failed photo upload updates it instead of adding a duplicate.
  const created = useRef<{ id: string; stageId: string } | null>(null)
  const { error, setError, saving, run } = useSubmit(onDone)
  const currentPhotoUrl = connection?.photo_path ? (photoUrls[connection.photo_path] ?? null) : null

  const sources = connection?.source && !data.profile.sources.includes(connection.source)
    ? [...data.profile.sources, connection.source]
    : data.profile.sources

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Add a name or nickname')
    if (firstContact > today) return setError('First contact cannot be in the future')
    const fields = {
      display_name: name.trim(),
      source: emptyToNull(source),
      city: emptyToNull(city),
      first_contact_on: firstContact,
      goals: emptyToNull(goals),
      notes: emptyToNull(notes),
    }
    void run(async () => {
      try {
        await mutate(async (store) => {
          const saved = connection ? { id: connection.id, stageId: connection.stage_id } : created.current
          let id: string
          if (saved) {
            id = saved.id
            await store.update('connections', id, fields)
            if (stageId !== saved.stageId) await store.changeStage(id, stageId, null)
            if (created.current) created.current.stageId = stageId
          } else {
            id = await store.insert('connections', { ...fields, stage_id: stageId, archived_at: null })
            created.current = { id, stageId }
          }
          if (photo.kind === 'set') await store.photos.set(id, photo.blob)
          else if (photo.kind === 'clear') await store.photos.clear(id)
        })
      } catch (e) {
        // The connection itself may already be saved; show it even though the form stays open.
        if (created.current) void reload()
        throw e
      }
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <PhotoPicker name={name} currentUrl={currentPhotoUrl} change={photo} onChange={setPhoto} onError={setError} />
      <Field label="Name or nickname" hint="A nickname is enough. Avoid surnames and exact addresses.">
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus required />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Source">
          {(id) => (
            <Select id={id} value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">Not set</option>
              {sources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="City (optional)">{(id) => <Input id={id} value={city} onChange={(e) => setCity(e.target.value)} />}</Field>
        <Field label="First contact">
          {(id) => <Input id={id} type="date" value={firstContact} max={today} onChange={(e) => setFirstContact(e.target.value)} required />}
        </Field>
        <Field label="Stage">
          {(id) => (
            <Select id={id} value={stageId} onChange={(e) => setStageId(e.target.value)}>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Goals (optional)">{(id) => <Input id={id} value={goals} onChange={(e) => setGoals(e.target.value)} />}</Field>
      <Field label="Notes (optional)">{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {connection ? 'Save changes' : 'Add connection'}
        </Button>
      </FormActions>
    </form>
  )
}

export function StageChangeForm({ connection, stageId, onDone }: { connection: Connection; stageId?: string; onDone: () => void }) {
  const { mutate } = useDataset()
  const stages = useSortedStages(connection.stage_id)
  const [target, setTarget] = useState(stageId ?? connection.stage_id)
  const [reason, setReason] = useState('')
  const { error, saving, run } = useSubmit(onDone)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (target === connection.stage_id) return onDone()
    void run(() => mutate((store) => store.changeStage(connection.id, target, emptyToNull(reason))))
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="New stage">
        {(id) => (
          <Select id={id} value={target} onChange={(e) => setTarget(e.target.value)}>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.id === connection.stage_id ? ' (current)' : ''}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Reason (optional)" hint="Saved in the stage history.">
        {(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />}
      </Field>
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          Change stage
        </Button>
      </FormActions>
    </form>
  )
}

const SUGGESTED_STAGE: Partial<Record<DateStatus, string>> = {
  planned: 'Date scheduled',
  completed: 'First date completed',
}

export function DateForm({
  date,
  day,
  connectionId,
  onDone,
  onAddExpense,
}: {
  date?: DateRecord
  day?: string
  connectionId?: string
  onDone: () => void
  onAddExpense?: (dateId: string) => void
}) {
  const { data, lookups, mutate } = useDataset()
  const tz = data.profile.timezone
  const connections = useSelectableConnections(date?.connection_id ?? connectionId)
  // Opened globally there is no sensible default person, so the owner must choose explicitly.
  const [connection, setConnection] = useState(date?.connection_id ?? connectionId ?? '')
  const linkedExpenses = date ? data.expenses.filter((e) => e.date_id === date.id) : []
  const outcomeOptions = date?.outcome && !data.profile.date_outcomes.includes(date.outcome)
    ? [...data.profile.date_outcomes, date.outcome]
    : data.profile.date_outcomes
  const [startsAt, setStartsAt] = useState(
    date ? toLocalInputValue(date.starts_at, tz) : `${day ?? todayIn(tz)}T19:00`,
  )
  const [status, setStatus] = useState<DateStatus>(date?.status ?? 'planned')
  const [venue, setVenue] = useState(date?.venue ?? '')
  const [plannedCost, setPlannedCost] = useState(date?.planned_cost === null || date?.planned_cost === undefined ? '' : String(date.planned_cost))
  const [outcome, setOutcome] = useState(date?.outcome ?? '')
  const [notes, setNotes] = useState(date?.notes ?? '')
  const [suggestion, setSuggestion] = useState<{ connection: Connection; stageId: string; stageName: string } | null>(null)
  const { error, setError, saving, run } = useSubmit(onDone)

  function stageSuggestion(): typeof suggestion {
    const target = SUGGESTED_STAGE[status]
    const current = lookups.connectionById.get(connection)
    const stage = data.stages.find((s) => s.name === target)
    const currentStage = current && lookups.stageById.get(current.stage_id)
    if (!current || !stage || !currentStage) return null
    // Only suggest moving forward within active stages.
    if (currentStage.kind !== 'active' || currentStage.position >= stage.position) return null
    return { connection: current, stageId: stage.id, stageName: stage.name }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!connection) return setError('Choose a connection')
    const cost = plannedCost.trim() === '' ? null : parseAmount(plannedCost)
    if (plannedCost.trim() !== '' && cost === null) return setError('Planned cost must be a number with at most 2 decimals')
    const fields = {
      connection_id: connection,
      starts_at: fromLocalInputValue(startsAt, tz),
      ends_at: date?.ends_at ?? null,
      status,
      venue: emptyToNull(venue),
      planned_cost: cost,
      outcome: emptyToNull(outcome),
      notes: emptyToNull(notes),
    }
    const next = stageSuggestion()
    void run(
      () =>
        mutate(async (store) => {
          if (date) await store.update('dates', date.id, fields)
          else await store.insert('dates', fields)
        }),
      next ? () => setSuggestion(next) : onDone,
    )
  }

  if (suggestion) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-stone-700">
          Date saved. Move <strong>{suggestion.connection.display_name}</strong> to <strong>{suggestion.stageName}</strong>?
        </p>
        <ErrorMessage message={error} />
        <FormActions>
          <Button variant="secondary" onClick={onDone}>
            Not now
          </Button>
          <Button
            disabled={saving}
            onClick={() =>
              void run(() => mutate((store) => store.changeStage(suggestion.connection.id, suggestion.stageId, 'Suggested after logging a date')))
            }
          >
            Move stage
          </Button>
        </FormActions>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Connection">
        {(id) => (
          <Select id={id} value={connection} onChange={(e) => setConnection(e.target.value)} required>
            <option value="" disabled>
              {connections.length === 0 ? 'Add a connection first' : 'Choose a connection…'}
            </option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date and time" hint={`Time zone: ${tz}`} className="max-[479px]:col-span-2">
          {(id) => <Input id={id} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />}
        </Field>
        <Field label="Status">
          {(id) => (
            <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as DateStatus)}>
              {DATE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s[0]!.toUpperCase() + s.slice(1)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Venue or area (optional)" hint="General location is enough.">
          {(id) => <Input id={id} value={venue} onChange={(e) => setVenue(e.target.value)} />}
        </Field>
        <Field label={`Planned cost (${data.profile.base_currency})`} hint="Estimate only; never counted as spending.">
          {(id) => <Input id={id} inputMode="decimal" value={plannedCost} onChange={(e) => setPlannedCost(e.target.value)} />}
        </Field>
      </div>
      {status === 'completed' && (
        <Field label="Outcome (optional)" hint="Your own reflection; values are editable in Settings.">
          {(id) => (
            <Select id={id} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="">Not recorded</option>
              {outcomeOptions.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label="Notes / reflection (optional)">{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      {date && (
        <div className="rounded-lg border border-stone-200 p-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-medium">Actual spending</span>
            <span className="tabular-nums">
              {formatMoney(sumMinor(linkedExpenses, (e) => e.base_amount), data.profile.base_currency)}
              {date.planned_cost !== null && (
                <span className="ml-2 text-xs text-stone-500">planned ~{formatMoney(toMinor(date.planned_cost), data.profile.base_currency)}</span>
              )}
            </span>
          </div>
          {linkedExpenses.length > 0 && (
            <ul className="mt-1 text-xs text-stone-500">
              {linkedExpenses.map((e) => (
                <li key={e.id}>
                  {e.spent_on} · {lookups.categoryById.get(e.category_id)?.label} · {formatMoney(toMinor(e.base_amount), data.profile.base_currency)}
                </li>
              ))}
            </ul>
          )}
          {onAddExpense && (
            <Button variant="ghost" size="sm" className="mt-1 px-0" onClick={() => onAddExpense(date.id)}>
              + Add an expense for this date
            </Button>
          )}
        </div>
      )}
      <ErrorMessage message={error} />
      <FormActions>
        {date && (
          <DeleteButton
            label="Delete date"
            confirm={`Delete this date? Linked expenses stay on ${lookups.connectionById.get(date.connection_id)?.display_name ?? 'the connection'} without the date link.`}
            disabled={saving}
            onConfirm={() => void run(() => mutate((store) => store.remove('dates', date.id)))}
          />
        )}
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving || connections.length === 0}>
          {date ? 'Save date' : 'Add date'}
        </Button>
      </FormActions>
    </form>
  )
}

export function ExpenseForm({
  expense,
  connectionId,
  dateId,
  onDone,
}: {
  expense?: Expense
  connectionId?: string
  dateId?: string
  onDone: () => void
}) {
  const { data, mutate } = useDataset()
  const tz = data.profile.timezone
  const base = data.profile.base_currency
  const linkedDate = dateId ? data.dates.find((d) => d.id === dateId) : undefined
  const connections = useSelectableConnections(expense?.connection_id ?? linkedDate?.connection_id ?? connectionId)
  const categories = useMemo(
    () => data.categories.filter((c) => c.active || c.id === expense?.category_id).sort((a, b) => a.position - b.position),
    [data.categories, expense?.category_id],
  )
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '')
  const [currency, setCurrency] = useState(expense?.currency ?? base)
  const [rate, setRate] = useState(expense && expense.currency !== base ? String(expense.exchange_rate) : '')
  const [categoryId, setCategoryId] = useState(expense?.category_id ?? categories[0]?.id ?? '')
  const [spentOn, setSpentOn] = useState(expense?.spent_on ?? (linkedDate ? todayIn(tz, new Date(linkedDate.starts_at)) : todayIn(tz)))
  const [connection, setConnection] = useState(expense?.connection_id ?? linkedDate?.connection_id ?? connectionId ?? '')
  const [dateLink, setDateLink] = useState(expense?.date_id ?? dateId ?? '')
  const [description, setDescription] = useState(expense?.description ?? '')
  const { error, setError, saving, run } = useSubmit(onDone)

  const datesForConnection = useMemo(
    () => data.dates.filter((d) => d.connection_id === connection).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    [data.dates, connection],
  )
  const currencies = CURRENCIES.includes(base) ? CURRENCIES : [base, ...CURRENCIES]
  const parsedAmount = parseAmount(amount)
  const parsedRate = currency === base ? 1 : parseRate(rate)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (parsedAmount === null || parsedAmount <= 0) return setError('Enter an amount greater than 0, with at most 2 decimals')
    if (parsedRate === null) return setError(`Enter the exchange rate: 1 ${currency} = ? ${base}`)
    if (!categoryId) return setError('Choose a category')
    const fields = {
      amount: parsedAmount,
      currency,
      exchange_rate: parsedRate,
      category_id: categoryId,
      spent_on: spentOn,
      connection_id: connection || null,
      date_id: connection && dateLink ? dateLink : null,
      description: emptyToNull(description),
    }
    void run(() =>
      mutate(async (store) => {
        if (expense) await store.update('expenses', expense.id, fields)
        else await store.insert('expenses', fields)
      }),
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount you paid">
          {(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />}
        </Field>
        <Field label="Currency">
          {(id) => (
            <Select id={id} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        {currency !== base && (
          <Field
            label={`Rate: 1 ${currency} = ? ${base}`}
            className="col-span-2"
            hint={
              parsedAmount !== null && parsedRate !== null
                ? `Recorded as ${formatMoney(toMinor(baseAmount(parsedAmount, parsedRate)), base)}`
                : 'The rate you actually paid; saved with the expense.'
            }
          >
            {(id) => <Input id={id} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} required />}
          </Field>
        )}
        <Field label="Category">
          {(id) => (
            <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Date">{(id) => <Input id={id} type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} required />}</Field>
        <Field label="Connection (optional)">
          {(id) => (
            <Select
              id={id}
              value={connection}
              onChange={(e) => {
                setConnection(e.target.value)
                setDateLink('')
              }}
            >
              <option value="">General expense</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Linked date (optional)">
          {(id) => (
            <Select id={id} value={dateLink} onChange={(e) => setDateLink(e.target.value)} disabled={!connection}>
              <option value="">None</option>
              {datesForConnection.map((d) => (
                <option key={d.id} value={d.id}>
                  {formatDateTime(d.starts_at, tz)} · {d.status}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Description (optional)">{(id) => <Input id={id} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
      <ErrorMessage message={error} />
      <FormActions>
        {expense && (
          <DeleteButton
            label="Delete expense"
            confirm="Delete this expense? Budget totals will change."
            disabled={saving}
            onConfirm={() => void run(() => mutate((store) => store.remove('expenses', expense.id)))}
          />
        )}
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {expense ? 'Save expense' : 'Add expense'}
        </Button>
      </FormActions>
    </form>
  )
}

export function BudgetForm({ budget, onDone }: { budget?: Budget; onDone: () => void }) {
  const { data, mutate } = useDataset()
  const connections = useSelectableConnections(budget?.connection_id)
  const [month, setMonth] = useState((budget?.month ?? firstOfMonth(todayIn(data.profile.timezone))).slice(0, 7))
  const [limit, setLimit] = useState(budget ? String(budget.limit_amount) : '')
  const [scope, setScope] = useState(budget?.connection_id ?? '')
  const { error, setError, saving, run } = useSubmit(onDone)

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseAmount(limit)
    if (parsed === null) return setError('Enter a budget amount with at most 2 decimals')
    if (!/^\d{4}-\d{2}$/.test(month)) return setError('Choose a month')
    const fields = { month: `${month}-01`, limit_amount: parsed, currency: data.profile.base_currency, connection_id: scope || null }
    void run(() =>
      mutate(async (store) => {
        if (budget) await store.update('budgets', budget.id, fields)
        else await store.insert('budgets', fields)
      }),
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Month">{(id) => <Input id={id} type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />}</Field>
        <Field label={`Limit (${data.profile.base_currency})`}>
          {(id) => <Input id={id} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} required />}
        </Field>
      </div>
      <Field label="Scope" hint="Overall budgets cover all spending in the month.">
        {(id) => (
          <Select id={id} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">Overall</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                Only {c.display_name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {budget ? 'Save budget' : 'Add budget'}
        </Button>
      </FormActions>
    </form>
  )
}

export function ActivityForm({ activity, connectionId, onDone }: { activity?: Activity; connectionId?: string; onDone: () => void }) {
  const { data, mutate } = useDataset()
  const tz = data.profile.timezone
  const connections = useSelectableConnections(activity?.connection_id ?? connectionId)
  const [connection, setConnection] = useState(activity?.connection_id ?? connectionId ?? '')
  const [type, setType] = useState<ActivityType>(activity?.type ?? 'message')
  const [occurredAt, setOccurredAt] = useState(toLocalInputValue(activity?.occurred_at ?? new Date().toISOString(), tz))
  const [dateLink, setDateLink] = useState(activity?.date_id ?? '')
  const [notes, setNotes] = useState(activity?.notes ?? '')
  const { error, setError, saving, run } = useSubmit(onDone)
  const datesForConnection = useMemo(
    () => data.dates.filter((d) => d.connection_id === connection).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    [data.dates, connection],
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!connection) return setError('Choose a connection')
    const when = fromLocalInputValue(occurredAt, tz)
    if (when > new Date(Date.now() + 60_000).toISOString()) return setError('Activities record what already happened; use a task for future plans')
    const fields = { connection_id: connection, type, occurred_at: when, date_id: dateLink || null, notes: emptyToNull(notes) }
    void run(() =>
      mutate(async (store) => {
        if (activity) await store.update('activities', activity.id, fields)
        else await store.insert('activities', fields)
      }),
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Connection">
        {(id) => (
          <Select
            id={id}
            value={connection}
            onChange={(e) => {
              setConnection(e.target.value)
              setDateLink('')
            }}
            required
          >
            <option value="" disabled>
              Choose a connection…
            </option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          {(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value as ActivityType)}>
              {ACTIVITY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="When" className="max-[479px]:col-span-2">
          {(id) => <Input id={id} type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} required />}
        </Field>
      </div>
      <Field label="Related date (optional)">
        {(id) => (
          <Select id={id} value={dateLink} onChange={(e) => setDateLink(e.target.value)} disabled={!connection}>
            <option value="">None</option>
            {datesForConnection.map((d) => (
              <option key={d.id} value={d.id}>
                {formatDateTime(d.starts_at, tz)} · {d.status}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Short note (optional)" hint="Keep it brief. Do not paste private conversations.">
        {(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />}
      </Field>
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {activity ? 'Save activity' : 'Log activity'}
        </Button>
      </FormActions>
    </form>
  )
}

export function TaskForm({ task, connectionId, onDone }: { task?: Task; connectionId?: string; onDone: () => void }) {
  const { data, mutate } = useDataset()
  const tz = data.profile.timezone
  const connections = useSelectableConnections(task?.connection_id ?? connectionId)
  const [title, setTitle] = useState(task?.title ?? '')
  const [connection, setConnection] = useState(task?.connection_id ?? connectionId ?? '')
  const [dateLink, setDateLink] = useState(task?.date_id ?? '')
  const [due, setDue] = useState(task?.due_at ? toLocalInputValue(task.due_at, tz) : '')
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'normal')
  const [notes, setNotes] = useState(task?.notes ?? '')
  const { error, setError, saving, run } = useSubmit(onDone)
  const datesForConnection = useMemo(
    () => data.dates.filter((d) => d.connection_id === connection).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    [data.dates, connection],
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return setError('Add a short title')
    const fields = {
      title: title.trim(),
      connection_id: connection || null,
      date_id: connection && dateLink ? dateLink : null,
      due_at: due ? fromLocalInputValue(due, tz) : null,
      priority,
      notes: emptyToNull(notes),
      completed_at: task?.completed_at ?? null,
    }
    void run(() =>
      mutate(async (store) => {
        if (task) await store.update('tasks', task.id, fields)
        else await store.insert('tasks', fields)
      }),
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Task">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus required />}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Due (optional)" hint={`Time zone: ${tz}`} className="max-[479px]:col-span-2">
          {(id) => <Input id={id} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}
        </Field>
        <Field label="Priority">
          {(id) => (
            <Select id={id} value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p[0]!.toUpperCase() + p.slice(1)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Connection (optional)">
          {(id) => (
            <Select
              id={id}
              value={connection}
              onChange={(e) => {
                setConnection(e.target.value)
                setDateLink('')
              }}
            >
              <option value="">None</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Related date (optional)">
          {(id) => (
            <Select id={id} value={dateLink} onChange={(e) => setDateLink(e.target.value)} disabled={!connection}>
              <option value="">None</option>
              {datesForConnection.map((d) => (
                <option key={d.id} value={d.id}>
                  {formatDateTime(d.starts_at, tz)} · {d.status}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Notes (optional)">{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />}</Field>
      <ErrorMessage message={error} />
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {task ? 'Save task' : 'Add task'}
        </Button>
      </FormActions>
    </form>
  )
}
