import type { League, Player, Table, Team } from './data'
import { isPlayed } from './derive'

// The QB Annual's model. The export has no play-by-play, so every number here is built from box scores:
// each quarterback's game logs, his receivers' lines in the same games (drops, yards after the catch),
// the schedule (results, lines, opponents) and his ratings.
//
// The grade (0-100) is a weighted blend of z-scores among qualifying passers:
//   45%  adjusted yards per play, schedule-adjusted   (passing + rushing, TDs +20, picks and fumbles -45, sacks -6.5)
//   15%  completion %
//   12%  interception rate (fewer is better)
//   10%  touchdown rate
//    8%  sack rate (fewer is better)
//   10%  rushing value per game
// The blend is rescaled so the league's average qualifier grades about 70 and one standard deviation is 11 points.
// Schedule adjustment: each defense's adjusted yards per play allowed vs the league, averaged over the
// passer's games (weighted by dropbacks) and taken off at 60% strength, since seven games is a small sample.

export const SACK_YDS = 6.5
type Logs = Record<string, Table>

export type QbGame = {
  id: number; week: number; team: string; opp: string; gameId: number | null
  att: number; cmp: number; yds: number; td: number; int: number; sk: number; lng: number
  ratt: number; ryds: number; rtd: number; fum: number; btk: number; x20: number
  drops: number; air: number; yac: number; share: number
  home: boolean | null; res: 'W' | 'L' | 'T' | null; pf: number | null; pa: number | null; spreadFor: number | null; gotw: boolean; div: boolean; playoff: boolean
  oppAdj: number; grade: number
}
export type Line = {
  g: number; att: number; cmp: number; yds: number; td: number; int: number; sk: number; ratt: number; ryds: number; rtd: number; fum: number
  btk: number; x20: number; drops: number; air: number; yac: number; oppAdjSum: number; dbSum: number; lng: number; rlng: number
}
export type Metrics = {
  db: number; anya: number; ayp: number; aypAdj: number; cmpPct: number; adjCmp: number; tdPct: number; intPct: number; sackPct: number
  ypa: number; rushPerG: number; rushVal: number; rating: number; airPerCmp: number; yacPerCmp: number; ypc: number; dbPerG: number; toPerPlay: number; oppAdj: number
}
export type Qb = {
  id: number; player: Player | undefined; team: string; line: Line; m: Metrics; games: QbGame[]
  grade: number; rank: number; qualified: boolean; z: Record<string, number>
  /** what his ratings predict (fit across the league's passers this season) and how far he beat it */
  exp: Record<OeKey, number>; oe: Record<OeKey, number>
}
export type QbSeason = { qbs: Qb[]; qualified: Qb[]; minDb: number; league: { anya: number; ayp: number; cmpPct: number; adjCmp: number; tdPct: number; intPct: number; sackPct: number }
  allowed: Map<string, number>; gameMeans: Record<string, [number, number]> }

const WEIGHTS: [keyof Metrics, number, 1 | -1][] = [['aypAdj', 0.45, 1], ['cmpPct', 0.15, 1], ['intPct', 0.12, -1], ['tdPct', 0.10, 1], ['sackPct', 0.08, -1], ['rushPerG', 0.10, 1]]

