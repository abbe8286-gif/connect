export const CURRENCIES = ['SEK', 'EUR', 'USD', 'GBP', 'NOK', 'DKK', 'PLN']

/**
 * Money is summed in integer minor units (öre/cents) so totals are exact.
 * Values from the database are numeric(12,2), i.e. at most two decimals.
 */
export function toMinor(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0
  return Math.round(Number(value) * 100)
}

export function fromMinor(minor: number): number {
  return minor / 100
}

export function sumMinor<T>(items: readonly T[], pick: (item: T) => number | string | null): number {
  return items.reduce((total, item) => total + toMinor(pick(item)), 0)
}

/** Mirrors Postgres round(amount * exchange_rate, 2), which rounds half away from zero. */
export function baseAmount(amount: number, exchangeRate: number): number {
  const minor = toMinor(amount) * exchangeRate
  return (Math.sign(minor) * Math.round(Math.abs(minor))) / 100
}

/** Accepts "1234", "1234.5", "1 234,50"; returns null for anything else or more than 2 decimals. */
export function parseAmount(input: string): number | null {
  const normalized = input.replace(/[\s\u00a0]/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  return Number(normalized)
}

export function parseRate(input: string): number | null {
  const normalized = input.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,6})?$/.test(normalized)) return null
  const rate = Number(normalized)
  return rate > 0 ? rate : null
}

export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(fromMinor(minor))
}
