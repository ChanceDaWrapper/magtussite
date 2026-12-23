import type { Kind, Stats } from './data'
import { byPlayer, passerRating, v, type Line, type Row } from './stats'

// The advanced stats the Discord boards use (graphics/qb_boards.py, rb_boards.py, receiver_boards.py,
// defense_boards.py), worked out from the season totals. Same formulas and the same qualifying rule:
// rate stats need 20% of the leader's volume (core/graphs.py MIN_ATTEMPT_SHARE).
export const MIN_SHARE = 0.2

export type TeamTotals = { recYds: number; recYac: number; scrim: number }
export type AdvCtx = { teams: Map<string, TeamTotals>; rushTdRate: number; recTdRate: number; lines: Map<number, Line> }

export function advCtx(stats: Stats | null, lines: Map<number, Line>): AdvCtx {
  const teams = new Map<string, TeamTotals>()
  const t = (name: string) => { if (!teams.has(name)) teams.set(name, { recYds: 0, recYac: 0, scrim: 0 }); return teams.get(name)! }
  let rushTd = 0, rushYds = 0, recTd = 0, recYds = 0
  for (const r of byPlayer(stats?.receiving).values()) {
    const x = t(String(r.team)); x.recYds += v(r, 'yds'); x.recYac += v(r, 'yac'); x.scrim += v(r, 'yds')
    recTd += v(r, 'td'); recYds += v(r, 'yds')
  }
  for (const r of byPlayer(stats?.rushing).values()) {
    t(String(r.team)).scrim += v(r, 'yds'); rushTd += v(r, 'td'); rushYds += v(r, 'yds')
  }
  return { teams, rushTdRate: rushTd / Math.max(rushYds, 1), recTdRate: recTd / Math.max(recYds, 1), lines }
}

const div = (a: number, b: number) => (b ? a / b : 0)

