/** When the data was built, in Eastern time and plain words: "Dec 1, 3:47 PM EST · 2 hours ago". Builds are stamped in UTC
 *  (older ones, without the trailing Z, were too: the automatic sync runs there). */
export function updatedAt(built: string, now = Date.now()) {
  const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(built) ? built : `${built.replace(' ', 'T')}Z`)
  if (isNaN(t)) return built
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(t).replace(' at ', ', ')
  return `${when} · ${ago(t, now)}`
}

/** "12 minutes ago" for a time in ms. */
export function ago(t: number, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - t) / 60000)), hrs = Math.round(mins / 60), days = Math.round(mins / 1440)
  return mins < 2 ? 'just now' : mins < 60 ? `${mins} minutes ago` : hrs < 24 ? `${hrs} hour${hrs === 1 ? '' : 's'} ago` : `${days} day${days === 1 ? '' : 's'} ago`
}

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

/** A trade value (a player's or pick's value, a side's total, a gap): one decimal under 10 (5.9, 0.4), the whole number with
 *  thousands commas from 10 up (1,234), and 0 as "0". Display only: sorting and maths use the stored number. */
export function fmtValue(x: number | null | undefined) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  if (Math.abs(x) < 10) {
    const s = x.toFixed(1)
    if (/^-?0\.0$/.test(s)) return '0'
    if (!/^-?10\.0$/.test(s)) return s            // 9.96 rounds to 10.0: that one falls through to the whole number
  }
  return Math.round(x).toLocaleString('en-US')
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
