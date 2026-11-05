import type { DrivesFile } from './data'

export type DriveRow = Record<string, number> & { week: number; team: string; opp: string }
export type DriveAgg = {
  team: string; games: number; drives: number; td: number; fga: number; fgm: number; turnovers: number; downs: number
  punts: number; safeties: number; points: number; yards: number; plays: number
}
const SUM = ['drives', 'td', 'fga', 'fgm', 'turnovers', 'downs', 'punts', 'safeties', 'points', 'yards', 'plays'] as const

export function driveRows(f: DrivesFile | null): DriveRow[] {
  if (!f) return []
  return f.rows.map(r => Object.fromEntries(f.cols.map((c, i) => [c, r[i]])) as DriveRow)
}

/** Totals per team: its offense ('off'), or what its defense faced ('def' = opponents' offense). */
export function aggregate(rows: DriveRow[], side: 'off' | 'def', weeks?: [number, number]): Map<string, DriveAgg> {
  const out = new Map<string, DriveAgg>()
  for (const r of rows) {
    if (weeks && r.week !== null && (r.week < weeks[0] || r.week > weeks[1])) continue
    const team = side === 'off' ? r.team : r.opp
    if (!team) continue
    if (!out.has(team)) out.set(team, { team, games: 0, drives: 0, td: 0, fga: 0, fgm: 0, turnovers: 0, downs: 0, punts: 0, safeties: 0, points: 0, yards: 0, plays: 0 })
    const a = out.get(team)!
    a.games += r.week === null ? Number(r.games ?? 0) || 1 : 1
    for (const k of SUM) a[k] += Number(r[k] ?? 0)
  }
  return out
}

export function rates(a: DriveAgg | undefined) {
  const d = Math.max(1, a?.drives ?? 0)
  const v = (k: keyof DriveAgg) => Number(a?.[k] ?? 0)
  return {
    dpg: v('drives') / Math.max(1, v('games')),
    td: v('td') / d, fg: v('fgm') / d, miss: (v('fga') - v('fgm')) / d, punt: v('punts') / d,
    to: v('turnovers') / d, downs: v('downs') / d, saf: v('safeties') / d,
    score: (v('td') + v('fgm')) / d, ppd: v('points') / d, ypd: v('yards') / d, playsPd: v('plays') / d,
  }
}

/** How drives end, in the order the bars stack. */
export const OUTCOMES = [
  { key: 'td', label: 'Touchdown', color: 'var(--s1)' },
  { key: 'fg', label: 'Field goal', color: 'var(--s3)' },
  { key: 'miss', label: 'Missed FG', color: 'var(--s4)' },
  { key: 'punt', label: 'Punt', color: 'var(--axis)' },
  { key: 'to', label: 'Turnover', color: 'var(--s8)' },
  { key: 'downs', label: 'On downs', color: 'var(--s7)' },
] as const

/** Everyone added up (league totals). */
export function total(m: Map<string, DriveAgg>): DriveAgg {
  const t: DriveAgg = { team: 'League', games: 0, drives: 0, td: 0, fga: 0, fgm: 0, turnovers: 0, downs: 0, punts: 0, safeties: 0, points: 0, yards: 0, plays: 0 }
  for (const a of m.values()) {
    t.games += a.games
    for (const k of SUM) t[k] += a[k]
  }
  return t
}
