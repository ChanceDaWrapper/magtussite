// Auto-balance: the pieces a team could add to a trade to bring it inside the 5% band. A line-for-line port of the
// bot's `suggest` (Magtus Bot, bot/trade_balance.py): both must return the same answer on the same input, and
// app/server/balance.cases.json (a byte-identical copy of the bot's tests/fixtures/balance_cases.json) holds the
// cases that prove it (app/server/balance.test.mjs). No I/O in here. The rules are written out at the top of the
// bot's file; in short:
//
//   input  = { teams: [A, B],
//              sides: { A: { players: [ids], picks: [keys], mc }, B: {...} },
//              fill: A | B | null,          // null: the lighter side
//              replace: true | false,       // step 2 on or off (missing: on)
//              players: [{ id, name, team, pos, group, ovr, value, rookie }],   // value null: unknown
//              picks: [{ key, year, rnd, orig, owner, slot, value }],
//              locked: [player ids and pick keys] }
//   output = { fill, players: [ids added], picks: [keys added], before: { A: n, B: n }, after: { A: n, B: n },
//              even: bool, note: str }
//
//   - Everything is counted in integer tenths (`tenths`: v * 10 rounded half up). An unknown value is 0. A side's
//     total is its players + its picks + tenths(the bot's mc_value(mc)), each piece rounded on its own, then added.
//     The MC value is trades.js's mcValue, which rounds the way the bot's mc_value does (Python's round(x, 1)).
//   - Even: within 5% of the bigger total. The heavy side sends more (the first team on a tie); `fill` is the team
//     whose pieces are added: the one asked for, or the light side. Nothing is removed, MC is never added.
//   - Replacement, then picks (at most 5 in all, the fewest that land inside the band, then the smallest miss).
//
// Anything below that reads oddly (the Map for the players, the hand-written sort and the comma formatter) is there
// so JavaScript gives the answer Python does, not because it's prettier.
import { mcValue } from './trades.js'

/** The sides are even when they differ by at most this much of the bigger one. */
export const BAND_PERCENT = 5
/** Most picks one side may send in a trade (manual and added together). */
export const MAX_PICKS = 5

// Python's None is both null and a missing key here.
const nil = v => (v === undefined ? null : v)
// Plain order of the text's UTF-16 code units, which is Python's str order for everything but astral characters.
export const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0)

/** value * 10 rounded half up (Python's own `tenths` does floor + a >= .5 test, so this does the same: it is exact
 *  where Math.floor(x + 0.5) is not). Unknown (null) is 0. A value that isn't a number throws, as Python does. */
export function tenths(value) {
  if (value === null || value === undefined) return 0
  const x = Number(value) * 10
  if (!Number.isFinite(x)) throw new TypeError(`not a number: ${String(value)}`)
  const whole = Math.floor(x)
  return (x - whole >= 0.5 ? whole + 1 : whole) + 0      // + 0: never -0
}

/** Whether a piece has a value above 0 (only those are ever offered). */
export const priced = value => value !== null && value !== undefined && value > 0

/** Whether two totals (tenths) are within the band of the bigger one. */
export const even = (x, y) => Math.abs(x - y) * 100 <= BAND_PERCENT * Math.max(x, y)

/** A gap in tenths written the way trade values are shown (src/lib/format.ts fmtValue, the bot's trades.fmt_value): under
 *  10 with its one decimal (59 -> "5.9", 50 -> "5.0", 0 -> "0"), from 10 up as whole units, rounded half up, with thousands
 *  commas (1105 -> "111"). Whole-number arithmetic on the tenths, exactly as the bot's trade_balance._units does it. */
