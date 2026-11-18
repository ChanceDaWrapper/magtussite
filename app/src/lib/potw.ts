import type { Game, Player, Table, Team } from './data'

// Players of the week, by conference and side of the ball. A raw points total always hands offense to a
// quarterback and defense to whoever got a pick-six, so each player's game is scored for his position, then
// compared with everyone else at that position that week: the pick is the most dominant game *for his
// position*, with a small nudge for the winners. One game per player per week (game logs, regular weeks).

export type Bucket = 'QB' | 'RB' | 'WR' | 'TE' | 'DL' | 'LB' | 'DB'
const BUCKET: Record<string, Bucket> = {
  QB: 'QB', HB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE', LEDGE: 'DL', REDGE: 'DL', DT: 'DL', MIKE: 'LB', WILL: 'LB', SAM: 'LB', CB: 'DB', FS: 'DB', SS: 'DB',
}
const OFFENSE = new Set<Bucket>(['QB', 'RB', 'WR', 'TE'])
// how many players at a position count as "the field" each week (roughly the league's starters)
const FIELD: Record<Bucket, number> = { QB: 24, RB: 32, WR: 72, TE: 32, DL: 96, LB: 72, DB: 120 }
const WIN_BONUS = 0.35                                          // in standard deviations

type Line = Record<string, number>
export type PotwPick = {
  id: number; player: Player | undefined; name: string; team: string; pos: string; bucket: Bucket; conf: string; side: 'Offense' | 'Defense'
  score: number; z: number; won: boolean; line: string; result: string; runnersUp: { id: number; name: string; pos: string; team: string }[]
}

/** The position-specific game score: points-style, but each position judged on what it's asked to do. */
function gameScore(b: Bucket, s: Line): number {
  const pass = (s.p_yds ?? 0) * 0.04 + (s.p_td ?? 0) * 4 - (s.p_int ?? 0) * 3 - (s.p_sk ?? 0) * 0.5
    + ((s.p_att ?? 0) >= 12 ? ((s.p_yds ?? 0) / s.p_att - 7) * 1.2 : 0)                 // efficiency, not just volume
  const rush = (s.r_yds ?? 0) * 0.1 + (s.r_td ?? 0) * 6 - (s.r_fum ?? 0) * 3 + (s.r_btk ?? 0) * 0.25
  const rec = (s.c_yds ?? 0) * 0.1 + (s.c_td ?? 0) * 6 + (s.c_rec ?? 0) * 0.5 - (s.c_drp ?? 0) * 1
  const def = (s.d_tkl ?? 0) * 1 + (s.d_sk ?? 0) * 4 + (s.d_int ?? 0) * 6 + (s.d_pd ?? 0) * 1.5 + (s.d_ff ?? 0) * 3 + (s.d_fr ?? 0) * 3
    + (s.d_td ?? 0) * 6 + (s.d_sfty ?? 0) * 4
  if (b === 'QB') return pass + rush
  if (OFFENSE.has(b)) return rush + rec
  return def
}

function lineText(b: Bucket, s: Line): string {
  const out: string[] = []
  const n = (k: string) => s[k] ?? 0
  if (b === 'QB') {
    out.push(`${n('p_cmp')}/${n('p_att')}, ${n('p_yds')} yds, ${n('p_td')} TD${n('p_int') ? `, ${n('p_int')} INT` : ''}`)
    if (n('r_yds') >= 20 || n('r_td')) out.push(`${n('r_yds')} rush yds${n('r_td') ? `, ${n('r_td')} TD` : ''}`)
  } else if (OFFENSE.has(b)) {
    if (n('r_att')) out.push(`${n('r_att')} car, ${n('r_yds')} yds${n('r_td') ? `, ${n('r_td')} TD` : ''}`)
    if (n('c_rec')) out.push(`${n('c_rec')} rec, ${n('c_yds')} yds${n('c_td') ? `, ${n('c_td')} TD` : ''}`)
  } else {
    if (n('d_tkl')) out.push(`${n('d_tkl')} tkl`)
    if (n('d_sk')) out.push(`${n('d_sk')} sack${n('d_sk') === 1 ? '' : 's'}`)
    if (n('d_int')) out.push(`${n('d_int')} INT`)
    if (n('d_pd')) out.push(`${n('d_pd')} PD`)
    if (n('d_ff')) out.push(`${n('d_ff')} FF`)
    if (n('d_fr')) out.push(`${n('d_fr')} FR`)
    if (n('d_td')) out.push(`${n('d_td')} TD`)
  }
  return out.join(' · ')
}

