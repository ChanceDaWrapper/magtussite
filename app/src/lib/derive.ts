import type { Game, League, Player, Team } from './data'

export type Res = 'W' | 'L' | 'T'
export type TeamGame = {
  id: number; week: number; label: string; opp: string; home: boolean; pf: number; pa: number; res: Res
  status: Game['status']; line?: Game['line']; spreadFor?: number; winProb?: number; playoff: boolean
}
export type TeamRecord = {
  team: string; w: number; l: number; t: number; gp: number; pct: number; pf: number; pa: number
  home: [number, number, number]; away: [number, number, number]; div: [number, number, number]; conf: [number, number, number]
  streak: string; last5: Res[]; games: TeamGame[]; upcoming: Game[]
}

export function teamMap(league: League) {
  return new Map(league.teams.map(t => [t.name, t]))
}

export function isPlayed(g: Game) {
  return g.status !== 'upcoming' && g.hs !== null && g.as !== null
}

/** Each team's record and results (regular season; playoff games listed but not counted). */
export function records(league: League, throughWeek?: number): Map<string, TeamRecord> {
  const teams = teamMap(league)
  const out = new Map<string, TeamRecord>()
  for (const t of league.teams) {
    out.set(t.name, {
      team: t.name, w: 0, l: 0, t: 0, gp: 0, pct: 0, pf: 0, pa: 0, home: [0, 0, 0], away: [0, 0, 0], div: [0, 0, 0],
      conf: [0, 0, 0], streak: '', last5: [], games: [], upcoming: [],
    })
  }
  const games = [...league.games].sort((a, b) => a.week - b.week)
  for (const g of games) {
    if (throughWeek !== undefined && g.week > throughWeek) continue
    for (const side of ['home', 'away'] as const) {
      const team = side === 'home' ? g.home : g.away
      const opp = side === 'home' ? g.away : g.home
      const r = out.get(team)
      if (!r) continue
      if (!isPlayed(g)) {
        r.upcoming.push(g)
        continue
      }
      const pf = (side === 'home' ? g.hs : g.as) as number
      const pa = (side === 'home' ? g.as : g.hs) as number
      const res: Res = pf > pa ? 'W' : pf < pa ? 'L' : 'T'
      const spreadFor = g.line ? (side === 'home' ? g.line.spread : -g.line.spread) : undefined
      const winProb = g.line ? (side === 'home' ? g.line.hwp : 1 - g.line.hwp) : undefined
      r.games.push({ id: g.id, week: g.week, label: g.label, opp, home: side === 'home', pf, pa, res, status: g.status,
        line: g.line, spreadFor, winProb, playoff: g.playoff })
      if (g.playoff) continue
      const k = res === 'W' ? 0 : res === 'L' ? 1 : 2
      if (res === 'W') r.w++; else if (res === 'L') r.l++; else r.t++
      r.pf += pf; r.pa += pa
      ;(side === 'home' ? r.home : r.away)[k]++
      const a = teams.get(team), b = teams.get(opp)
      if (a && b && a.div === b.div) r.div[k]++
      if (a && b && a.conf === b.conf) r.conf[k]++
    }
  }
  for (const r of out.values()) {
    r.gp = r.w + r.l + r.t
    r.pct = r.gp ? (r.w + 0.5 * r.t) / r.gp : 0
    const reg = r.games.filter(g => !g.playoff)
    r.last5 = reg.slice(-5).map(g => g.res)
    let n = 0
    const last = reg[reg.length - 1]?.res
    for (let i = reg.length - 1; i >= 0 && reg[i].res === last; i--) n++
    r.streak = last ? `${last}${n}` : '-'
  }
  return out
}

export function wlt(w: number, l: number, t: number) {
  return t ? `${w}-${l}-${t}` : `${w}-${l}`
}
export function recStr(r: TeamRecord | undefined) {
  return r ? wlt(r.w, r.l, r.t) : '0-0'
}
export function splitStr(s: [number, number, number]) {
  return wlt(s[0], s[1], s[2])
}

/** Teams in standings order: win %, then division %, then point margin. (Not the NFL tiebreakers.) */
export function standingsOrder(teams: Team[], recs: Map<string, TeamRecord>) {
  const key = (t: Team) => {
    const r = recs.get(t.name)!
    const dg = r.div[0] + r.div[1] + r.div[2]
    return [r.pct, dg ? (r.div[0] + r.div[2] / 2) / dg : 0, r.pf - r.pa]
  }
  return [...teams].sort((a, b) => {
    const ka = key(a), kb = key(b)
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i]
    return a.name.localeCompare(b.name)
  })
}

/** Pythagorean expected wins (NFL exponent 2.37). */
export function pythagWins(r: TeamRecord) {
  if (!r.pf && !r.pa) return 0
  const e = 2.37
  return (r.pf ** e / (r.pf ** e + r.pa ** e)) * r.gp
}

export function divisions(teams: Team[]) {
  const m = new Map<string, Team[]>()
  for (const t of teams) {
    if (!m.has(t.div)) m.set(t.div, [])
    m.get(t.div)!.push(t)
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
}

export function playerMap(players: Player[]) {
  return new Map(players.map(p => [p.id, p]))
}

/** Latest regular-season week with every game played (for "this week"). */
/** Points a game, both teams together, over the games the owners played to the end: force wins and simmed games
 *  are left out, since their scores aren't football. Every page that shows the league's scoring uses this. */
export function pointsPerGame(league: League) {
  const gs = league.games.filter(g => isPlayed(g) && g.status === 'final')
  return { ppg: gs.length ? gs.reduce((a, g) => a + (g.hs ?? 0) + (g.as ?? 0), 0) / gs.length : 0, n: gs.length }
}

export function lastPlayedWeek(league: League) {
  let w = 0
  for (const g of league.games) if (!g.playoff && isPlayed(g)) w = Math.max(w, g.week)
  return w
}
export function nextWeek(league: League) {
  const up = league.games.filter(g => !isPlayed(g)).map(g => g.week)
  return up.length ? Math.min(...up) : null
}

export const POS_GROUPS: Record<string, string[]> = {
  QB: ['QB'], RB: ['HB', 'FB'], WR: ['WR'], TE: ['TE'], OL: ['LT', 'LG', 'C', 'RG', 'RT'],
  DL: ['LEDGE', 'REDGE', 'DT'], LB: ['MIKE', 'WILL', 'SAM'], DB: ['CB', 'FS', 'SS'], K: ['K', 'P'],
}
