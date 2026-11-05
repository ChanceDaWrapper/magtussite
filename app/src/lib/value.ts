import type { Table } from './data'

/** core/team_value.py's scoring, per game log row (the site's short column names). */
export function logProduction(kind: string, r: Record<string, number | string | null>) {
  const n = (k: string) => Number(r[k] ?? 0)
  if (kind === 'passing') return n('yds') * 0.04 + n('td') * 4 - n('int') * 2
  if (kind === 'rushing') return n('yds') * 0.1 + n('td') * 6 - n('fum') * 2
  if (kind === 'receiving') return n('rec') * 0.5 + n('yds') * 0.1 + n('td') * 6
  return 0
}

/** {player id: {week: production}} from the game logs. */
export function weeklyProduction(logs: Record<string, Table> | null) {
  const out = new Map<number, Map<number, number>>()
  if (!logs) return out
  for (const kind of ['passing', 'rushing', 'receiving']) {
    const t = logs[kind]
    if (!t) continue
    const ci = Object.fromEntries(t.cols.map((c, i) => [c, i]))
    for (const row of t.rows) {
      const r = Object.fromEntries(t.cols.map((c, i) => [c, row[i]]))
      const id = row[ci.id] as number, week = row[ci.week] as number
      if (!out.has(id)) out.set(id, new Map())
      const m = out.get(id)!
      m.set(week, (m.get(week) ?? 0) + logProduction(kind, r))
    }
  }
  return out
}

/** Weeks a player has a stat line in any kind. */
export function weeksPlayed(logs: Record<string, Table> | null, id: number) {
  const s = new Set<number>()
  if (!logs) return s
  for (const t of Object.values(logs)) {
    for (const row of t.rows) if (row[0] === id) s.add(row[1] as number)
  }
  return s
}
