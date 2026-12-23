import type { Kind, Player, Stats, Table } from './data'
import { A, qualifier, type AdvCtx } from './advanced'

export type Row = Record<string, number | string | null>
export type Line = Partial<Record<Kind, Row>>

export function byPlayer(t: Table | undefined): Map<number, Row> {
  const m = new Map<number, Row>()
  if (!t) return m
  for (const r of t.rows) m.set(r[0] as number, Object.fromEntries(t.cols.map((c, i) => [c, r[i]])))
  return m
}

/** Every player's season line across stat kinds. */
export function seasonLines(stats: Stats | null): Map<number, Line> {
  const out = new Map<number, Line>()
  if (!stats) return out
  for (const kind of Object.keys(stats) as Kind[]) {
    for (const [id, row] of byPlayer(stats[kind])) {
      if (!out.has(id)) out.set(id, {})
      out.get(id)![kind] = row
    }
  }
  return out
}

export const v = (r: Row | undefined, k: string) => (r ? Number(r[k] ?? 0) : 0)

export function passerRating(r: Row | undefined) {
  const att = v(r, 'att')
  if (!att) return 0
  const clamp = (x: number) => Math.max(0, Math.min(2.375, x))
  const a = clamp((v(r, 'cmp') / att - 0.3) * 5), b = clamp((v(r, 'yds') / att - 3) * 0.25)
  const c = clamp((v(r, 'td') / att) * 20), d = clamp(2.375 - (v(r, 'int') / att) * 25)
  return ((a + b + c + d) / 6) * 100
}

export type Cat = {
  key: string; label: string; short: string; get: (l: Line, c?: AdvCtx) => number; fmt?: (x: number) => string
  qualify?: (l: Line) => boolean; asc?: boolean; group?: string
  /** a rate stat: only players with 20% of the leader's volume of this kind count */
  rate?: Kind; term?: string; needsCtx?: boolean
  /** only these positions (the boards rank backs only for the rushing rates) */
  pos?: string[]
  /** breaks ties in a board (higher first): the sacks-allowed rate has many players at 0 */
  tie?: (l: Line) => number
}
const BACKS = ['HB', 'FB']
const f1 = (x: number) => x.toFixed(1)
const pc = (x: number) => `${x.toFixed(1)}%`

const g = (kind: Kind, col: string) => (l: Line) => v(l[kind], col)

