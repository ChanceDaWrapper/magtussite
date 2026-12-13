// Build trade: the players a team could add to a trade, on both sides, to make it a 1-for-1, 2-for-1 or 1-for-2 that
// lands as close to even as it can, then Balance's picks on top. A line-for-line port of the bot's `build` (Magtus Bot,
// bot/trade_build.py): both must return the same answer on the same input, and app/server/build.cases.json (a
// byte-identical copy of the bot's tests/fixtures/build_cases.json) holds the cases that prove it
// (app/server/build.test.mjs). No I/O in here. It leans on balance.js for the maths, so Balance's rules (tenths, the
// band, the 5-pick limit) are not repeated; in short:
//
//   input  = { teams: [A, B],                  // A builds the trade (the user's team), B is the partner
//              sides: { A: { players, picks, mc }, B: {...} },    // the anchor: what is already in the deal
//              shape: "auto" | "2for1" | "1for2",   // missing: auto
//              skip: int >= 0,                      // missing: 0; "Try another" is skip + 1
//              players: [...], picks: [...], locked: [...] }      // as Balance's, minus fill and replace
//   output = { shape: "1for1" | "2for1" | "1for2" | null, index, count,
//              add: { A: { players: [ids], picks: [keys] }, B: {...} },    // both teams always there
//              before: { A: n, B: n },    // the anchor deal
//              after: { A: n, B: n }, even: bool, note: str }
//
//   - A shape is how many players each side sends once built, the anchor's included (1for1: A 1, B 1; 2for1: A 2, B 1;
//     1for2: A 1, B 2). Auto tries 1for1, 2for1, 1for2 in that order; that order is the shape index used for ties.
//     A side already past a shape's count rules the shape out. 1for1 can only come from auto.
//   - Every combination of the missing players, from each team's spare pool (Balance's: on that team, not in the deal,
//     not locked, not a rookie, valued above 0), is a candidate; the pool is in id order as text, and the combinations
//     in itertools.combinations order (A's the outer loop). Its gap is the difference of the two sides' totals in
//     tenths with those players added, picks and MC counted as Balance counts them.
//   - Candidates rank by gap, then fewest players added, then shape index, then A's added ids, then B's (each list
//     compared element by element as text). `index = skip % count` picks one, so "Try another" walks the ranking and
//     wraps. Its players go after the anchor's, and Balance's `suggest` (players off, the lighter side) adds the picks.
//   - Nothing is removed, MC is never added, and nothing is sent: the caller previews it.
import { cmp, even, priced, suggest, tenths } from './balance.js'
import { mcValue } from './trades.js'

/** The shapes, in the order auto tries them (and the order that breaks a tie): [A's players, B's players]. */
const SHAPES = [['1for1', 1, 1], ['2for1', 2, 1], ['1for2', 1, 2]]

const EMPTY_NOTE = 'Put at least one player in the trade first'
const NONE_NOTE = 'No trade fits that shape'

/** Calls visit(at) with each `k` of the indexes 0..n-1, in lexicographic (itertools.combinations) order. `at` is reused,
 *  so copy it to keep it. k = 0 visits once, with nothing; k > n never visits. */
function combos(n, k, visit) {
  const at = new Array(k)
  const walk = (from, depth) => {
    if (depth === k) { visit(at); return }
    for (let i = from; i <= n - (k - depth); i++) { at[depth] = i; walk(i + 1, depth + 1) }
  }
  walk(0, 0)
}

/** Two lists of ids compared element by element as text; a shorter list that is a prefix of the other comes first. */
function listCmp(x, y) {
  const n = Math.min(x.length, y.length)
  for (let i = 0; i < n; i++) {
    const c = cmp(x[i], y[i])
    if (c !== 0) return c
  }
  return x.length - y.length
}

/** What to add to a trade to make it the shape asked for and as even as it gets (see the top of this file). Throws if
 *  `shape` isn't auto, 2for1 or 1for2, or `skip` isn't a whole number from 0 up. */
