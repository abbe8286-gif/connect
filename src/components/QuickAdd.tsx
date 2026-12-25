import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import type { Activity, Budget, Connection, DateRecord, Expense, Task } from '../lib/types'
import { ActivityForm, BudgetForm, ConnectionForm, DateForm, ExpenseForm, StageChangeForm, TaskForm } from './forms'
import { Modal } from './ui'

export type QuickAddRequest =
  | { kind: 'connection'; connection?: Connection }
  | { kind: 'stage'; connection: Connection; stageId?: string }
  | { kind: 'date'; date?: DateRecord; connectionId?: string }
  | { kind: 'expense'; expense?: Expense; connectionId?: string; dateId?: string }
  | { kind: 'budget'; budget?: Budget }
  | { kind: 'activity'; activity?: Activity; connectionId?: string }
  | { kind: 'task'; task?: Task; connectionId?: string }

const QuickAddContext = createContext<((request: QuickAddRequest) => void) | null>(null)
const QuickAddOpenContext = createContext(false)

function titleFor(request: QuickAddRequest): string {
  switch (request.kind) {
    case 'connection':
      return request.connection ? 'Edit connection' : 'New connection'
    case 'stage':
      return `Change stage · ${request.connection.display_name}`
    case 'date':
      return request.date ? 'Edit date' : 'Plan a date'
    case 'expense':
      return request.expense ? 'Edit expense' : 'Log an expense'
    case 'budget':
      return request.budget ? 'Edit budget' : 'Set a budget'
    case 'activity':
      return request.activity ? 'Edit activity' : 'Log an activity'
    case 'task':
      return request.task ? 'Edit task' : 'New task'
    default: {
      const unhandled: never = request
      throw new Error(`Unknown quick add: ${JSON.stringify(unhandled)}`)
    }
  }
}

function FormFor({ request, onDone, open }: { request: QuickAddRequest; onDone: () => void; open: (next: QuickAddRequest) => void }) {
  switch (request.kind) {
    case 'connection':
      return <ConnectionForm connection={request.connection} onDone={onDone} />
    case 'stage':
      return <StageChangeForm connection={request.connection} stageId={request.stageId} onDone={onDone} />
    case 'date':
      return (
        <DateForm
          date={request.date}
          connectionId={request.connectionId}
          onDone={onDone}
          onAddExpense={(dateId) => open({ kind: 'expense', dateId })}
        />
      )
    case 'expense':
      return <ExpenseForm expense={request.expense} connectionId={request.connectionId} dateId={request.dateId} onDone={onDone} />
    case 'budget':
      return <BudgetForm budget={request.budget} onDone={onDone} />
    case 'activity':
      return <ActivityForm activity={request.activity} connectionId={request.connectionId} onDone={onDone} />
    case 'task':
      return <TaskForm task={request.task} connectionId={request.connectionId} onDone={onDone} />
    default: {
      const unhandled: never = request
      throw new Error(`Unknown quick add: ${JSON.stringify(unhandled)}`)
    }
  }
}

export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<QuickAddRequest | null>(null)
  // Remount the form for every request so it starts from fresh state.
  const [version, setVersion] = useState(0)
  const open = useCallback((next: QuickAddRequest) => {
    setVersion((v) => v + 1)
    setRequest(next)
  }, [])
  const close = useCallback(() => setRequest(null), [])

  return (
    <QuickAddContext.Provider value={open}>
      <QuickAddOpenContext.Provider value={request !== null}>
        {children}
        <Modal title={request ? titleFor(request) : ''} open={request !== null} onClose={close}>
          {request && <FormFor key={version} request={request} onDone={close} open={open} />}
        </Modal>
      </QuickAddOpenContext.Provider>
    </QuickAddContext.Provider>
  )
}

/** True while a create/edit sheet is showing. */
export function useQuickAddIsOpen(): boolean {
  return useContext(QuickAddOpenContext)
}

export function useQuickAdd(): (request: QuickAddRequest) => void {
  const open = useContext(QuickAddContext)
  if (!open) throw new Error('useQuickAdd must be used inside QuickAddProvider')
  return open
}
