import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, CardTitle, ErrorMessage, Input } from '../../components/ui'
import { useDataset } from '../../data/DataProvider'
import { errorMessage } from '../../lib/format'
import type { ExpenseCategory } from '../../lib/types'

export function CategorySettings() {
  const { data, mutate } = useDataset()
  const [error, setError] = useState<string | null>(null)
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [newLabel, setNewLabel] = useState('')
  const categories = [...data.categories].sort((a, b) => a.position - b.position)
  const usage = (id: string) => data.expenses.filter((e) => e.category_id === id).length

  async function run(write: Parameters<typeof mutate>[0]) {
    setError(null)
    try {
      await mutate(write)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  function saveLabel(category: ExpenseCategory) {
    const label = labels[category.id]?.trim()
    if (!label || label === category.label) return
    void run((store) => store.update('expense_categories', category.id, { label }))
  }

  function move(index: number, direction: -1 | 1) {
    const a = categories[index]
    const b = categories[index + direction]
    if (!a || !b) return
    void run(async (store) => {
      await store.update('expense_categories', a.id, { position: b.position })
      await store.update('expense_categories', b.id, { position: a.position })
    })
  }

  return (
    <Card>
      <CardTitle>Expense categories</CardTitle>
      <p className="mb-3 text-xs text-stone-500">Inactive categories stay on existing expenses but are not offered for new ones.</p>
      <ul className="flex flex-col gap-2">
        {categories.map((category, index) => {
          const used = usage(category.id)
          return (
            <li key={category.id} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Category name"
                value={labels[category.id] ?? category.label}
                onChange={(e) => setLabels((l) => ({ ...l, [category.id]: e.target.value }))}
                onBlur={() => saveLabel(category)}
                onKeyDown={(e) => e.key === 'Enter' && saveLabel(category)}
                maxLength={40}
                className="h-8 min-w-36 flex-1"
              />
              <label className="flex items-center gap-1.5 text-xs text-stone-600">
                <input
                  type="checkbox"
                  checked={category.active}
                  onChange={(e) => void run((store) => store.update('expense_categories', category.id, { active: e.target.checked }))}
                />
                Active
              </label>
              <span className="text-xs tabular-nums text-stone-400">{used} used</span>
              <span className="flex">
                <Button variant="ghost" size="sm" aria-label={`Move ${category.label} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Move ${category.label} down`} disabled={index === categories.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-700"
                  aria-label={`Delete ${category.label}`}
                  disabled={used > 0}
                  title={used > 0 ? 'In use; deactivate it instead' : 'Delete'}
                  onClick={() => window.confirm(`Delete category "${category.label}"?`) && void run((store) => store.remove('expense_categories', category.id))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!newLabel.trim()) return
          const position = Math.max(0, ...categories.map((c) => c.position)) + 1
          void run(async (store) => {
            await store.insert('expense_categories', { label: newLabel.trim(), position, active: true })
          }).then(() => setNewLabel(''))
        }}
      >
        <Input aria-label="New category" placeholder="New category" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={40} className="h-9" />
        <Button type="submit" variant="secondary" size="sm" className="h-9">
          Add category
        </Button>
      </form>
      <ErrorMessage message={error} />
    </Card>
  )
}