export function build(inp) {
  if (!Array.isArray(inp.teams) || inp.teams.length !== 2) throw new Error('teams must be the two teams of the trade')
  const [a, b] = inp.teams
  const sides = inp.sides
  const shape = inp.shape === undefined || inp.shape === null ? 'auto' : inp.shape
  if (shape !== 'auto' && shape !== '2for1' && shape !== '1for2') throw new Error(`shape must be auto, 2for1 or 1for2, not '${shape}'`)
  const skip = inp.skip === undefined || inp.skip === null ? 0 : inp.skip
  if (!Number.isInteger(skip) || skip < 0) throw new Error(`skip must be a whole number from 0 up, not '${skip}'`)

  // Maps, not objects: a player id like "101" is an integer-like key and an object would reorder them.
  const info = new Map()
  for (const p of inp.players || []) info.set(String(p.id), p)
  const keyed = new Map()
  for (const k of inp.picks || []) keyed.set(k.key, k)
  const locked = new Set((inp.locked || []).map(String))
  const worth = new Map([...info].map(([pid, p]) => [pid, tenths(p.value)]))
  const worthPick = new Map([...keyed].map(([key, k]) => [key, tenths(k.value)]))

  // a side's total, counted exactly as Balance counts it: its MC, players and picks, each rounded on its own
  const total = team => {
    const side = sides[team]
    let sum = tenths(mcValue(side.mc))
    for (const pid of side.players || []) sum += worth.get(String(pid)) ?? 0
    for (const key of side.picks || []) sum += worthPick.get(key) ?? 0
    return sum
  }
  const base = { [a]: total(a), [b]: total(b) }
  const before = { [a]: base[a] / 10, [b]: base[b] / 10 }
  const nothing = note => ({
    shape: null, index: 0, count: 0,
    add: { [a]: { players: [], picks: [] }, [b]: { players: [], picks: [] } },
    before, after: { ...before }, even: even(base[a], base[b]), note,
  })

  const have = { [a]: (sides[a].players || []).length, [b]: (sides[b].players || []).length }
  if (have[a] === 0 && have[b] === 0) return nothing(EMPTY_NOTE)

  const dealt = new Set()
  for (const team of [a, b]) for (const pid of sides[team].players || []) dealt.add(String(pid))
  const poolOf = team => {
    const pool = []
    for (const [pid, p] of info) if (p.team === team && !dealt.has(pid) && !locked.has(pid) && !p.rookie && priced(p.value)) pool.push(p)
    return pool.sort((x, y) => cmp(String(x.id), String(y.id)))
  }
  const pools = { [a]: poolOf(a), [b]: poolOf(b) }

  const candidates = []
  SHAPES.forEach(([name, countA, countB], at) => {
    if (shape !== 'auto' && shape !== name) return
    const needA = countA - have[a], needB = countB - have[b]
    if (needA < 0 || needB < 0) return
    const poolA = pools[a], poolB = pools[b]
    combos(poolA.length, needA, ca => {
      const idsA = ca.map(i => String(poolA[i].id))
      let sumA = base[a]
      for (const i of ca) sumA += worth.get(String(poolA[i].id))
      combos(poolB.length, needB, cb => {
        let sumB = base[b]
        for (const i of cb) sumB += worth.get(String(poolB[i].id))
        candidates.push({
          gap: Math.abs(sumA - sumB), added: needA + needB, shape: at, name,
          a: idsA, b: cb.map(i => String(poolB[i].id)),
        })
      })
    })
  })
  if (candidates.length === 0) return nothing(NONE_NOTE)

  candidates.sort((p, q) => (p.gap - q.gap) || (p.added - q.added) || (p.shape - q.shape) || listCmp(p.a, q.a) || listCmp(p.b, q.b))
  const count = candidates.length
  const index = skip % count
  const chosen = candidates[index]

  const built = {
    [a]: { ...sides[a], players: [...(sides[a].players || []), ...chosen.a] },
    [b]: { ...sides[b], players: [...(sides[b].players || []), ...chosen.b] },
  }
  const r = suggest({ teams: inp.teams, sides: built, fill: null, replace: false, players: inp.players, picks: inp.picks, locked: inp.locked })
  const add = { [a]: { players: [...chosen.a], picks: [] }, [b]: { players: [...chosen.b], picks: [] } }
  add[r.fill].picks = r.picks
  return { shape: chosen.name, index, count, add, before, after: r.after, even: r.even, note: r.note }
}
