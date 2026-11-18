import type { DrivesFile, Player, Table } from './data'
import { driveRows } from './drives'

// Team identity from the box score: every team's regular-season game logs added up (its own lines, and the
// lines opponents put up against it), split by position where that says something about style. No play-by-
// play exists in the export, so these describe what a team does and who does it, not how plays were called.

export type Side = 'off' | 'def'
export type Metric = {
  key: string; label: string; group: string; side: Side
  /** 1: a bigger number makes a longer wedge; -1: a smaller number does (allowed stats, sack rate) */
  dir: 1 | -1
  fmt: (v: number) => string; note: string
}
export type Group = { key: string; label: string; color: string; side: Side }

export const GROUPS: Group[] = [
  { key: 'sel', label: 'Play selection', color: 'var(--s5)', side: 'off' },
  { key: 'pass', label: 'Passing offense', color: 'var(--s2)', side: 'off' },
  { key: 'run', label: 'Rushing offense', color: 'var(--s3)', side: 'off' },
  { key: 'pers', label: 'Who gets the ball', color: 'var(--s7)', side: 'off' },
  { key: 'cov', label: 'Coverage', color: 'var(--s5)', side: 'def' },
  { key: 'struct', label: 'Who covers', color: 'var(--s2)', side: 'def' },
  { key: 'rush', label: 'Pass rush', color: 'var(--s3)', side: 'def' },
  { key: 'front', label: 'Run defense', color: 'var(--s7)', side: 'def' },
]

const p0 = (v: number) => `${Math.round(v * 100)}%`
const d1 = (v: number) => v.toFixed(1)
const d2 = (v: number) => v.toFixed(2)

