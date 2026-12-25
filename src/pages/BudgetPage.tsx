import { Plus, Receipt, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CategoryBreakdownCard } from '../components/charts'
import { useQuickAdd } from '../components/QuickAdd'
import { RangePicker, useRangeFilter } from '../components/RangePicker'
import { Button, Card, CardTitle, EmptyState, ErrorMessage, PageHeader, ProgressBar, Select } from '../components/ui'
import { useDataset } from '../data/DataProvider'
import { budgetFor, expensesInRange } from '../lib/analytics'
import { errorMessage } from '../lib/format'
import { formatMoney, sumMinor, toMinor } from '../lib/money'
import { describeRange, formatDay, formatMonth, isMonthInside, monthKey } from '../lib/period'
import type { Budget } from '../lib/types'

export function BudgetPage() {
  const { data, lookups, mutate } = useDataset()
  const quickAdd = useQuickAdd()
  const filter = useRangeFilter('this-month')
  const [params, setParams] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const currency = data.profile.base_currency
  const money = (minor: number) => formatMoney(minor, currency)
  const scopeParam = params.get('scope')
  const scope = scopeParam && lookups.connectionById.has(scopeParam) ? scopeParam : null
  const categoryFilter = params.get('category') ?? ''

  function setParam(key: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  }

  const scopeOptions = useMemo(() => {
    const ids = new Set([...data.budgets.map((b) => b.connection_id), ...data.expenses.map((e) => e.connection_id)].filter((id): id is string => id !== null))
    return [...ids]
      .map((id) => lookups.connectionById.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .sort((a, b) => a.display_name.localeCompare(b.display_name))
  }, [data.budgets, data.expenses, lookups.connectionById])

  const expenses = useMemo(
    () =>
      expensesInRange(data, filter.range)
        .filter((e) => scope === null || e.connection_id === scope)
        .sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at)),
    [data, filter.range, scope],
  )
  const listed = categoryFilter ? expenses.filter((e) => lookups.categoryById.get(e.category_id)?.label === categoryFilter) : expenses
  const totalMinor = sumMinor(expenses, (e) => e.base_amount)
  const budget = budgetFor(data, filter.range, scope)
  const budgets = data.budgets
    .filter((b) => isMonthInside(b.month, filter.range) && (scope === null || b.connection_id === scope))
    .sort((a, b) => b.month.localeCompare(a.month) || (a.connection_id ?? '').localeCompare(b.connection_id ?? ''))
  const foreignCurrencies = [...new Set(expenses.filter((e) => e.currency !== currency).map((e) => e.currency))]
  const scopeName = scope ? (lookups.connectionById.get(scope)?.display_name ?? 'Connection') : 'Overall'
  const over = budget !== null && budget.remainingMinor < 0

  function spentFor(b: Budget): number {
    const month = monthKey(b.month)
    return sumMinor(
      data.expenses.filter((e) => monthKey(e.spent_on) === month && (b.connection_id === null || e.connection_id === b.connection_id)),
      (e) => e.base_amount,
    )
  }

  async function removeBudget(id: string) {
    if (!window.confirm('Delete this budget? This cannot be undone.')) return
    setError(null)
    try {
      await mutate((store) => store.remove('budgets', id))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader
        title="My budget"
        actions={
          <Select aria-label="Budget scope" value={scope ?? ''} onChange={(e) => setParam('scope', e.target.value)} className="w-auto">
            <option value="">Overall</option>
            {scopeOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
          </Select>
        }
      />
      <div className="mb-3">
        <RangePicker filter={filter} />
      </div>
      <ErrorMessage message={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 lg:col-span-2">
          <section aria-label={`${scopeName} budget`} className="rounded-2xl bg-brand-800 p-5 text-white shadow-sm">
            {budget ? (
              <>
                <p className="text-sm text-brand-100">
                  {over ? 'Over budget' : budget.months === 1 ? 'Available this month' : `Available · ${budget.months} months`}
                  {scope && ` · ${scopeName}`}
                </p>
                <p className="mt-1 break-words text-4xl font-semibold tabular-nums tracking-tight">
                  {over ? `−${money(-budget.remainingMinor)}` : money(budget.remainingMinor)}
                </p>
                <div className="mt-4">
                  <ProgressBar value={budget.spentMinor} max={budget.limitMinor} tone="light" label={`${scopeName} budget used`} />
                </div>
                <div className="mt-2 flex justify-between text-xs text-brand-100">
                  <span>Spent: {money(budget.spentMinor)}</span>
                  <span>Budget: {money(budget.limitMinor)}</span>
                </div>
                {over && <p className="mt-2 text-sm font-medium text-amber-200">Spending is {money(-budget.remainingMinor)} above the budget for this period.</p>}
              </>
            ) : (
              <>
                <p className="text-sm text-brand-100">{scopeName} budget</p>
                <p className="mt-1 text-xl font-semibold">No budget covers a whole month in this period</p>
                <p className="mt-1 text-sm text-brand-100">Spent so far: {money(totalMinor)}</p>
              </>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => quickAdd({ kind: 'expense', connectionId: scope ?? undefined })}>
              <Receipt className="h-4 w-4" /> Log expense
            </Button>
            <Button variant="secondary" onClick={() => quickAdd({ kind: 'budget' })}>
              <Plus className="h-4 w-4" /> Set budget
            </Button>
          </div>

          <p className="text-xs text-stone-500">
            {money(totalMinor)} spent in {describeRange(filter.range)} across {expenses.length} expense{expenses.length === 1 ? '' : 's'}. Actual spending only;
            planned date costs are never counted.
            {foreignCurrencies.length > 0 && ` Includes ${foreignCurrencies.join(', ')} converted at each expense's recorded rate.`}
          </p>

          <div className="lg:hidden">
            <CategoryBreakdownCard filter={filter} connectionId={scope} />
          </div>

          <Card>
            <CardTitle
              aside={
                categoryFilter && (
                  <button onClick={() => setParam('category', '')} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-brand-50 px-3 text-xs font-medium text-brand-800">
                    {categoryFilter} · {money(sumMinor(listed, (e) => e.base_amount))} <X className="h-3.5 w-3.5" aria-label="Clear category filter" />
                  </button>
                )
              }
            >
              Recent expenses
            </CardTitle>
            {listed.length === 0 ? (
              <EmptyState title={categoryFilter ? `No ${categoryFilter} expenses in this period` : 'No expenses in this period'} />
            ) : (
              <ul className="divide-y divide-stone-100">
                {listed.map((e) => {
                  const connection = e.connection_id ? lookups.connectionById.get(e.connection_id) : undefined
                  const category = lookups.categoryById.get(e.category_id)?.label
                  return (
                    <li key={e.id}>
                      <button className="flex min-h-14 w-full items-center gap-3 py-2 text-left text-sm" onClick={() => quickAdd({ kind: 'expense', expense: e })}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{e.description || category}</span>
                          <span className="block truncate text-xs text-stone-500">
                            {[formatDay(e.spent_on), category, connection?.display_name ?? 'General', e.date_id ? 'Date-linked' : null].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          <span className="block font-semibold">{money(toMinor(e.base_amount))}</span>
                          {e.currency !== currency && (
                            <span className="block text-xs text-stone-500">
                              {formatMoney(toMinor(e.amount), e.currency)} @ {e.exchange_rate}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="max-lg:hidden">
            <CategoryBreakdownCard filter={filter} connectionId={scope} />
          </div>
          <Card>
            <CardTitle>Budgets in this period</CardTitle>
            {budgets.length === 0 ? (
              <p className="text-sm text-stone-500">No budgets for whole months in this period.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {budgets.map((b) => {
                  const spent = spentFor(b)
                  const limit = toMinor(b.limit_amount)
                  const label = b.connection_id ? (lookups.connectionById.get(b.connection_id)?.display_name ?? 'Connection') : 'Overall'
                  return (
                    <li key={b.id} className="text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium">
                          {formatMonth(b.month)} · {label}
                        </span>
                        <span className="flex shrink-0">
                          <Button variant="ghost" size="sm" onClick={() => quickAdd({ kind: 'budget', budget: b })}>
                            Edit
                          </Button>
                          <Button variant="ghost" size="sm" className="text-danger" onClick={() => void removeBudget(b.id)}>
                            Delete
                          </Button>
                        </span>
                      </div>
                      <ProgressBar value={spent} max={limit} tone={spent > limit ? 'danger' : 'brand'} label={`${label} ${formatMonth(b.month)} budget used`} />
                      <p className="mt-1 text-xs text-stone-500">
                        {money(spent)} of {money(limit)} · {spent > limit ? <strong className="text-danger">{money(spent - limit)} over</strong> : `${money(limit - spent)} left`}
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
            {scope === null && budgets.some((b) => b.connection_id !== null) && (
              <p className="mt-3 text-xs text-stone-500">Connection budgets track that person's spending only and are not added to the overall budget.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
