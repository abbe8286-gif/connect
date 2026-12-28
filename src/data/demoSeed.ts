import { baseAmount } from '../lib/money'
import { addMonths, firstOfMonth, fromLocalInputValue, todayIn } from '../lib/period'
import type {
  Activity,
  ActivityType,
  Budget,
  Connection,
  Dataset,
  DateRecord,
  DateStatus,
  Expense,
  ExpenseCategory,
  Stage,
  StageEvent,
  Task,
  TaskPriority,
} from '../lib/types'

export const DEMO_OWNER_ID = '00000000-0000-4000-8000-000000000001'
export const DEFAULT_DATE_OUTCOMES = ['Mutual interest', 'Unsure', 'Not continuing', 'No outcome recorded'] as const
const TIME_ZONE = 'Europe/Stockholm'

const STAGES: [string, Stage['kind'], string][] = [
  ['New connection', 'active', '#64748b'],
  ['Initial contact', 'active', '#0ea5e9'],
  ['Getting to know', 'active', '#6366f1'],
  ['Date scheduled', 'active', '#a855f7'],
  ['First date completed', 'active', '#ec4899'],
  ['Regular dating', 'active', '#f97316'],
  ['Mutually agreed relationship', 'active', '#16a34a'],
  ['On hold', 'closed', '#a3a3a3'],
  ['No longer in contact', 'closed', '#737373'],
  ['Not compatible', 'closed', '#525252'],
]

const CATEGORIES = ['Food & drinks', 'Activities', 'Transport', 'Gifts', 'Subscriptions', 'Personal care', 'Other']

interface PersonSeed {
  name: string
  source: string
  city: string | null
  daysAgo: number
  stage: number
  archived?: boolean
  /** [days from today, status, venue, cost, category index] */
  dates: [number, DateStatus, string, number, number][]
}

const PEOPLE: PersonSeed[] = [
  { name: 'Robin', source: 'Hinge', city: 'Stockholm', daysAgo: 110, stage: 5, dates: [[-95, 'completed', 'Café in Södermalm', 180, 0], [-70, 'completed', 'Museum visit', 320, 1], [-40, 'completed', 'Dinner', 760, 0], [-12, 'completed', 'Concert', 900, 1], [5, 'planned', 'Picnic', 250, 0]] },
  { name: 'Sam', source: 'Bumble', city: 'Stockholm', daysAgo: 80, stage: 4, dates: [[-60, 'completed', 'Wine bar', 410, 0], [-30, 'cancelled', 'Bowling', 0, 1]] },
  { name: 'Alex', source: 'Friends', city: 'Uppsala', daysAgo: 64, stage: 8, dates: [[-50, 'completed', 'Lunch', 290, 0]] },
  { name: 'Kim', source: 'Tinder', city: null, daysAgo: 45, stage: 3, dates: [[2, 'planned', 'Coffee', 120, 0]] },
  { name: 'Charlie', source: 'Event', city: 'Stockholm', daysAgo: 38, stage: 2, dates: [] },
  { name: 'Jamie', source: 'Hinge', city: 'Stockholm', daysAgo: 25, stage: 4, dates: [[-8, 'completed', 'Climbing gym', 380, 1], [9, 'planned', 'Dinner', 600, 0]] },
  { name: 'Noa', source: 'Bumble', city: null, daysAgo: 14, stage: 1, dates: [] },
  { name: 'Eli', source: 'Tinder', city: 'Göteborg', daysAgo: 130, stage: 9, archived: true, dates: [[-120, 'completed', 'Drinks', 340, 0]] },
  { name: 'Mika', source: 'Hinge', city: 'Stockholm', daysAgo: 6, stage: 0, dates: [] },
  { name: 'Sasha', source: 'Friends', city: 'Stockholm', daysAgo: 52, stage: 7, dates: [[-35, 'postponed', 'Theatre', 0, 1]] },
]

