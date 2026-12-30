import { describe, expect, it } from 'vitest'
import { baseAmount, parseAmount, parseRate, sumMinor, toMinor } from './money'
import {
  addMonths,
  fromLocalInputValue,
  isMonthInside,
  lastOfMonth,
  localDate,
  monthsBetween,
  presetRange,
  toLocalInputValue,
} from './period'

describe('money', () => {
  it('sums decimals exactly', () => {
    expect(sumMinor([0.1, 0.2, 0.3], (v) => v)).toBe(60)
    expect(toMinor('19.99')).toBe(1999)
  })

  it('parses user input with comma or dot and rejects more than two decimals', () => {
    expect(parseAmount('1 234,50')).toBe(1234.5)
    expect(parseAmount('12.345')).toBeNull()
    expect(parseAmount('-5')).toBeNull()
    expect(parseRate('11,5')).toBe(11.5)
    expect(parseRate('0')).toBeNull()
  })

  it('rounds converted amounts half away from zero like Postgres', () => {
    expect(baseAmount(0.05, 0.5)).toBe(0.03)
    expect(baseAmount(25, 11.5)).toBe(287.5)
  })
})

describe('period', () => {
  it('computes month boundaries including leap years', () => {
    expect(lastOfMonth('2028-02-10')).toBe('2028-02-29')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-01')
    expect(monthsBetween('2025-11-15', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })

  it('builds preset ranges', () => {
    expect(presetRange('last-month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(presetRange('last-3-months', '2026-03-15')).toEqual({ from: '2026-01-01', to: '2026-03-31' })
    expect(presetRange('last-6-months', '2026-02-15')).toEqual({ from: '2025-09-01', to: '2026-02-28' })
    expect(presetRange('last-12-months', '2028-02-29')).toEqual({ from: '2027-03-01', to: '2028-02-29' })
  })

  it('counts today in the rolling 30 days, including across leap days and year boundaries', () => {
    expect(presetRange('last-30-days', '2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-03-01' })
    expect(presetRange('last-30-days', '2026-01-01')).toEqual({ from: '2025-12-03', to: '2026-01-01' })
  })

  it('checks whole months inside a range', () => {
    expect(isMonthInside('2026-03-01', { from: '2026-03-01', to: '2026-03-31' })).toBe(true)
    expect(isMonthInside('2026-03-01', { from: '2026-03-02', to: '2026-03-31' })).toBe(false)
  })

  it('converts between instants and local wall time across DST', () => {
    expect(localDate('2026-03-31T23:30:00Z', 'Europe/Stockholm')).toBe('2026-04-01')
    expect(fromLocalInputValue('2026-07-01T19:00', 'Europe/Stockholm')).toBe('2026-07-01T17:00:00.000Z')
    expect(fromLocalInputValue('2026-01-01T19:00', 'Europe/Stockholm')).toBe('2026-01-01T18:00:00.000Z')
    expect(toLocalInputValue('2026-07-01T17:00:00.000Z', 'Europe/Stockholm')).toBe('2026-07-01T19:00')
  })
})
