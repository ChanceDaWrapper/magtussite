import type { Kind, Player, Stats, Table } from './data'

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
  key: string; label: string; short: string; get: (l: Line) => number; fmt?: (x: number) => string
  qualify?: (l: Line) => boolean; asc?: boolean; group?: string
}

const g = (kind: Kind, col: string) => (l: Line) => v(l[kind], col)

export const CATS: Cat[] = [
  { key: 'passYds', label: 'Passing yards', short: 'Pass Yds', get: g('passing', 'yds'), group: 'Passing' },
  { key: 'passTD', label: 'Passing TDs', short: 'Pass TD', get: g('passing', 'td'), group: 'Passing' },
  { key: 'rating', label: 'Passer rating', short: 'Rating', get: l => passerRating(l.passing), fmt: x => x.toFixed(1),
    qualify: l => v(l.passing, 'att') >= 14 * Math.max(1, v(l.passing, 'g')) * 0.85 && v(l.passing, 'att') >= 50, group: 'Passing' },
  { key: 'rushYds', label: 'Rushing yards', short: 'Rush Yds', get: g('rushing', 'yds'), group: 'Rushing' },
  { key: 'rushTD', label: 'Rushing TDs', short: 'Rush TD', get: g('rushing', 'td'), group: 'Rushing' },
  { key: 'ypc', label: 'Yards per carry', short: 'YPC', get: l => (v(l.rushing, 'att') ? v(l.rushing, 'yds') / v(l.rushing, 'att') : 0),
    fmt: x => x.toFixed(1), qualify: l => v(l.rushing, 'att') >= 6 * Math.max(1, v(l.rushing, 'g')) && v(l.rushing, 'att') >= 40, group: 'Rushing' },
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
  { key: 'fgm', label: 'Field goals made', short: 'FGM', get: g('kicking', 'fgm'), group: 'Kicking' },
  { key: 'fgLong', label: 'Longest field goal', short: 'FG Long', get: g('kicking', 'lng'), group: 'Kicking' },
]

export const CAT = Object.fromEntries(CATS.map(c => [c.key, c]))

export function leaders(lines: Map<number, Line>, players: Map<number, Player>, cat: Cat, n = 5, filter?: (p: Player | undefined, id: number) => boolean) {
  const out: { id: number; value: number; player: Player | undefined; line: Line }[] = []
  for (const [id, l] of lines) {
    if (cat.qualify && !cat.qualify(l)) continue
    const p = players.get(id)
    if (filter && !filter(p, id)) continue
    const value = cat.get(l)
    if (!value) continue
    out.push({ id, value, player: p, line: l })
  }
  out.sort((a, b) => (cat.asc ? a.value - b.value : b.value - a.value))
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
  passing: 'Passing', rushing: 'Rushing', receiving: 'Receiving', defense: 'Defense', kicking: 'Kicking', punting: 'Punting',
}
export const COL_LABEL: Record<string, string> = {
  g: 'G', att: 'Att', cmp: 'Cmp', yds: 'Yds', td: 'TD', int: 'Int', sk: 'Sk', lng: 'Long', fum: 'Fum', btk: 'BTK',
  yac: 'YAC', x20: '20+', rec: 'Rec', drp: 'Drops', tkl: 'Tkl', pd: 'PD', ff: 'FF', fr: 'FR', sfty: 'Sfty', iry: 'Int Yds',
  ca: 'Catches allowed', fgm: 'FGM', fga: 'FGA', f50m: '50+ M', f50a: '50+ A', xpm: 'XPM', xpa: 'XPA', ktb: 'KO TB',
  pnt: 'Punts', net: 'Net', i20: 'In 20', tb: 'TB',
}