export const CATS: Cat[] = [
  { key: 'passYds', label: 'Passing yards', short: 'Pass Yds', get: g('passing', 'yds'), group: 'Passing' },
  { key: 'passTD', label: 'Passing TDs', short: 'Pass TD', get: g('passing', 'td'), group: 'Passing' },
  { key: 'rating', label: 'Passer rating', short: 'Rating', get: l => passerRating(l.passing), fmt: x => x.toFixed(1),
    qualify: l => v(l.passing, 'att') >= 14 * Math.max(1, v(l.passing, 'g')) * 0.85 && v(l.passing, 'att') >= 50, group: 'Passing' },
  { key: 'rushYds', label: 'Rushing yards', short: 'Rush Yds', get: g('rushing', 'yds'), group: 'Rushing' },
  { key: 'rushTD', label: 'Rushing TDs', short: 'Rush TD', get: g('rushing', 'td'), group: 'Rushing' },
  { key: 'ypc', label: 'Yards per carry', short: 'YPC', get: l => (v(l.rushing, 'att') ? v(l.rushing, 'yds') / v(l.rushing, 'att') : 0),
    fmt: x => x.toFixed(1), qualify: l => v(l.rushing, 'att') >= 6 * Math.max(1, v(l.rushing, 'g')) && v(l.rushing, 'att') >= 40, pos: BACKS, group: 'Rushing' },
  { key: 'recYds', label: 'Receiving yards', short: 'Rec Yds', get: g('receiving', 'yds'), group: 'Receiving' },
  { key: 'rec', label: 'Receptions', short: 'Rec', get: g('receiving', 'rec'), group: 'Receiving' },
  { key: 'recTD', label: 'Receiving TDs', short: 'Rec TD', get: g('receiving', 'td'), group: 'Receiving' },
  { key: 'scrim', label: 'Scrimmage yards', short: 'Scrim Yds', get: l => v(l.rushing, 'yds') + v(l.receiving, 'yds'), group: 'Total' },
  { key: 'tds', label: 'Total TDs', short: 'TDs', get: l => v(l.rushing, 'td') + v(l.receiving, 'td'), group: 'Total' },
  { key: 'sacks', label: 'Sacks', short: 'Sacks', get: g('defense', 'sk'), fmt: x => (Number.isInteger(x) ? String(x) : x.toFixed(1)), group: 'Defense' },
  { key: 'ints', label: 'Interceptions', short: 'INT', get: g('defense', 'int'), group: 'Defense' },
  { key: 'tkl', label: 'Tackles', short: 'Tackles', get: g('defense', 'tkl'), group: 'Defense' },
  { key: 'pd', label: 'Passes defended', short: 'PD', get: g('defense', 'pd'), group: 'Defense' },
  { key: 'ff', label: 'Forced fumbles', short: 'FF', get: g('defense', 'ff'), group: 'Defense' },
  { key: 'takeaways', label: 'Takeaways', short: 'Takeaways', get: l => v(l.defense, 'int') + v(l.defense, 'fr'), group: 'Defense' },
  // tackles for loss are hand-collected from the game's leaderboard: players it doesn't list are unknown, not zero
  { key: 'tfl', label: 'Tackles for loss', short: 'TFL', get: g('defense', 'tfl'), group: 'Defense' },
  { key: 'fgm', label: 'Field goals made', short: 'FGM', get: g('kicking', 'fgm'), group: 'Kicking' },
  { key: 'fgLong', label: 'Longest field goal', short: 'FG Long', get: g('kicking', 'lng'), group: 'Kicking' },
  // advanced (the boards' numbers): rate stats need 20% of the leader's volume
  { key: 'ypa', label: 'Yards per attempt', short: 'Y/A', get: A.ypa, fmt: f1, rate: 'passing', group: 'Passing' },
  { key: 'aya', label: 'Adjusted yards per attempt', short: 'AY/A', get: A.aya, fmt: f1, rate: 'passing', group: 'Passing', term: 'aya' },
  { key: 'tdPct', label: 'Touchdown rate', short: 'TD %', get: A.tdPct, fmt: pc, rate: 'passing', group: 'Passing' },
  { key: 'intPct', label: 'Lowest interception rate', short: 'INT %', get: A.intPct, fmt: pc, rate: 'passing', asc: true, group: 'Passing' },
  { key: 'sackPct', label: 'Sack magnets', short: 'Sack %', get: A.sackPct, fmt: pc, rate: 'passing', group: 'Passing', term: 'sackPct' },
  { key: 'airYds', label: 'Air yards', short: 'Air Yds', get: (l, c) => (c ? A.airYds(l, c) : 0), group: 'Passing', term: 'airYds', needsCtx: true },
  { key: 'airAtt', label: 'Deepest passers (air yds / att)', short: 'Air/Att', get: (l, c) => (c ? A.airPerAtt(l, c) : 0), fmt: f1, rate: 'passing', group: 'Passing', term: 'airYds', needsCtx: true },
  { key: 'yacAtt', label: 'Yards after contact / carry', short: 'YAC/A', get: A.yacPerAtt, fmt: f1, rate: 'rushing', pos: BACKS, group: 'Rushing', term: 'yacRush' },
  { key: 'btk', label: 'Broken tackles', short: 'BTK', get: g('rushing', 'btk'), group: 'Rushing' },
  { key: 'big100', label: '20+ yard runs per 100 carries', short: '20+/100', get: A.bigPer100, fmt: f1, rate: 'rushing', pos: BACKS, group: 'Rushing' },
  { key: 'x20', label: '20+ yard runs', short: '20+', get: g('rushing', 'x20'), group: 'Rushing' },
  { key: 'fum100', label: 'Sure hands (fumbles / 100 touches)', short: 'Fum/100', get: A.fumPer100, fmt: x => x.toFixed(2), rate: 'rushing', asc: true, pos: BACKS, group: 'Rushing' },
  { key: 'ypr', label: 'Yards per catch', short: 'Y/R', get: A.ypr, fmt: f1, rate: 'receiving', group: 'Receiving' },
  { key: 'catchPct', label: 'Catch rate', short: 'Catch %', get: A.catchPct, fmt: pc, rate: 'receiving', group: 'Receiving', term: 'targets' },
  { key: 'yacRec', label: 'YAC monsters (YAC / catch)', short: 'YAC/R', get: A.yacPerRec, fmt: f1, rate: 'receiving', group: 'Receiving' },
  { key: 'recYac', label: 'Yards after the catch', short: 'YAC', get: g('receiving', 'yac'), group: 'Receiving' },
  { key: 'dropPct', label: 'Stone hands (drop rate)', short: 'Drop %', get: A.dropPct, fmt: pc, rate: 'receiving', group: 'Receiving' },
  { key: 'teamShare', label: 'One-man offense (share of team yards)', short: 'Team %', get: (l, c) => (c ? A.teamShare(l, c) : 0), fmt: pc, group: 'Total', term: 'teamShare', needsCtx: true },
  { key: 'tdLuck', label: 'TDs over expected', short: 'TD vs exp', get: (l, c) => (c ? A.tdLuck(l, c) : 0), fmt: x => (x > 0 ? '+' : '') + x.toFixed(1), group: 'Total', term: 'tdLuck', needsCtx: true },
  { key: 'tdUnlucky', label: 'Due for more TDs', short: 'TD vs exp', get: (l, c) => (c ? A.tdLuck(l, c) : 0), fmt: x => x.toFixed(1), asc: true, group: 'Total', term: 'tdLuck', needsCtx: true },
  { key: 'ppr', label: 'Fantasy points (PPR)', short: 'PPR', get: A.ppr, fmt: f1, group: 'Total', term: 'ppr' },
  { key: 'pprG', label: 'PPR per game', short: 'PPR/G', get: A.pprPerG, fmt: f1, group: 'Total', term: 'ppr', qualify: l => A.games(l) >= 3 && A.ppr(l) >= 30 },
  { key: 'splash', label: 'Splash plays', short: 'Splash', get: A.splash, fmt: x => (Number.isInteger(x) ? String(x) : x.toFixed(1)), group: 'Defense', term: 'splash' },
  { key: 'ball', label: 'Ball skills (INT + PD)', short: 'INT+PD', get: A.ballSkills, group: 'Defense' },
  { key: 'fgPct', label: 'Field goal %', short: 'FG %', get: A.fgPct, fmt: pc, rate: 'kicking', group: 'Kicking' },
  { key: 'f50m', label: '50+ yard makes', short: '50+', get: g('kicking', 'f50m'), group: 'Kicking' },
  { key: 'tbPct', label: 'Touchback rate', short: 'TB %', get: A.tbPct, fmt: pc, rate: 'kicking', group: 'Kicking' },
  // blocking (hand-collected, data/manual/): offensive line sacks allowed and snaps
  { key: 'sa100', label: 'Fewest sacks allowed per 100 downs', short: 'Sacks/100', get: A.saPer100, fmt: x => x.toFixed(2), asc: true, group: 'Blocking',
    qualify: l => v(l.blocking, 'dp') >= 300, tie: l => v(l.blocking, 'dp') },
  { key: 'dp', label: 'Downs played', short: 'Downs', get: g('blocking', 'dp'), group: 'Blocking' },
  { key: 'saMost', label: 'Most sacks allowed', short: 'Sacks allowed', get: g('blocking', 'sa'), group: 'Blocking' },
  { key: 'puntNet', label: 'Net punting average', short: 'Net', get: A.puntNet, fmt: f1, rate: 'punting', group: 'Punting' },
  { key: 'puntAvg', label: 'Gross punting average', short: 'Avg', get: A.puntAvg, fmt: f1, rate: 'punting', group: 'Punting' },
  { key: 'in20', label: 'Inside the 20 rate', short: 'In 20 %', get: A.in20Pct, fmt: pc, rate: 'punting', group: 'Punting' },
]