// ---------- PLAYER MEASURES (from a whole season line) ----------
export const A = {
  cmpPct: (l: Line) => 100 * div(v(l.passing, 'cmp'), v(l.passing, 'att')),
  ypa: (l: Line) => div(v(l.passing, 'yds'), v(l.passing, 'att')),
  aya: (l: Line) => div(v(l.passing, 'yds') + 20 * v(l.passing, 'td') - 45 * v(l.passing, 'int'), v(l.passing, 'att')),
  tdPct: (l: Line) => 100 * div(v(l.passing, 'td'), v(l.passing, 'att')),
  intPct: (l: Line) => 100 * div(v(l.passing, 'int'), v(l.passing, 'att')),
  tdInt: (l: Line) => div(v(l.passing, 'td'), Math.max(1, v(l.passing, 'int'))),
  sackPct: (l: Line) => 100 * div(v(l.passing, 'sk'), v(l.passing, 'att') + v(l.passing, 'sk')),
  rating: (l: Line) => passerRating(l.passing),
  /** Pass yards minus his team's receiving YAC rate (graphs.air_yards) */
  airYds: (l: Line, c: AdvCtx) => {
    const t = c.teams.get(String(l.passing?.team ?? '')); const yacShare = t ? div(t.recYac, t.recYds) : 0
    return v(l.passing, 'yds') * (1 - yacShare)
  },
  airPerAtt: (l: Line, c: AdvCtx) => div(A.airYds(l, c), v(l.passing, 'att')),
  ypc: (l: Line) => div(v(l.rushing, 'yds'), v(l.rushing, 'att')),
  yacPerAtt: (l: Line) => div(v(l.rushing, 'yac'), v(l.rushing, 'att')),
  ybcPerAtt: (l: Line) => div(v(l.rushing, 'yds') - v(l.rushing, 'yac'), v(l.rushing, 'att')),
  btkPer100: (l: Line) => 100 * div(v(l.rushing, 'btk'), v(l.rushing, 'att')),
  bigPer100: (l: Line) => 100 * div(v(l.rushing, 'x20'), v(l.rushing, 'att')),
  carPerG: (l: Line) => div(v(l.rushing, 'att'), v(l.rushing, 'g')),
  touches: (l: Line) => v(l.rushing, 'att') + v(l.receiving, 'rec'),
  fumPer100: (l: Line) => 100 * div(v(l.rushing, 'fum'), A.touches(l)),
  ypr: (l: Line) => div(v(l.receiving, 'yds'), v(l.receiving, 'rec')),
  catchPct: (l: Line) => 100 * div(v(l.receiving, 'rec'), v(l.receiving, 'tgt')),
  ypt: (l: Line) => div(v(l.receiving, 'yds'), v(l.receiving, 'tgt')),
  yacPerRec: (l: Line) => div(v(l.receiving, 'yac'), v(l.receiving, 'rec')),
  yacShare: (l: Line) => 100 * div(v(l.receiving, 'yac'), v(l.receiving, 'yds')),
  dropPct: (l: Line) => 100 * div(v(l.receiving, 'drp'), v(l.receiving, 'rec') + v(l.receiving, 'drp')),
  scrim: (l: Line) => v(l.rushing, 'yds') + v(l.receiving, 'yds'),
  tds: (l: Line) => v(l.rushing, 'td') + v(l.receiving, 'td'),
  /** Share of his team's scrimmage yards (one-man offense) */
  teamShare: (l: Line, c: AdvCtx) => {
    const team = String(l.receiving?.team ?? l.rushing?.team ?? '')
    return 100 * div(A.scrim(l), c.teams.get(team)?.scrim ?? 0)
  },
  expTds: (l: Line, c: AdvCtx) => v(l.rushing, 'yds') * c.rushTdRate + v(l.receiving, 'yds') * c.recTdRate,
  /** Touchdowns over what his yards usually produce (td_luck) */
  tdLuck: (l: Line, c: AdvCtx) => A.tds(l) - A.expTds(l, c),
  ppr: (l: Line) => 0.04 * v(l.passing, 'yds') + 4 * v(l.passing, 'td') - 2 * v(l.passing, 'int')
    + 0.1 * (v(l.rushing, 'yds') + v(l.receiving, 'yds')) + 6 * A.tds(l) + v(l.receiving, 'rec') - 2 * v(l.rushing, 'fum'),
  games: (l: Line) => Math.max(v(l.passing, 'g'), v(l.rushing, 'g'), v(l.receiving, 'g'), v(l.defense, 'g'), 0),
  pprPerG: (l: Line) => div(A.ppr(l), Math.max(1, A.games(l))),
  /** Share of his PPR points that came from touchdowns (td_dependency) */
  tdDependency: (l: Line) => 100 * div(6 * A.tds(l) + 4 * v(l.passing, 'td'), A.ppr(l)),
  takeaways: (l: Line) => v(l.defense, 'int') + v(l.defense, 'fr'),
  splash: (l: Line) => v(l.defense, 'sk') + v(l.defense, 'int') + v(l.defense, 'ff') + v(l.defense, 'fr') + v(l.defense, 'td'),
  ballSkills: (l: Line) => v(l.defense, 'int') + v(l.defense, 'pd'),
  fgPct: (l: Line) => 100 * div(v(l.kicking, 'fgm'), v(l.kicking, 'fga')),
  fg50Pct: (l: Line) => 100 * div(v(l.kicking, 'f50m'), v(l.kicking, 'f50a')),
  xpPct: (l: Line) => 100 * div(v(l.kicking, 'xpm'), v(l.kicking, 'xpa')),
  tbPct: (l: Line) => 100 * div(v(l.kicking, 'ktb'), v(l.kicking, 'koa')),
  puntAvg: (l: Line) => div(v(l.punting, 'yds'), v(l.punting, 'pnt')),
  puntNet: (l: Line) => div(v(l.punting, 'net'), v(l.punting, 'pnt')),
  in20Pct: (l: Line) => 100 * div(v(l.punting, 'i20'), v(l.punting, 'pnt')),
  saPer100: (l: Line) => 100 * div(v(l.blocking, 'sa'), v(l.blocking, 'dp')),
  downsPerG: (l: Line) => div(v(l.blocking, 'dp'), v(l.blocking, 'g')),
}

/** How much of a kind a player has (for the 20%-of-the-leader rule). */
export const VOLUME: Record<Kind, (l: Line) => number> = {
  passing: l => v(l.passing, 'att'), rushing: l => v(l.rushing, 'att'), receiving: l => v(l.receiving, 'tgt') || v(l.receiving, 'rec'),
  defense: l => v(l.defense, 'g'), kicking: l => v(l.kicking, 'fga'), punting: l => v(l.punting, 'pnt'),
  blocking: l => v(l.blocking, 'dp'),
}

export function qualifier(lines: Map<number, Line>, kind: Kind) {
  let max = 0
  for (const l of lines.values()) max = Math.max(max, VOLUME[kind](l))
  return (l: Line) => VOLUME[kind](l) >= max * MIN_SHARE && VOLUME[kind](l) > 0
}