export function playersOfWeek(logs: Record<string, Table> | null, week: number, players: Map<number, Player>, teams: Map<string, Team>, games: Game[]): PotwPick[] {
  if (!logs || !week) return []
  const stat = new Map<number, { team: string; s: Line }>()
  const PREFIX: Record<string, string> = { passing: 'p_', rushing: 'r_', receiving: 'c_', defense: 'd_' }
  for (const [kind, pre] of Object.entries(PREFIX)) {
    const t = logs[kind]
    if (!t) continue
    const ci = Object.fromEntries(t.cols.map((c, i) => [c, i]))
    for (const r of t.rows) {
      if (r[ci.week] !== week) continue
      const id = Number(r[ci.id])
      const e = stat.get(id) ?? stat.set(id, { team: String(r[ci.team]), s: {} }).get(id)!
      for (const c of t.cols) if (!['id', 'week', 'team', 'opp'].includes(c)) e.s[pre + c] = (e.s[pre + c] ?? 0) + Number(r[ci[c]] ?? 0)
    }
  }
  // who won each team's game that week
  const won = new Map<string, boolean>()
  const result = new Map<string, string>()
  for (const g of games.filter(x => x.week === week && x.hs !== null && x.as !== null)) {
    won.set(g.home, g.hs! > g.as!); won.set(g.away, g.as! > g.hs!)
    result.set(g.home, `${g.hs! > g.as! ? 'W' : g.hs! < g.as! ? 'L' : 'T'} ${g.hs}–${g.as} vs ${g.away}`)
    result.set(g.away, `${g.as! > g.hs! ? 'W' : g.as! < g.hs! ? 'L' : 'T'} ${g.as}–${g.hs} at ${g.home}`)
  }
  type C = { id: number; team: string; b: Bucket; s: Line; score: number; z: number }
  const byBucket = new Map<Bucket, C[]>()
  for (const [id, e] of stat) {
    const p = players.get(id)
    const b = p ? BUCKET[p.pos] : undefined
    if (!b) continue
    const score = gameScore(b, e.s)
    ;(byBucket.get(b) ?? byBucket.set(b, []).get(b)!).push({ id, team: e.team, b, s: e.s, score, z: 0 })
  }
  // z against the week's field at that position (its top N), so a position's typical big game sets the bar
  const all: C[] = []
  for (const [b, cs] of byBucket) {
    const field = [...cs].sort((x, y) => y.score - x.score).slice(0, FIELD[b])
    const mu = field.reduce((a, c) => a + c.score, 0) / Math.max(1, field.length)
    const sd = Math.sqrt(field.reduce((a, c) => a + (c.score - mu) ** 2, 0) / Math.max(1, field.length)) || 1
    for (const c of cs) { c.z = (c.score - mu) / sd + (won.get(c.team) ? WIN_BONUS : 0); all.push(c) }
  }
  const out: PotwPick[] = []
  for (const conf of ['AFC', 'NFC']) for (const side of ['Offense', 'Defense'] as const) {
    const pool = all.filter(c => teams.get(c.team)?.conf === conf && OFFENSE.has(c.b) === (side === 'Offense')).sort((a, b) => b.z - a.z)
    const best = pool[0]
    if (!best) continue
    const p = players.get(best.id)
    out.push({
      id: best.id, player: p, name: p?.name ?? String(best.id), team: best.team, pos: p?.pos ?? best.b, bucket: best.b, conf, side,
      score: best.score, z: best.z, won: !!won.get(best.team), line: lineText(best.b, best.s), result: result.get(best.team) ?? '',
      runnersUp: pool.slice(1, 3).map(c => ({ id: c.id, name: players.get(c.id)?.name ?? '', pos: players.get(c.id)?.pos ?? '', team: c.team })),
    })
  }
  return out
}