export const CAT = Object.fromEntries(CATS.map(c => [c.key, c]))

export function leaders(lines: Map<number, Line>, players: Map<number, Player>, cat: Cat, n = 5, filter?: (p: Player | undefined, id: number) => boolean, ctx?: AdvCtx) {
  const out: { id: number; value: number; player: Player | undefined; line: Line }[] = []
  const ok = cat.rate ? qualifier(lines, cat.rate) : null
  for (const [id, l] of lines) {
    if (cat.qualify && !cat.qualify(l)) continue
    if (ok && !ok(l)) continue
    const p = players.get(id)
    if (filter && !filter(p, id)) continue
    if (cat.pos && !cat.pos.includes(p?.pos ?? '')) continue
    const value = cat.get(l, ctx)
    if (!value && !cat.asc) continue
    if (cat.asc && cat.key === 'tdUnlucky' && value >= 0) continue
    out.push({ id, value, player: p, line: l })
  }
  out.sort((a, b) => (cat.asc ? a.value - b.value : b.value - a.value) || (cat.tie ? cat.tie(b.line) - cat.tie(a.line) : 0))
  return out.slice(0, n)
}

export function fmtCat(cat: Cat, x: number) {
  return cat.fmt ? cat.fmt(x) : Math.round(x).toLocaleString('en-US')
}

