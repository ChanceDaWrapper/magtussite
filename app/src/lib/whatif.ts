import type { League } from './data'
import { isPlayed } from './derive'

// The What-If Machine's engine: the rest of the regular season simulated in the browser, with some games'
// winners fixed by the reader. Each unpicked game goes to the home team with the model's line win chance
// (league.json's game.line.hwp, the same number the Python odds use). Seeding uses a simplified version of
// the NFL tiebreakers: win %, head-to-head among the tied teams, division record (inside a division),
// conference record, then a coin flip. The base run and the picked run share every random number, so the
// difference between them is the picks, not noise.

export type Side = 'h' | 'a'
export type Picks = Map<number, Side>
export type SimTeam = { po: number; div: number; bye: number; wins: number; seeds: number[] }
export type SimResult = Record<string, SimTeam>
export type Standing = { team: string; w: number; l: number; t: number; pct: number; seed: number | null; divLeader: boolean }

type Model = {
  names: string[]; conf: number[]; div: number[]; nConf: number
  w: Int16Array; l: Int16Array; t: Int16Array; dw: Int16Array; dl: Int16Array; cw: Int16Array; cl: Int16Array; h2h: Int16Array  // h2h[i*n+j] = i's wins over j
  games: { id: number; h: number; a: number; hwp: number; div: boolean; conf: boolean }[]
}

/** asOfWeek: treat that week and later as not yet played (to replay the season as it stood before a game). */
export function buildModel(league: League, asOfWeek?: number): Model {
  const names = league.teams.map(t => t.name), n = names.length
  const idx = new Map(names.map((x, i) => [x, i]))
  const confs = [...new Set(league.teams.map(t => t.conf))].sort(), divs = [...new Set(league.teams.map(t => t.div))].sort()
  const conf = league.teams.map(t => confs.indexOf(t.conf)), div = league.teams.map(t => divs.indexOf(t.div))
  const m: Model = { names, conf, div, nConf: confs.length, w: new Int16Array(n), l: new Int16Array(n), t: new Int16Array(n), dw: new Int16Array(n), dl: new Int16Array(n),
    cw: new Int16Array(n), cl: new Int16Array(n), h2h: new Int16Array(n * n), games: [] }
  for (const g of league.games) {
    if (g.playoff) continue
    const h = idx.get(g.home), a = idx.get(g.away)
    if (h === undefined || a === undefined) continue
    const sameDiv = div[h] === div[a], sameConf = conf[h] === conf[a]
    if (isPlayed(g) && (asOfWeek === undefined || g.week < asOfWeek)) {
      if (g.hs === g.as) { m.t[h]++; m.t[a]++; continue }
      const [win, lose] = g.hs! > g.as! ? [h, a] : [a, h]
      record(m, win, lose, sameDiv, sameConf)
    } else {
      m.games.push({ id: g.id, h, a, hwp: g.line?.hwp ?? 0.5, div: sameDiv, conf: sameConf })
    }
  }
  return m
}

function record(m: { w: Int16Array; l: Int16Array; dw: Int16Array; dl: Int16Array; cw: Int16Array; cl: Int16Array; h2h: Int16Array }, win: number, lose: number, sameDiv: boolean, sameConf: boolean) {
  const n = m.w.length
  m.w[win]++; m.l[lose]++; m.h2h[win * n + lose]++
  if (sameDiv) { m.dw[win]++; m.dl[lose]++ }
  if (sameConf) { m.cw[win]++; m.cl[lose]++ }
}

type State = { w: Int16Array; l: Int16Array; t: Int16Array; dw: Int16Array; dl: Int16Array; cw: Int16Array; cl: Int16Array; h2h: Int16Array; coin: Float32Array | null }

const pctOf = (w: number, l: number, t: number) => (w + l + t ? (w + t / 2) / (w + l + t) : 0)

/** Sort teams best-first with the simplified tiebreakers. */
function rank(s: State, m: Model, teams: number[], sameDiv: boolean): number[] {
  const n = m.names.length
  const pct = (i: number) => pctOf(s.w[i], s.l[i], s.t[i])
  const sorted = [...teams].sort((a, b) => pct(b) - pct(a))
  const out: number[] = []
  for (let i = 0; i < sorted.length;) {
    let j = i + 1
    while (j < sorted.length && Math.abs(pct(sorted[j]) - pct(sorted[i])) < 1e-9) j++
    const group = sorted.slice(i, j)
    if (group.length > 1) {
      const h2h = (x: number) => { let w = 0, l = 0; for (const y of group) if (y !== x) { w += s.h2h[x * n + y]; l += s.h2h[y * n + x] } return w + l ? w / (w + l) : 0.5 }
      const key = (x: number) => [h2h(x), sameDiv ? pctOf(s.dw[x], s.dl[x], 0) : 0, pctOf(s.cw[x], s.cl[x], 0), s.coin ? s.coin[x] : -x]
      group.sort((a, b) => { const ka = key(a), kb = key(b); for (let k = 0; k < ka.length; k++) if (ka[k] !== kb[k]) return kb[k] - ka[k]; return 0 })
    }
    out.push(...group)
    i = j
  }
  return out
}