export function units(gap) {
  const sign = gap < 0 ? '-' : '', n = Math.abs(Math.trunc(gap))
  if (n === 0) return '0'
  if (n < 100) return `${sign}${Math.floor(n / 10)}.${n % 10}`
  return sign + String(Math.floor((n + 5) / 10)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** The indexes into `values` of the picks to add. `heavy` is the total to reach and `base` what the fill side sends
 *  now; all in tenths. Sizes 0..room are tried smallest first, each in lexicographic (itertools.combinations) order;
 *  a set lands "inside" when the sides are even with it added. If any does, the fewest picks win, then the smallest
 *  miss, then the first tried; if none does, the smallest miss, then the fewest picks, then the first tried. */
function bestSet(heavy, base, values, room) {
  let best = null        // { miss, at }: the best set that is not inside (only tracked while nothing is inside)
  let inside = null      // the same, for the best set that lands inside
  const n = values.length
  for (let size = 0; size <= Math.min(room, n); size++) {
    const at = new Array(size)
    // `at` holds the indexes chosen so far; it is copied only when a set becomes the best
    const walk = (from, depth, sum) => {
      if (depth === size) {
        const next = base + sum
        const miss = Math.abs(heavy - next)
        if (miss * 100 <= BAND_PERCENT * Math.max(heavy, next)) {
          if (inside === null || miss < inside.miss) inside = { miss, at: at.slice() }
        } else if (inside === null && (best === null || miss < best.miss)) best = { miss, at: at.slice() }
        return
      }
      for (let i = from; i <= n - (size - depth); i++) { at[depth] = i; walk(i + 1, depth + 1, sum + values[i]) }
    }
    walk(0, 0, 0)
    if (inside !== null) break               // a bigger set can't beat the fewest picks that land inside
  }
  const pick = inside || best
  return pick ? pick.at : []
}

/** What to add to bring a trade inside the band (see the top of this file). Throws if `fill` isn't one of the teams. */
export function suggest(inp) {
  if (!Array.isArray(inp.teams) || inp.teams.length !== 2) throw new Error('teams must be the two teams of the trade')
  const [a, b] = inp.teams
  const sides = inp.sides
  // Maps, not objects: a player id like "101" is an integer-like key and an object would reorder them.
  const info = new Map()
  for (const p of inp.players || []) info.set(String(p.id), p)
  const keyed = new Map()
  for (const k of inp.picks || []) keyed.set(k.key, k)
  const locked = new Set((inp.locked || []).map(String))
  const worth = new Map([...info].map(([pid, p]) => [pid, tenths(p.value)]))
  const worthPick = new Map([...keyed].map(([key, k]) => [key, tenths(k.value)]))

  const total = team => {
    const side = sides[team]
    let sum = tenths(mcValue(side.mc))
    for (const pid of side.players || []) sum += worth.get(String(pid)) ?? 0
    for (const key of side.picks || []) sum += worthPick.get(key) ?? 0
    return sum
  }

  const totals = { [a]: total(a), [b]: total(b) }
  const heavy = totals[a] >= totals[b] ? a : b
  const light = heavy === a ? b : a
  const fill = inp.fill || light
  if (fill !== a && fill !== b) throw new Error(`fill must be one of the teams, not '${fill}'`)
  const sent = { [a]: totals[a], [b]: totals[b] }
  const addedPlayers = []
  const addedPicks = []

  const result = note => ({
    fill, players: addedPlayers, picks: addedPicks,
    before: { [a]: totals[a] / 10, [b]: totals[b] / 10 }, after: { [a]: sent[a] / 10, [b]: sent[b] / 10 },
    even: even(sent[a], sent[b]), note,
  })

  if (even(sent[a], sent[b])) return result('Already even')
  if (fill === heavy) return result('That side already sends more')

  const dealtPlayers = new Set()
  const dealtPicks = new Set()
  for (const team of [a, b]) {
    for (const pid of sides[team].players || []) dealtPlayers.add(String(pid))
    for (const key of sides[team].picks || []) dealtPicks.add(key)
  }

  if (inp.replace !== false) {
    const spare = []
    for (const [pid, p] of info) {
      if (p.team === fill && !dealtPlayers.has(pid) && !locked.has(pid) && !p.rookie && priced(p.value)) spare.push(p)
    }
    const have = new Set()
    for (const pid of sides[fill].players || []) {
      const p = info.get(String(pid))
      if (p !== undefined) have.add(nil(p.pos))
    }
    for (const pid of sides[heavy].players || []) {
      if (even(sent[a], sent[b])) break
      const wanted = info.get(String(pid))
      if (wanted === undefined || have.has(nil(wanted.pos))) continue
      const gap = sent[heavy] - sent[fill]
      let near = spare.filter(p => nil(p.pos) === nil(wanted.pos))
      if (near.length === 0) near = spare.filter(p => nil(p.group) === nil(wanted.group))
      const fits = near.filter(p => worth.get(String(p.id)) <= gap)
      if (fits.length === 0) continue
      // the lowest OVR, then the lowest value, then the smallest id compared as text (the first, if all tie)
      const lower = (p, q) => cmp(p.ovr || 0, q.ovr || 0) || cmp(worth.get(String(p.id)), worth.get(String(q.id))) || cmp(String(p.id), String(q.id))
      let take = fits[0]
      for (const p of fits) if (lower(p, take) < 0) take = p
      addedPlayers.push(String(take.id))
      sent[fill] += worth.get(String(take.id))
      have.add(nil(take.pos))
      spare.splice(spare.indexOf(take), 1)
    }
  }

  const room = MAX_PICKS - (sides[fill].picks || []).length
  if (room > 0 && !even(sent[a], sent[b])) {
    const pool = [...keyed.values()]
      .filter(k => k.owner === fill && !dealtPicks.has(k.key) && !locked.has(k.key) && priced(k.value))
      .sort((x, y) => cmp(x.key, y.key))
    const values = pool.map(k => worthPick.get(k.key))
    for (const at of bestSet(sent[heavy], sent[fill], values, room)) {
      addedPicks.push(pool[at].key)
      sent[fill] += values[at]
    }
  }

  if (even(sent[a], sent[b])) return result('Even')
  const leans = sent[a] > sent[b] ? b : a             // the team that receives more
  return result(`Still leans ${leans} by ${units(Math.abs(sent[a] - sent[b]))}`)
}