/** A short stat line for a player, by position. */
export function statLine(p: Player | undefined, l: Line | undefined): string {
  if (!l) return 'No stats yet'
  const pos = p?.group ?? ''
  const parts: string[] = []
  const P = l.passing, R = l.rushing, C = l.receiving, D = l.defense, K = l.kicking
  if (pos === 'QB' || (P && v(P, 'att') > 20)) {
    parts.push(`${v(P, 'yds').toLocaleString()} yds`, `${v(P, 'td')} TD`, `${v(P, 'int')} INT`, `${passerRating(P).toFixed(1)} rtg`)
    if (v(R, 'yds') > 150) parts.push(`${v(R, 'yds')} rush`)
  } else if (pos === 'HB') {
    parts.push(`${v(R, 'yds').toLocaleString()} rush yds`, `${v(R, 'td')} TD`)
    if (v(C, 'yds') > 50) parts.push(`${v(C, 'rec')} rec`, `${v(C, 'yds')} rec yds`)
  } else if (pos === 'WR' || pos === 'TE') {
    parts.push(`${v(C, 'rec')} rec`, `${v(C, 'yds').toLocaleString()} yds`, `${v(C, 'td')} TD`)
  } else if (pos === 'K') {
    parts.push(`${v(K, 'fgm')}/${v(K, 'fga')} FG`, `long ${v(K, 'lng')}`)
  } else if (D) {
    if (v(D, 'tkl')) parts.push(`${v(D, 'tkl')} tkl`)
    if (v(D, 'sk')) parts.push(`${v(D, 'sk')} sk`)
    if (v(D, 'int')) parts.push(`${v(D, 'int')} INT`)
    if (v(D, 'pd')) parts.push(`${v(D, 'pd')} PD`)
    if (v(D, 'ff')) parts.push(`${v(D, 'ff')} FF`)
    if (v(D, 'td')) parts.push(`${v(D, 'td')} TD`)
  }
  return parts.join(' · ') || 'No stats yet'
}

export const KIND_LABEL: Record<Kind, string> = {
  passing: 'Passing', rushing: 'Rushing', receiving: 'Receiving', defense: 'Defense', kicking: 'Kicking', punting: 'Punting', blocking: 'Blocking',
}
export const COL_LABEL: Record<string, string> = {
  g: 'G', att: 'Att', cmp: 'Cmp', yds: 'Yds', td: 'TD', int: 'Int', sk: 'Sk', lng: 'Long', fum: 'Fum', btk: 'BTK',
  yac: 'YAC', x20: '20+', rec: 'Rec', drp: 'Drops', tkl: 'Tkl', pd: 'PD', ff: 'FF', fr: 'FR', sfty: 'Sfty', iry: 'Int Yds',
  ca: 'Catches allowed', fgm: 'FGM', fga: 'FGA', f50m: '50+ M', f50a: '50+ A', xpm: 'XPM', xpa: 'XPA', ktb: 'KO TB',
  pnt: 'Punts', net: 'Net', i20: 'In 20', tb: 'TB', tgt: 'Tgt', koa: 'KO',
  tfl: 'TFL', dp: 'Downs', sa: 'Sacks allowed', ybc: 'Team YBC/carry',
}
/** hover text for a column header */
export const COL_TITLE: Record<string, string> = {
  tfl: 'Tackles for loss (hand-collected leaderboard: players it doesn’t list show —)',
  dp: 'Downs played', sa: 'Sacks allowed (lower is better)', ybc: 'Team rushing yards before contact per carry',
}
/** columns where less is better: the first click sorts the smallest to the top */
export const LOWER_BETTER = new Set(['sa'])
/** decimals for a column that isn't a count */
export const COL_DIGITS: Record<string, number> = { ybc: 2 }