// ---------- STAT EXPLORER COLUMNS ----------
export type Derived = { key: string; label: string; get: (r: Row, l: Line, c: AdvCtx) => number; digits: number; term?: string; title?: string; asc?: boolean }
export const DERIVED: Record<Kind, Derived[]> = {
  passing: [
    { key: 'pct', label: 'Cmp %', get: (_r, l) => A.cmpPct(l), digits: 1 },
    { key: 'ypa', label: 'Y/A', get: (_r, l) => A.ypa(l), digits: 1 },
    { key: 'aya', label: 'AY/A', get: (_r, l) => A.aya(l), digits: 1, term: 'aya' },
    { key: 'tdp', label: 'TD %', get: (_r, l) => A.tdPct(l), digits: 1 },
    { key: 'intp', label: 'INT %', get: (_r, l) => A.intPct(l), digits: 1 },
    { key: 'tdint', label: 'TD:INT', get: (_r, l) => A.tdInt(l), digits: 1 },
    { key: 'skp', label: 'Sack %', get: (_r, l) => A.sackPct(l), digits: 1, term: 'sackPct' },
    { key: 'air', label: 'Air yds', get: (_r, l, c) => A.airYds(l, c), digits: 0, term: 'airYds' },
    { key: 'aira', label: 'Air/Att', get: (_r, l, c) => A.airPerAtt(l, c), digits: 1, term: 'airYds' },
    { key: 'rtg', label: 'Rating', get: (_r, l) => A.rating(l), digits: 1 },
  ],
  rushing: [
    { key: 'ypc', label: 'Y/C', get: (_r, l) => A.ypc(l), digits: 1 },
    { key: 'ybc', label: 'YBC/A', get: (_r, l) => A.ybcPerAtt(l), digits: 1, term: 'ybc' },
    { key: 'yaca', label: 'YAC/A', get: (_r, l) => A.yacPerAtt(l), digits: 1, term: 'yacRush' },
    { key: 'btk100', label: 'BTK/100', get: (_r, l) => A.btkPer100(l), digits: 1, title: 'Broken tackles per 100 carries' },
    { key: 'big100', label: '20+/100', get: (_r, l) => A.bigPer100(l), digits: 1, title: '20+ yard runs per 100 carries' },
    { key: 'fum100', label: 'Fum/100', get: (_r, l) => A.fumPer100(l), digits: 2, title: 'Fumbles per 100 touches (carries + catches)' },
    { key: 'cpg', label: 'Car/G', get: (_r, l) => A.carPerG(l), digits: 1 },
  ],
  receiving: [
    { key: 'cpct', label: 'Catch %', get: (_r, l) => A.catchPct(l), digits: 1, term: 'targets' },
    { key: 'ypt', label: 'Y/Tgt', get: (_r, l) => A.ypt(l), digits: 1, term: 'targets' },
    { key: 'ypr', label: 'Y/R', get: (_r, l) => A.ypr(l), digits: 1 },
    { key: 'yacr', label: 'YAC/R', get: (_r, l) => A.yacPerRec(l), digits: 1 },
    { key: 'yacs', label: 'YAC %', get: (_r, l) => A.yacShare(l), digits: 0, title: 'Share of his receiving yards he made after the catch' },
    { key: 'drpp', label: 'Drop %', get: (_r, l) => A.dropPct(l), digits: 1, title: 'Drops / (catches + drops)' },
    { key: 'share', label: 'Team %', get: (_r, l, c) => A.teamShare(l, c), digits: 1, term: 'teamShare' },
    { key: 'tdx', label: 'TD vs exp', get: (_r, l, c) => A.tdLuck(l, c), digits: 1, term: 'tdLuck' },
    { key: 'ppr', label: 'PPR', get: (_r, l) => A.ppr(l), digits: 1, term: 'ppr' },
  ],
  defense: [
    { key: 'take', label: 'Takeaways', get: (_r, l) => A.takeaways(l), digits: 0 },
    { key: 'splash', label: 'Splash', get: (_r, l) => A.splash(l), digits: 1, term: 'splash' },
    { key: 'ball', label: 'INT + PD', get: (_r, l) => A.ballSkills(l), digits: 0 },
    { key: 'tpg', label: 'Tkl/G', get: (r) => div(v(r, 'tkl'), v(r, 'g')), digits: 1 },
  ],
  kicking: [
    { key: 'fgp', label: 'FG %', get: (_r, l) => A.fgPct(l), digits: 1 },
    { key: 'f50p', label: '50+ %', get: (_r, l) => A.fg50Pct(l), digits: 1 },
    { key: 'xpp', label: 'XP %', get: (_r, l) => A.xpPct(l), digits: 1 },
    { key: 'tbp', label: 'TB %', get: (_r, l) => A.tbPct(l), digits: 1, title: 'Kickoffs for a touchback' },
  ],
  punting: [
    { key: 'avg', label: 'Avg', get: (_r, l) => A.puntAvg(l), digits: 1 },
    { key: 'netavg', label: 'Net avg', get: (_r, l) => A.puntNet(l), digits: 1 },
    { key: 'i20p', label: 'In 20 %', get: (_r, l) => A.in20Pct(l), digits: 1 },
  ],
  blocking: [
    { key: 'sa100', label: 'Sacks/100', get: (_r, l) => A.saPer100(l), digits: 2, asc: true, title: 'Sacks allowed per 100 downs played (lower is better)' },
    { key: 'dpg', label: 'Downs/G', get: (_r, l) => A.downsPerG(l), digits: 1 },
  ],
}