/** Seeds 1-7 per conference: division winners first (1-4), then the three best of the rest. */
function seed(s: State, m: Model): { seeds: Int8Array; divWin: Uint8Array } {
  const n = m.names.length, seeds = new Int8Array(n), divWin = new Uint8Array(n)
  for (let c = 0; c < m.nConf; c++) {
    const inConf = m.names.map((_, i) => i).filter(i => m.conf[i] === c)
    const divIds = [...new Set(inConf.map(i => m.div[i]))]
    const winners = divIds.map(d => rank(s, m, inConf.filter(i => m.div[i] === d), true)[0])
    winners.forEach(i => { divWin[i] = 1 })
    rank(s, m, winners, false).forEach((i, k) => { seeds[i] = k + 1 })
    rank(s, m, inConf.filter(i => !divWin[i]), false).slice(0, 3).forEach((i, k) => { seeds[i] = k + 5 })
  }
  return { seeds, divWin }
}

function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

export type Dice = { sims: number; game: Float32Array; coin: Float32Array }
/** The random numbers every run shares (one per game per season, one coin per team per season). */
export function rollDice(m: Model, sims: number, seedNo = 2028): Dice {
  const r = mulberry(seedNo), G = m.games.length, n = m.names.length
  const game = new Float32Array(sims * G), coin = new Float32Array(sims * n)
  for (let i = 0; i < game.length; i++) game[i] = r()
  for (let i = 0; i < coin.length; i++) coin[i] = r()
  return { sims, game, coin }
}

export function simulate(m: Model, picks: Picks, dice: Dice): SimResult {
  const n = m.names.length, G = m.games.length
  const po = new Float64Array(n), dv = new Float64Array(n), bye = new Float64Array(n), wins = new Float64Array(n), seedCt = Array.from({ length: n }, () => new Array(7).fill(0))
  const s: State = { w: new Int16Array(n), l: new Int16Array(n), t: m.t, dw: new Int16Array(n), dl: new Int16Array(n), cw: new Int16Array(n), cl: new Int16Array(n), h2h: new Int16Array(n * n), coin: null }
  for (let k = 0; k < dice.sims; k++) {
    s.w.set(m.w); s.l.set(m.l); s.dw.set(m.dw); s.dl.set(m.dl); s.cw.set(m.cw); s.cl.set(m.cl); s.h2h.set(m.h2h)
    s.coin = dice.coin.subarray(k * n, (k + 1) * n)
    for (let g = 0; g < G; g++) {
      const x = m.games[g], p = picks.get(x.id)
      const homeWins = p ? p === 'h' : dice.game[k * G + g] < x.hwp
      record(s, homeWins ? x.h : x.a, homeWins ? x.a : x.h, x.div, x.conf)
    }
    const { seeds, divWin } = seed(s, m)
    for (let i = 0; i < n; i++) {
      wins[i] += s.w[i]
      if (seeds[i]) { po[i]++; seedCt[i][seeds[i] - 1]++ }
      if (divWin[i]) dv[i]++
      if (seeds[i] === 1) bye[i]++
    }
  }
  const N = dice.sims, out: SimResult = {}
  m.names.forEach((name, i) => { out[name] = { po: po[i] / N, div: dv[i] / N, bye: bye[i] / N, wins: wins[i] / N, seeds: seedCt[i].map(c => c / N) } })
  return out
}

/** Standings with only the played games and the picks (no simulation): "if the season ended with your picks". */
export function pickedStandings(m: Model, picks: Picks): Standing[] {
  const n = m.names.length
  const s: State = { w: m.w.slice(), l: m.l.slice(), t: m.t, dw: m.dw.slice(), dl: m.dl.slice(), cw: m.cw.slice(), cl: m.cl.slice(), h2h: m.h2h.slice(), coin: null }
  for (const x of m.games) {
    const p = picks.get(x.id)
    if (!p) continue
    record(s, p === 'h' ? x.h : x.a, p === 'h' ? x.a : x.h, x.div, x.conf)
  }
  const { seeds, divWin } = seed(s, m)
  return m.names.map((team, i) => ({ team, w: s.w[i], l: s.l[i], t: s.t[i], pct: pctOf(s.w[i], s.l[i], s.t[i]), seed: seeds[i] || null, divLeader: !!divWin[i] })).filter((_, i) => i < n)
}

/** Picks to and from the URL: "id" + h|a, joined by dots. */
export const encodePicks = (p: Picks) => [...p.entries()].map(([id, s]) => `${id}${s}`).join('.')
export function decodePicks(s: string | null): Picks {
  const out: Picks = new Map()
  for (const part of (s ?? '').split('.')) { const m = part.match(/^(\d+)([ha])$/); if (m) out.set(Number(m[1]), m[2] as Side) }
  return out
}
