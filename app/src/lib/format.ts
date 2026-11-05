export function pct(p: number | null | undefined, lock?: number) {
  if (lock === 1) return 'IN'
  if (lock === -1) return 'OUT'
  if (p === null || p === undefined || isNaN(p)) return '—'
  if (p <= 0) return '0%'
  if (p >= 1) return '100%'
  if (p < 0.001) return '<0.1%'
  if (p < 0.01) return `${(p * 100).toFixed(1)}%`
  if (p > 0.995) return '>99%'
  return `${Math.round(p * 100)}%`
}

export function n(x: number | null | undefined, digits = 0) {
  if (x === null || x === undefined || isNaN(x)) return '—'
  return x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function signed(x: number, digits = 1) {
  const s = Math.abs(x).toFixed(digits)
  return x > 0 ? `+${s}` : x < 0 ? `−${s}` : s
}

export function ordinal(k: number) {
  const s = ['th', 'st', 'nd', 'rd'], v = k % 100
  return k + (s[(v - 20) % 10] || s[v] || s[0])
}

export function money(x: number | null | undefined) {
  if (!x) return '—'
  return x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x / 1e3)}K`
}

export function height(inches: number | null | undefined) {
  if (!inches) return '—'
  return `${Math.floor(inches / 12)}'${inches % 12}"`
}

export function compact(x: number) {
  return Math.abs(x) >= 10000 ? `${(x / 1000).toFixed(0)}K` : x.toLocaleString('en-US')
}

/** American odds from a probability (no vig), for fun "futures" labels. */
export function american(p: number) {
  if (p <= 0) return 'OFF'
  if (p >= 1) return '—'
  const o = p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100)
  const r = Math.abs(o) >= 1000 ? Math.round(o / 50) * 50 : Math.round(o / 5) * 5
  return r > 0 ? `+${Math.min(r, 50000)}` : `${r}`
}

export function spreadText(spread: number, home: string, away: string) {
  const s = Math.round(Math.abs(spread) * 2) / 2
  if (s === 0) return 'Pick’em'
  return `${spread > 0 ? home : away} −${s}`
}