function dayOffset(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function createDemoDataset(now: Date = new Date()): Dataset {
  const today = todayIn(TIME_ZONE, now)
  let counter = 0
  const id = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`
  const ts = (day: string) => fromLocalInputValue(`${day}T12:00`, TIME_ZONE)
  const base = { owner_id: DEMO_OWNER_ID }

  const stages: Stage[] = STAGES.map(([name, kind, color], index) => ({
    ...base, id: id(), name, kind, color, position: index + 1, hidden: false, created_at: ts(today), updated_at: ts(today),
  }))
  const categories: ExpenseCategory[] = CATEGORIES.map((label, index) => ({
    ...base, id: id(), label, position: index + 1, active: true, created_at: ts(today), updated_at: ts(today),
  }))
  const stageAt = (index: number) => stages[index]!.id
  const categoryAt = (index: number) => categories[index]!.id

  const connections: Connection[] = []
  const stageEvents: StageEvent[] = []
  const dates: DateRecord[] = []
  const expenses: Expense[] = []

  for (const person of PEOPLE) {
    const firstContact = dayOffset(today, -person.daysAgo)
    const connection: Connection = {
      ...base,
      id: id(),
      display_name: person.name,
      city: person.city,
      source: person.source,
      first_contact_on: firstContact,
      stage_id: stageAt(person.stage),
      goals: null,
      notes: null,
      archived_at: person.archived ? ts(dayOffset(today, -20)) : null,
      photo_path: null,
      created_at: ts(firstContact),
      updated_at: ts(firstContact),
    }
    connections.push(connection)

    // A plausible stage path: walk up to the current stage over the first contact window.
    const path = person.stage >= 7 ? [0, 1, 2, person.stage] : Array.from({ length: person.stage + 1 }, (_, i) => i)
    path.forEach((stageIndex, step) => {
      const day = dayOffset(firstContact, Math.floor((person.daysAgo * step) / Math.max(path.length, 1)))
      stageEvents.push({
        ...base,
        id: id(),
        connection_id: connection.id,
        from_stage_id: step === 0 ? null : stageAt(path[step - 1]!),
        to_stage_id: stageAt(stageIndex),
        reason: null,
        changed_at: ts(day),
      })
    })

    for (const [offset, status, venue, cost, categoryIndex] of person.dates) {
      const day = dayOffset(today, offset)
      const date: DateRecord = {
        ...base,
        id: id(),
        connection_id: connection.id,
        starts_at: fromLocalInputValue(`${day}T19:00`, TIME_ZONE),
        ends_at: null,
        status,
        venue,
        planned_cost: cost > 0 ? cost : null,
        outcome: status === 'completed' ? 'Went well' : null,
        notes: null,
        created_at: ts(dayOffset(day, -3)),
        updated_at: ts(day),
      }
      dates.push(date)
      if (status === 'completed' && cost > 0) {
        expenses.push({
          ...base,
          id: id(),
          connection_id: connection.id,
          date_id: date.id,
          category_id: categoryAt(categoryIndex),
          spent_on: day,
          amount: cost,
          currency: 'SEK',
          exchange_rate: 1,
          base_amount: cost,
          description: venue,
          created_at: ts(day),
          updated_at: ts(day),
        })
      }
    }
  }

  const general: [number, number, number, string][] = [
    [-100, 129, 4, 'App subscription'],
    [-70, 129, 4, 'App subscription'],
    [-40, 129, 4, 'App subscription'],
    [-10, 129, 4, 'App subscription'],
    [-55, 450, 5, 'Haircut'],
    [-18, 95, 2, 'Taxi home'],
  ]
  for (const [offset, amount, categoryIndex, description] of general) {
    const day = dayOffset(today, offset)
    expenses.push({
      ...base, id: id(), connection_id: null, date_id: null, category_id: categoryAt(categoryIndex), spent_on: day,
      amount, currency: 'SEK', exchange_rate: 1, base_amount: amount, description, created_at: ts(day), updated_at: ts(day),
    })
  }
  // One foreign-currency expense to exercise conversion.
  const tripDay = dayOffset(today, -45)
  expenses.push({
    ...base, id: id(), connection_id: connections[2]!.id, date_id: null, category_id: categoryAt(3), spent_on: tripDay,
    amount: 25, currency: 'EUR', exchange_rate: 11.5, base_amount: baseAmount(25, 11.5), description: 'Gift',
    created_at: ts(tripDay), updated_at: ts(tripDay),
  })

  const budgets: Budget[] = [-3, -2, -1, 0].map((monthsBack) => {
    const month = firstOfMonth(addMonths(today, monthsBack))
    return { ...base, id: id(), month, limit_amount: 2000, currency: 'SEK', connection_id: null, created_at: ts(month), updated_at: ts(month) }
  })

  const byName = (name: string) => connections.find((c) => c.display_name === name)!.id
  const at = (days: number, time: string) => fromLocalInputValue(`${dayOffset(today, days)}T${time}`, TIME_ZONE)

  const activitySeeds: [string, ActivityType, number, string | null][] = [
    ['Robin', 'message', -2, 'Confirmed picnic plan'],
    ['Robin', 'call', -20, null],
    ['Jamie', 'message', -4, 'Shared climbing photos'],
    ['Kim', 'message', -1, 'Agreed on coffee'],
    ['Charlie', 'message', -13, 'Talked about the event'],
    ['Noa', 'message', -7, null],
    ['Sam', 'message', -40, null],
  ]
  const activities: Activity[] = activitySeeds.map(([name, type, days, notes]) => ({
    ...base, id: id(), connection_id: byName(name), type, occurred_at: at(days, '20:00'), notes, date_id: null,
    created_at: at(days, '20:00'), updated_at: at(days, '20:00'),
  }))

  const taskSeeds: [string, string | null, number | null, TaskPriority, boolean][] = [
    ['Book picnic spot', 'Robin', 3, 'high', false],
    ['Reply about the weekend', 'Charlie', -2, 'normal', false],
    ['Pick a café', 'Kim', 0, 'normal', false],
    ['Review monthly budget', null, 6, 'low', false],
    ['Send thank-you message', 'Jamie', -7, 'normal', true],
  ]
  const tasks: Task[] = taskSeeds.map(([title, name, days, priority, done]) => ({
    ...base, id: id(), title, connection_id: name ? byName(name) : null, date_id: null,
    due_at: days === null ? null : at(days, '18:00'), priority, notes: null,
    completed_at: done ? at((days ?? 0) + 1, '09:00') : null, created_at: ts(dayOffset(today, -10)), updated_at: ts(dayOffset(today, -10)),
  }))

  return {
    profile: {
      id: DEMO_OWNER_ID,
      base_currency: 'SEK',
      timezone: TIME_ZONE,
      sources: ['Hinge', 'Tinder', 'Bumble', 'Friends', 'Event', 'Other'],
      date_outcomes: [...DEFAULT_DATE_OUTCOMES],
      dashboard_widgets: null,
    },
    tags: [],
    connectionTags: [],
    stages,
    categories,
    connections,
    stageEvents,
    dates,
    expenses,
    budgets,
    activities,
    tasks,
    savedReports: [
      {
        ...base, id: id(), name: 'Spending by category (demo)', created_at: ts(today), updated_at: ts(today),
        config: {
          version: 1,
          dataset: 'expenses',
          columns: ['day', 'category', 'connection', 'base_amount', 'description'],
          groupBy: { field: 'category' },
          metrics: [{ op: 'sum', field: 'base_amount' }, { op: 'count' }],
          filters: [],
          range: 'this-month',
          sort: { by: 'm0', dir: 'desc' },
          chart: 'bar',
        },
      },
    ],
  }
}
