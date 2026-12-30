import { describe, expect, it } from 'vitest'
import { createDemoDataset } from '../data/demoSeed'
import { connectionProfile, inactiveDaysFor, nextPlannedDate } from './connectionProfile'
import type { Dataset } from './types'

const clock = new Date('2026-12-30T23:30:00.000Z')
const data = createDemoDataset(clock)
const person = data.connections[0]!
const date = data.dates.find((d) => d.connection_id === person.id)!
const task = data.tasks.find((t) => t.connection_id === person.id)!

describe('directory and profile summaries', () => {
  it('chooses the same nearest future plan in the directory and both profiles', () => {
    const plan = { ...date, status: 'planned' as const, starts_at: '2026-12-31T17:00:00.000Z' }
    const dates = [
      { ...plan, id: 'later', starts_at: '2027-01-01T12:00:00.000Z' },
      { ...plan, id: 'past', starts_at: '2026-12-30T11:00:00.000Z' },
      { ...plan, id: 'cancelled', status: 'cancelled' as const, starts_at: '2026-12-31T10:00:00.000Z' },
      { ...plan, id: 'other', connection_id: 'another', starts_at: '2026-12-31T12:00:00.000Z' },
      plan,
    ]
    expect(nextPlannedDate(dates, person.id, clock.toISOString())).toBe(plan)
    expect(connectionProfile({ ...data, dates }, person, clock).nextDate).toBe(plan)
  })

  it('uses the profile time zone, distinguishing completed dates from future interactions', () => {
    const dataset: Dataset = {
      ...data,
      dates: [{ ...date, status: 'completed', starts_at: '2026-12-30T23:15:00.000Z', venue: 'Concert' }],
      activities: [{ ...data.activities[0]!, connection_id: person.id, occurred_at: '2026-12-30T23:45:00.000Z' }],
    }
    const profile = connectionProfile(dataset, person, clock)
    expect(profile.today).toBe('2026-12-31')
    expect(profile.completed).toHaveLength(1)
    expect(profile.latestInteraction?.label).toBe('Completed date · Concert')
    expect(profile.lastActivity).toBe('2026-12-31')
    expect(profile.nextDate).toBeUndefined()
  })

  it('keeps completed tasks in the tasks tab but only shows open tasks in due order in the overview', () => {
    const tasks = [
      { ...task, id: 'done', completed_at: clock.toISOString() },
      { ...task, id: 'no-date', due_at: null },
      { ...task, id: 'other', connection_id: null },
      { ...task, id: 'overdue', due_at: '2026-12-29T12:00:00.000Z' },
    ]
    const profile = connectionProfile({ ...data, tasks }, person, clock)
    expect(profile.tasks.map((item) => item.task.id)).toEqual(['overdue', 'no-date', 'done'])
    expect(profile.openTasks.map((item) => item.bucket)).toEqual(['overdue', 'someday'])
  })

  it('flags active, unarchived records at 30 days since last activity or first contact', () => {
    const stage = data.stages.find((s) => s.kind === 'active')
    const connection = { ...person, first_contact_on: '2026-12-01' }
    expect(inactiveDaysFor(connection, stage, null, '2026-12-31')).toBe(30)
    expect(inactiveDaysFor(connection, stage, '2026-12-02', '2026-12-31')).toBeNull()
    expect(inactiveDaysFor({ ...connection, archived_at: clock.toISOString() }, stage, null, '2026-12-31')).toBeNull()
    expect(inactiveDaysFor(connection, data.stages.find((s) => s.kind === 'closed'), null, '2026-12-31')).toBeNull()
  })
})