// Clockwise from 12 o'clock, a group at a time.
export const METRICS: Metric[] = [
  { key: 'passRate', label: 'Pass rate', group: 'sel', side: 'off', dir: 1, fmt: p0, note: 'Dropbacks (attempts + sacks) as a share of plays' },
  { key: 'tempo', label: 'Tempo', group: 'sel', side: 'off', dir: 1, fmt: v => `${d1(v)} plays/g`, note: 'Offensive plays a game' },
  { key: 'methodical', label: 'Long drives', group: 'sel', side: 'off', dir: 1, fmt: v => `${d1(v)} plays/drive`, note: 'Plays per drive: grinding it out vs quick strikes' },
  { key: 'qbRun', label: 'QB runs', group: 'sel', side: 'off', dir: 1, fmt: p0, note: 'Share of carries by the quarterback' },
  { key: 'cmp', label: 'Accuracy', group: 'pass', side: 'off', dir: 1, fmt: p0, note: 'Completion rate' },
  { key: 'air', label: 'Downfield', group: 'pass', side: 'off', dir: 1, fmt: v => `${d1(v)} air yds/rec`, note: 'Air yards per catch (receiving yards minus yards after the catch)' },
  { key: 'yac', label: 'After the catch', group: 'pass', side: 'off', dir: 1, fmt: v => `${d1(v)} YAC/rec`, note: 'Yards after the catch per catch' },
  { key: 'protect', label: 'Protection', group: 'pass', side: 'off', dir: -1, fmt: p0, note: 'Sack rate: sacks per dropback (lower is a longer wedge)' },
  { key: 'ypc', label: 'Yards/carry', group: 'run', side: 'off', dir: 1, fmt: d2, note: 'Rushing yards per carry' },
  { key: 'contact', label: 'After contact', group: 'run', side: 'off', dir: 1, fmt: v => `${d2(v)} yds`, note: 'Yards after contact per carry' },
  { key: 'btk', label: 'Broken tackles', group: 'run', side: 'off', dir: 1, fmt: p0, note: 'Broken tackles per carry' },
  { key: 'xRun', label: 'Explosive runs', group: 'run', side: 'off', dir: 1, fmt: p0, note: '20+ yard runs per carry' },
  { key: 'wrShare', label: 'WR targets', group: 'pers', side: 'off', dir: 1, fmt: p0, note: 'Share of targets to wide receivers' },
  { key: 'teShare', label: 'TE targets', group: 'pers', side: 'off', dir: 1, fmt: p0, note: 'Share of targets to tight ends' },
  { key: 'rbShare', label: 'RB targets', group: 'pers', side: 'off', dir: 1, fmt: p0, note: 'Share of targets to running backs' },
  { key: 'alpha', label: 'Go-to target', group: 'pers', side: 'off', dir: 1, fmt: p0, note: 'Share of targets to the top target: one star vs spreading it around' },

  { key: 'oCmp', label: 'Tight coverage', group: 'cov', side: 'def', dir: -1, fmt: p0, note: 'Completion rate allowed (lower is a longer wedge)' },
  { key: 'hawk', label: 'Ball hawks', group: 'cov', side: 'def', dir: 1, fmt: p0, note: 'Passes defended + interceptions per attempt faced' },
  { key: 'oAir', label: 'Limits deep', group: 'cov', side: 'def', dir: -1, fmt: v => `${d1(v)} air yds/rec`, note: 'Air yards per catch allowed (lower is a longer wedge)' },
  { key: 'oYac', label: 'Rally tackling', group: 'cov', side: 'def', dir: -1, fmt: v => `${d1(v)} YAC/rec`, note: 'Yards after the catch allowed per catch (lower is a longer wedge)' },
  { key: 'cbCov', label: 'CB coverage', group: 'struct', side: 'def', dir: 1, fmt: p0, note: 'Share of catches allowed charged to cornerbacks' },
  { key: 'sCov', label: 'Safety coverage', group: 'struct', side: 'def', dir: 1, fmt: p0, note: 'Share of catches allowed charged to safeties' },
  { key: 'lbCov', label: 'LB coverage', group: 'struct', side: 'def', dir: 1, fmt: p0, note: 'Share of catches allowed charged to linebackers' },
  { key: 'dbTkl', label: 'DB tackles', group: 'struct', side: 'def', dir: 1, fmt: p0, note: 'Share of tackles made by the secondary: plays getting to the back end' },
  { key: 'sackRate', label: 'Sack rate', group: 'rush', side: 'def', dir: 1, fmt: p0, note: 'Sacks per dropback faced' },
  { key: 'dlSacks', label: 'Four-man rush', group: 'rush', side: 'def', dir: 1, fmt: p0, note: 'Share of sacks by the defensive line' },
  { key: 'blitz', label: 'Blitz sacks', group: 'rush', side: 'def', dir: 1, fmt: p0, note: 'Share of sacks by linebackers and defensive backs' },
  { key: 'strip', label: 'Strips', group: 'rush', side: 'def', dir: 1, fmt: v => `${d2(v)}/g`, note: 'Forced fumbles a game' },
  { key: 'oYpc', label: 'Run stuffing', group: 'front', side: 'def', dir: -1, fmt: d2, note: 'Yards per carry allowed (lower is a longer wedge)' },
  { key: 'oContact', label: 'First hit', group: 'front', side: 'def', dir: -1, fmt: v => `${d2(v)} yds`, note: 'Yards after contact allowed per carry (lower is a longer wedge)' },
  { key: 'oBtk', label: 'Sure tackling', group: 'front', side: 'def', dir: -1, fmt: p0, note: 'Broken tackles allowed per carry (lower is a longer wedge)' },
  { key: 'oXRun', label: 'No big runs', group: 'front', side: 'def', dir: -1, fmt: p0, note: '20+ yard runs allowed per carry (lower is a longer wedge)' },
]

export type Standing = { v: number | null; rank: number | null; pctile: number | null; n: number }
export type Identity = {
  values: Map<string, Record<string, number | null>>
  standing: (team: string, key: string) => Standing
  similar: (team: string, side: Side, n?: number) => { team: string; sim: number }[]
}

const LB = ['MIKE', 'WILL', 'SAM'], DL = ['LEDGE', 'REDGE', 'DT'], S = ['FS', 'SS']

