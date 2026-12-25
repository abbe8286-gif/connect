export const NA = 'N/A'

export function formatPercent(ratio: number | null): string {
  return ratio === null ? NA : `${Math.round(ratio * 100)}%`
}

export function formatNumber(value: number | null, fractionDigits = 0): string {
  return value === null ? NA : value.toFixed(fractionDigits)
}

export function emptyToNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong'
}

export function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