// ---- Ratings vs reality. For each skill, a straight-line fit across the season's passers (weighted by
// dropbacks) of a stat on the ratings that should drive it. "Over expected" is the stat minus what his
// ratings predict: completion % over expected (CPOE) is the headline.
export type OeKey = 'cmp' | 'ypa' | 'sack' | 'int' | 'rush'
export const OE: { key: OeKey; label: string; stat: string; rating: string; dir: 1 | -1; fmt: (v: number) => string; ofmt: (v: number) => string
  x: (r: Record<string, number>) => number; y: (m: Metrics) => number }[] = [
  { key: 'cmp', label: 'Completion % over expected', stat: 'Completion %', rating: 'Accuracy (short 50%, mid 30%, deep 20%)', dir: 1,
    fmt: v => `${(v * 100).toFixed(1)}%`, ofmt: v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`,
    x: r => 0.5 * (r.throwAccShort ?? 0) + 0.3 * (r.throwAccMid ?? 0) + 0.2 * (r.throwAccDeep ?? 0), y: m => m.cmpPct },
  { key: 'ypa', label: 'Yards per attempt over expected', stat: 'Yards / attempt', rating: 'Arm (power 50%, deep accuracy 50%)', dir: 1,
    fmt: v => v.toFixed(1), ofmt: v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`,
    x: r => 0.5 * (r.throwPower ?? 0) + 0.5 * (r.throwAccDeep ?? 0), y: m => m.ypa },
  { key: 'sack', label: 'Sack rate vs expected', stat: 'Sack rate', rating: 'Pocket (break sack 60%, awareness 40%)', dir: -1,
    fmt: v => `${(v * 100).toFixed(1)}%`, ofmt: v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`,
    x: r => 0.6 * (r.breakSack ?? 0) + 0.4 * (r.aware ?? 0), y: m => m.sackPct },
  { key: 'int', label: 'Interception rate vs expected', stat: 'INT rate', rating: 'Decisions (awareness 60%, under pressure 40%)', dir: -1,
    fmt: v => `${(v * 100).toFixed(1)}%`, ofmt: v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`,
    x: r => 0.6 * (r.aware ?? 0) + 0.4 * (r.throwUnderPressure ?? 0), y: m => m.intPct },
  { key: 'rush', label: 'Rushing value over expected', stat: 'Rush value / game', rating: 'Legs (speed)', dir: 1,
    fmt: v => v.toFixed(1), ofmt: v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`,
    x: r => r.speed ?? 0, y: m => m.rushPerG },
]
function fitLine(pts: { x: number; y: number; w: number }[]) {
  const W = pts.reduce((a, p) => a + p.w, 0) || 1
  const mx = pts.reduce((a, p) => a + p.w * p.x, 0) / W, my = pts.reduce((a, p) => a + p.w * p.y, 0) / W
  const sxx = pts.reduce((a, p) => a + p.w * (p.x - mx) ** 2, 0), sxy = pts.reduce((a, p) => a + p.w * (p.x - mx) * (p.y - my), 0)
  const b = sxx ? sxy / sxx : 0
  return (x: number) => my + b * (x - mx)
}

const emptyLine = (): Line => ({ g: 0, att: 0, cmp: 0, yds: 0, td: 0, int: 0, sk: 0, ratt: 0, ryds: 0, rtd: 0, fum: 0, btk: 0, x20: 0, drops: 0, air: 0, yac: 0, oppAdjSum: 0, dbSum: 0, lng: 0, rlng: 0 })

export function addGame(l: Line, x: QbGame) {
  l.g++; l.att += x.att; l.cmp += x.cmp; l.yds += x.yds; l.td += x.td; l.int += x.int; l.sk += x.sk; l.ratt += x.ratt; l.ryds += x.ryds; l.rtd += x.rtd; l.fum += x.fum
  l.btk += x.btk; l.x20 += x.x20; l.drops += x.drops; l.air += x.air; l.yac += x.yac; l.lng = Math.max(l.lng, x.lng)
  const db = x.att + x.sk
  l.oppAdjSum += x.oppAdj * db; l.dbSum += db
  return l
}
export const lineOf = (games: QbGame[]) => games.reduce(addGame, emptyLine())

export function passerRating(att: number, cmp: number, yds: number, td: number, int: number) {
  if (!att) return 0
  const c = (v: number) => Math.max(0, Math.min(2.375, v))
  return ((c((cmp / att - 0.3) * 5) + c((yds / att - 3) * 0.25) + c((td / att) * 20) + c(2.375 - (int / att) * 25)) / 6) * 100
}

export function metrics(l: Line): Metrics {
  const db = l.att + l.sk, plays = db + l.ratt
  const passNum = l.yds + 20 * l.td - 45 * l.int - SACK_YDS * l.sk
  const rushVal = l.ryds + 20 * l.rtd - 45 * l.fum
  const ayp = plays ? (passNum + rushVal) / plays : 0
  const oppAdj = l.dbSum ? l.oppAdjSum / l.dbSum : 0
  return {
    db, anya: db ? passNum / db : 0, ayp, aypAdj: ayp - 0.6 * oppAdj, oppAdj,
    cmpPct: l.att ? l.cmp / l.att : 0, adjCmp: l.att ? Math.min(1, (l.cmp + l.drops) / l.att) : 0,
    tdPct: l.att ? l.td / l.att : 0, intPct: l.att ? l.int / l.att : 0, sackPct: db ? l.sk / db : 0,
    ypa: l.att ? l.yds / l.att : 0, rushPerG: l.g ? rushVal / l.g : 0, rushVal, rating: passerRating(l.att, l.cmp, l.yds, l.td, l.int),
    airPerCmp: l.cmp ? l.air / l.cmp : 0, yacPerCmp: l.cmp ? l.yac / l.cmp : 0, ypc: l.ratt ? l.ryds / l.ratt : 0,
    dbPerG: l.g ? db / l.g : 0, toPerPlay: plays ? (l.int + l.fum) / plays : 0,
  }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))) || 1 }

/** Blend z-scores into a grade on a fixed scale (avg, sd of the blend among the reference group). */
function blend(ref: Metrics[], center: number, spread: number) {
  const stats = WEIGHTS.map(([k]) => { const v = ref.map(r => r[k]); return [mean(v), sd(v)] as [number, number] })
  const raw = (m: Metrics) => WEIGHTS.reduce((a, [k, w, dir], i) => a + w * dir * ((m[k] - stats[i][0]) / stats[i][1]), 0)
  const refRaw = ref.map(raw), rm = mean(refRaw), rs = sd(refRaw)
  return { grade: (m: Metrics) => Math.max(0, Math.min(99.9, center + spread * ((raw(m) - rm) / rs))),
    z: (m: Metrics) => Object.fromEntries(WEIGHTS.map(([k, , dir], i) => [k, dir * ((m[k] - stats[i][0]) / stats[i][1])])) as Record<string, number> }
}

export function buildQbSeason(logs: Logs, players: Player[], league: League, teams: Map<string, Team>): QbSeason {
  const pmap = new Map(players.map(p => [p.id, p]))
  const rowsOf = (k: string) => { const t = logs[k]; if (!t) return []; return t.rows.map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])) as Record<string, number | string>) }
  const passing = rowsOf('passing'), rushing = rowsOf('rushing'), receiving = rowsOf('receiving')
  const key = (id: unknown, w: unknown) => `${id}|${w}`
  const rushBy = new Map(rushing.map(r => [key(r.id, r.week), r]))
  // team pass attempts and receiving totals per week
  const teamAtt = new Map<string, number>(), teamRec = new Map<string, { drp: number; yds: number; yac: number }>()
  for (const r of passing) teamAtt.set(key(r.team, r.week), (teamAtt.get(key(r.team, r.week)) ?? 0) + Number(r.att || 0))
  for (const r of receiving) { const k = key(r.team, r.week), o = teamRec.get(k) ?? { drp: 0, yds: 0, yac: 0 }; o.drp += Number(r.drp || 0); o.yds += Number(r.yds || 0); o.yac += Number(r.yac || 0); teamRec.set(k, o) }
  const gameOf = (team: string, week: number) => league.games.find(g => g.week === week && (g.home === team || g.away === team))

  const games: QbGame[] = []
  for (const r of passing) {
    const att = Number(r.att || 0), sk = Number(r.sk || 0)
    const p = pmap.get(Number(r.id))
    if (att + sk === 0) continue
    if (p && p.pos !== 'QB' && att < 5) continue                       // trick plays by non-QBs
    const team = String(r.team), week = Number(r.week)
    const share = att / Math.max(1, teamAtt.get(key(team, week)) ?? att)
    const ru = rushBy.get(key(r.id, r.week)), rec = teamRec.get(key(team, week)) ?? { drp: 0, yds: 0, yac: 0 }
    const g = gameOf(team, week), home = g ? g.home === team : null
    const played = g && isPlayed(g)
    const pf = played ? (home ? g!.hs! : g!.as!) : null, pa = played ? (home ? g!.as! : g!.hs!) : null
    const ta = teams.get(team), tb = teams.get(String(r.opp))
    games.push({
      id: Number(r.id), week, team, opp: String(r.opp), gameId: g?.id ?? null,
      att, cmp: Number(r.cmp || 0), yds: Number(r.yds || 0), td: Number(r.td || 0), int: Number(r.int || 0), sk, lng: Number(r.lng || 0),
      ratt: Number(ru?.att || 0), ryds: Number(ru?.yds || 0), rtd: Number(ru?.td || 0), fum: Number(ru?.fum || 0), btk: Number(ru?.btk || 0), x20: Number(ru?.x20 || 0),
      drops: rec.drp * share, air: (rec.yds - rec.yac) * share, yac: rec.yac * share, share,
      home, res: pf === null || pa === null ? null : pf > pa ? 'W' : pf < pa ? 'L' : 'T', pf, pa,
      spreadFor: g?.line ? (home ? g.line.spread : -g.line.spread) : null, gotw: !!g?.gotw, div: !!ta && !!tb && ta.div === tb.div, playoff: week > 18,
      oppAdj: 0, grade: 0,
    })
  }
  // defenses: adjusted yards per play allowed (passing + QB rushing), vs the league
  const lgLine = lineOf(games), lg = metrics(lgLine)
  const byDef = new Map<string, QbGame[]>()
  for (const x of games) (byDef.get(x.opp) ?? byDef.set(x.opp, []).get(x.opp)!).push(x)
  const allowed = new Map([...byDef.entries()].map(([d, gs]) => [d, metrics(lineOf(gs)).ayp - lg.ayp]))
  for (const x of games) x.oppAdj = allowed.get(x.opp) ?? 0

  // per-game grades: against every game with 10+ dropbacks this season
  const gm = games.map(x => metrics(lineOf([x])))
  const refIdx = games.map((x, i) => (x.att + x.sk >= 10 ? i : -1)).filter(i => i >= 0)
  const gBlend = blend(refIdx.map(i => gm[i]), 68, 14)
  games.forEach((x, i) => { x.grade = gBlend.grade(gm[i]) })

  const byQb = new Map<number, QbGame[]>()
  for (const x of games) (byQb.get(x.id) ?? byQb.set(x.id, []).get(x.id)!).push(x)
  const weeks = new Set(games.filter(x => !x.playoff).map(x => x.week)).size
  const minDb = Math.max(20, 10 * weeks)
  const qbs: Qb[] = [...byQb.entries()].map(([id, gs]) => {
    gs.sort((a, b) => a.week - b.week)
    const line = lineOf(gs), m = metrics(line)
    const teamCount = new Map<string, number>(); gs.forEach(x => teamCount.set(x.team, (teamCount.get(x.team) ?? 0) + x.att))
    const team = pmap.get(id)?.team ?? [...teamCount.entries()].sort((a, b) => b[1] - a[1])[0][0]
    return { id, player: pmap.get(id), team, line, m, games: gs, grade: 0, rank: 0, qualified: m.db >= minDb, z: {},
      exp: { cmp: 0, ypa: 0, sack: 0, int: 0, rush: 0 }, oe: { cmp: 0, ypa: 0, sack: 0, int: 0, rush: 0 } }
  })
  // ratings vs reality: fit on everyone with half a qualifier's dropbacks and ratings on file
  const fitPool = qbs.filter(q => q.m.db >= minDb / 2 && q.player?.ratings)
  for (const o of OE) {
    const f = fitLine(fitPool.map(q => ({ x: o.x(q.player!.ratings), y: o.y(q.m), w: q.m.db })))
    for (const q of qbs) { if (!q.player?.ratings) continue; q.exp[o.key] = f(o.x(q.player.ratings)); q.oe[o.key] = o.y(q.m) - q.exp[o.key] }
  }
  const qualified = qbs.filter(q => q.qualified)
  const sBlend = blend(qualified.map(q => q.m), 70, 11)
  for (const q of qbs) { q.grade = sBlend.grade(q.m); q.z = sBlend.z(q.m) }
  qualified.sort((a, b) => b.grade - a.grade).forEach((q, i) => { q.rank = i + 1 })
  const gameMeans = Object.fromEntries(WEIGHTS.map(([k]) => { const v = refIdx.map(i => gm[i][k]); return [k, [mean(v), sd(v)]] })) as Record<string, [number, number]>
  return { qbs, qualified, minDb, league: { anya: lg.anya, ayp: lg.ayp, cmpPct: lg.cmpPct, adjCmp: lg.adjCmp, tdPct: lg.tdPct, intPct: lg.intPct, sackPct: lg.sackPct }, allowed, gameMeans }
}

/** Grade a subset of a passer's games (a split) on the season scale. */
export function splitGrader(S: QbSeason) {
  const b = blend(S.qualified.map(q => q.m), 70, 11)
  return (games: QbGame[]) => (games.length ? { grade: b.grade(metrics(lineOf(games))), n: games.length, m: metrics(lineOf(games)) } : null)
}

/** Rank of v among values (dir 1 = bigger is better). */
export function rankAmong(vals: number[], v: number, dir: 1 | -1 = 1) {
  return 1 + vals.filter(x => dir * x > dir * v).length
}
export function pctileAmong(vals: number[], v: number, dir: 1 | -1 = 1) {
  if (vals.length < 2) return 0.5
  const below = vals.filter(x => dir * x < dir * v).length, ties = vals.filter(x => x === v).length - 1
  return (below + ties / 2) / (vals.length - 1)
}

export type GradeTier = { cls: string; label: string }
export function tierOf(g: number): GradeTier {
  if (g >= 90) return { cls: 'qg-elite', label: 'Elite' }
  if (g >= 80) return { cls: 'qg-high', label: 'High quality' }
  if (g >= 70) return { cls: 'qg-good', label: 'Above average' }
  if (g >= 60) return { cls: 'qg-avg', label: 'Average' }
  return { cls: 'qg-low', label: 'Below average' }
}

/** Earlier seasons from careers.json: season totals only (no sacks, drops or schedule), same blend on what's there. */
export type HistSeason = { year: number; team: string; grade: number; rank: number; n: number; ayA: number; lgAyA: number; att: number }
export function careerGrades(careers: Table | undefined, uid: string | null | undefined, pid: number, name: string): HistSeason[] {
  if (!careers) return []
  const ci = Object.fromEntries(careers.cols.map((c, i) => [c, i]))
  const rows = careers.rows.filter(r => r[ci.position] === 'QB' && Number(r[ci.pass_att] || 0) > 0)
  // one league-season at a time (two Maddens can share a calendar year)
  const byYear = new Map<string, typeof rows>()
  for (const r of rows) { const y = `${r[ci.madden] ?? ''}|${r[ci.year]}`; (byYear.get(y) ?? byYear.set(y, []).get(y)!).push(r) }
  // him: by permanent id (EA reuses rosterIds; names repeat too). Rows without one fall back to rosterId, then name.
  const isMe = (r: (typeof rows)[number]) => uid && ci.uid !== undefined && r[ci.uid] != null ? r[ci.uid] === uid : null
  const out: HistSeason[] = []
  for (const [key, rs] of byYear) {
    const year = Number(key.split('|')[1])
    const v = (r: (typeof rs)[number], k: string) => Number(r[ci[k]] || 0)
    const m = (r: (typeof rs)[number]) => {
      const att = v(r, 'pass_att'), g = Math.max(1, v(r, 'games')), plays = att + v(r, 'rush_att')
      return { ayp: plays ? (v(r, 'pass_yds') + 20 * v(r, 'pass_td') - 45 * v(r, 'pass_int') + v(r, 'rush_yds') + 20 * v(r, 'rush_td') - 45 * v(r, 'fumbles')) / plays : 0,
        cmp: att ? v(r, 'pass_comp') / att : 0, td: att ? v(r, 'pass_td') / att : 0, int: att ? v(r, 'pass_int') / att : 0,
        rush: (v(r, 'rush_yds') + 20 * v(r, 'rush_td') - 45 * v(r, 'fumbles')) / g, ayA: att ? (v(r, 'pass_yds') + 20 * v(r, 'pass_td') - 45 * v(r, 'pass_int')) / att : 0, att }
    }
    const maxAtt = Math.max(...rs.map(r => v(r, 'pass_att')))
    const q = rs.filter(r => v(r, 'pass_att') >= Math.min(200, maxAtt * 0.4))
    const me = rs.some(r => isMe(r) !== null) ? rs.find(r => isMe(r) === true)
      : rs.find(r => Number(r[ci.rosterId]) === pid) ?? rs.find(r => r[ci.name] === name)
    if (!me || q.length < 4) continue
    const ms = q.map(m), W: [keyof ReturnType<typeof m>, number, number][] = [['ayp', 0.5, 1], ['cmp', 0.18, 1], ['int', 0.14, -1], ['td', 0.1, 1], ['rush', 0.08, 1]]
    const st = W.map(([k]) => { const xs = ms.map(x => x[k]); return [mean(xs), sd(xs)] })
    const raw = (x: ReturnType<typeof m>) => W.reduce((a, [k, w, d], i) => a + w * d * ((x[k] - st[i][0]) / st[i][1]), 0)
    const rr = ms.map(raw), rm = mean(rr), rsd = sd(rr)
    const mm = m(me), grade = Math.max(0, Math.min(99.9, 70 + 11 * ((raw(mm) - rm) / rsd)))
    const lgAtt = rs.reduce((a, r) => a + v(r, 'pass_att'), 0)
    const lgAyA = (rs.reduce((a, r) => a + v(r, 'pass_yds') + 20 * v(r, 'pass_td') - 45 * v(r, 'pass_int'), 0)) / Math.max(1, lgAtt)
    out.push({ year, team: String(me[ci.team]), grade, rank: q.includes(me) ? 1 + rr.filter(x => x > raw(mm)).length : 0, n: q.length, ayA: mm.ayA, lgAyA, att: mm.att })
  }
  return out.sort((a, b) => a.year - b.year)
}