export function buildIdentity(logs: Record<string, Table> | null, players: Player[], drives: DrivesFile | null, teams: string[]): Identity {
  const pos = new Map(players.map(p => [p.id, p.pos]))
  type Acc = Record<string, number>
  const own = new Map<string, Acc>(), opp = new Map<string, Acc>(), weeks = new Map<string, Set<number>>()
  const acc = (m: Map<string, Acc>, t: string) => m.get(t) ?? m.set(t, {}).get(t)!
  const add = (a: Acc, k: string, v: number) => { a[k] = (a[k] ?? 0) + (Number(v) || 0) }
  const targets = new Map<string, Map<number, number>>()

  for (const [kind, t] of Object.entries(logs ?? {})) {
    const ci = Object.fromEntries(t.cols.map((c, i) => [c, i]))
    for (const r of t.rows) {
      const wk = Number(r[ci.week]), team = r[ci.team] as string, vs = r[ci.opp] as string
      if (!team || wk > 18) continue
      ;(weeks.get(team) ?? weeks.set(team, new Set()).get(team)!).add(wk)
      const a = acc(own, team), o = vs ? acc(opp, vs) : null
      const p = pos.get(Number(r[ci.id])) ?? ''
      const both = (k: string, col: string) => { add(a, k, r[ci[col]] as number); if (o) add(o, k, r[ci[col]] as number) }
      if (kind === 'passing') { both('att', 'att'); both('cmp', 'cmp'); both('sk', 'sk'); both('pYds', 'yds'); both('ints', 'int') }
      if (kind === 'rushing') {
        both('car', 'att'); both('rYds', 'yds'); both('btk', 'btk'); both('rYac', 'yac'); both('x20', 'x20')
        if (p === 'QB') add(a, 'qbCar', r[ci.att] as number)
      }
      if (kind === 'receiving') {
        both('rec', 'rec'); both('recYds', 'yds'); both('recYac', 'yac'); add(a, 'tgt', r[ci.tgt] as number)
        const tg = Number(r[ci.tgt]) || 0
        if (p === 'WR') add(a, 'tWR', tg); else if (p === 'TE') add(a, 'tTE', tg); else if (p === 'HB' || p === 'FB') add(a, 'tRB', tg)
        const m = targets.get(team) ?? targets.set(team, new Map()).get(team)!
        m.set(Number(r[ci.id]), (m.get(Number(r[ci.id])) ?? 0) + tg)
      }
      if (kind === 'defense') {
        const sk = Number(r[ci.sk]) || 0, ca = Number(r[ci.ca]) || 0, tk = Number(r[ci.tkl]) || 0
        add(a, 'dSk', sk); add(a, 'dPd', r[ci.pd] as number); add(a, 'dInt', r[ci.int] as number); add(a, 'dFf', r[ci.ff] as number)
        add(a, 'dCa', ca); add(a, 'dTkl', tk)
        if (DL.includes(p)) add(a, 'skDL', sk); else if (p) add(a, 'skOther', sk)
        if (p === 'CB') add(a, 'caCB', ca); else if (S.includes(p)) add(a, 'caS', ca); else if (LB.includes(p)) add(a, 'caLB', ca)
        if (p === 'CB' || S.includes(p)) add(a, 'tklDB', tk)
      }
    }
  }
  const drv = new Map<string, { drives: number; plays: number }>()
  for (const r of driveRows(drives)) {
    if (r.week === null || r.week > 18 || !r.drives) continue
    const d = drv.get(r.team) ?? drv.set(r.team, { drives: 0, plays: 0 }).get(r.team)!
    d.drives += r.drives; d.plays += r.plays
  }

  const div = (a: number | undefined, b: number | undefined) => (b ? (a ?? 0) / b : null)
  const values = new Map<string, Record<string, number | null>>()
  for (const t of teams) {
    const a = own.get(t) ?? {}, o = opp.get(t) ?? {}
    const g = weeks.get(t)?.size ?? 0
    const drop = (a.att ?? 0) + (a.sk ?? 0), oDrop = (o.att ?? 0) + (o.sk ?? 0)
    const tg = [...(targets.get(t)?.values() ?? [])]
    const d = drv.get(t)
    values.set(t, {
      passRate: div(drop, drop + (a.car ?? 0)), tempo: div(drop + (a.car ?? 0), g), methodical: d ? div(d.plays, d.drives) : null,
      qbRun: div(a.qbCar, a.car),
      cmp: div(a.cmp, a.att), air: div((a.recYds ?? 0) - (a.recYac ?? 0), a.rec), yac: div(a.recYac, a.rec), protect: div(a.sk, drop),
      ypc: div(a.rYds, a.car), contact: div(a.rYac, a.car), btk: div(a.btk, a.car), xRun: div(a.x20, a.car),
      wrShare: div(a.tWR, a.tgt), teShare: div(a.tTE, a.tgt), rbShare: div(a.tRB, a.tgt), alpha: tg.length ? div(Math.max(...tg), a.tgt) : null,
      oCmp: div(o.cmp, o.att), hawk: div((a.dPd ?? 0) + (a.dInt ?? 0), o.att), oAir: div((o.recYds ?? 0) - (o.recYac ?? 0), o.rec), oYac: div(o.recYac, o.rec),
      cbCov: div(a.caCB, a.dCa), sCov: div(a.caS, a.dCa), lbCov: div(a.caLB, a.dCa), dbTkl: div(a.tklDB, a.dTkl),
      sackRate: div(a.dSk, oDrop), dlSacks: div(a.skDL, (a.skDL ?? 0) + (a.skOther ?? 0)), blitz: div(a.skOther, (a.skDL ?? 0) + (a.skOther ?? 0)), strip: div(a.dFf, g),
      oYpc: div(o.rYds, o.car), oContact: div(o.rYac, o.car), oBtk: div(o.btk, o.car), oXRun: div(o.x20, o.car),
    })
  }

  const dirOf = new Map(METRICS.map(m => [m.key, m.dir]))
  const cache = new Map<string, Map<string, Standing>>()
  const table = (key: string) => {
    if (cache.has(key)) return cache.get(key)!
    const dir = dirOf.get(key) ?? 1
    const vals = teams.map(t => ({ t, v: values.get(t)?.[key] ?? null })).filter((x): x is { t: string; v: number } => x.v !== null && isFinite(x.v))
    const out = new Map<string, Standing>()
    for (const x of vals) {
      const better = vals.filter(y => dir * y.v > dir * x.v).length
      const ties = vals.filter(y => y.v === x.v).length - 1
      const below = vals.length - 1 - better - ties
      out.set(x.t, { v: x.v, rank: better + 1, pctile: vals.length > 1 ? (below + ties / 2) / (vals.length - 1) : 0.5, n: vals.length })
    }
    cache.set(key, out)
    return out
  }
  const standing = (team: string, key: string): Standing => table(key).get(team) ?? { v: values.get(team)?.[key] ?? null, rank: null, pctile: null, n: 0 }

  // Similarity: the two teams' percentile profiles on one side of the ball, 100% = identical.
  const similar = (team: string, side: Side, n = 3) => {
    const keys = METRICS.filter(m => m.side === side).map(m => m.key)
    const vec = (t: string) => keys.map(k => standing(t, k).pctile)
    const me = vec(team)
    return teams.filter(t => t !== team).map(t => {
      const v = vec(t)
      let sq = 0, k = 0
      v.forEach((x, i) => { if (x !== null && me[i] !== null) { sq += (x - me[i]!) ** 2; k++ } })
      return { team: t, sim: k ? 1 - Math.sqrt(sq / k) / 0.8 : 0 }        // rms gap in percentile: 0 = identical (100%), 0.8 = opposite (0%)
    }).map(x => ({ ...x, sim: Math.max(0, Math.min(1, x.sim)) })).sort((a, b) => b.sim - a.sim).slice(0, n)
  }
  return { values, standing, similar }
}

export const pctileLabel = (p: number | null) => (p === null ? '—' : ordinalShort(Math.max(1, Math.min(99, Math.round(p * 100)))))
function ordinalShort(k: number) {
  const s = ['th', 'st', 'nd', 'rd'], v = k % 100
  return k + (s[(v - 20) % 10] || s[v] || s[0])
}
