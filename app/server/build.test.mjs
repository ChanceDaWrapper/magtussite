// node app/server/build.test.mjs      Checks Build trade (build.js) against the cases it shares with the bot (Magtus Bot,
// bot/trade_build.py): build.cases.json is a byte-identical copy of the bot's tests/fixtures/build_cases.json, and every
// case has to come out exactly the same here. Nothing here touches a real service.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { build } from './build.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

const ownFile = fileURLToPath(new URL('./build.cases.json', import.meta.url))
// where the bot's copy sits next to this repo (Coding/Misc/Magtus Bot), or wherever MAGTUS_BOT_BUILD_CASES points
const botFile = process.env.MAGTUS_BOT_BUILD_CASES || fileURLToPath(new URL('../../../../Misc/Magtus Bot/tests/fixtures/build_cases.json', import.meta.url))
const { cases } = JSON.parse(fs.readFileSync(ownFile, 'utf8'))
const pristine = JSON.parse(fs.readFileSync(ownFile, 'utf8')).cases

// ---------- the copy is the bot's file ----------
// line endings ignored: Windows checkouts of this repo turn LF into CRLF, the bot's repo pins LF
const lf = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
if (fs.existsSync(botFile)) check('build.cases.json is identical to the bot’s build_cases.json (line endings aside)', lf(ownFile) === lf(botFile))
else console.log(`SKIP  byte-identical check: the bot's file isn't at ${botFile} (set MAGTUS_BOT_BUILD_CASES to its path)`)

// ---------- the shared cases: the whole output, numbers exact, key order irrelevant ----------
check(`the shared cases: ${cases.length} of them (at least 18), each with a name, an input and the whole output`,
  cases.length >= 18 && cases.every(c => c.name && c.input && c.expect) && new Set(cases.map(c => c.name)).size === cases.length)
for (const c of cases) {
  let got
  try { got = build(structuredClone(c.input)) } catch (e) { got = `threw ${e.message}` }
  check(`case ${c.name}`, isDeepStrictEqual(got, c.expect), got)
}
check('no case input was changed by running it', cases.every((c, i) => { build(c.input); return isDeepStrictEqual(c.input, pristine[i].input) }))

// ---------- the rules the cases lean on ----------
const named = (name) => structuredClone(cases.find(c => c.name === name).input)
const auto = named('auto_picks_closest_shape')              // this one has no shape and no skip at all
check('the auto case really leaves shape and skip out', !('shape' in auto) && !('skip' in auto))
check('shape missing means auto, skip missing means 0',
  isDeepStrictEqual(build(auto), build({ ...structuredClone(auto), shape: 'auto', skip: 0 })) && build(auto).shape === '1for2')
check('shape null and skip null mean the same', isDeepStrictEqual(build({ ...structuredClone(auto), shape: null, skip: null }), build(auto)))
const wrap = named('skip_one_second_best')
const counted = build({ ...structuredClone(wrap), skip: 0 }).count
check('skip wraps: skip + count is the same trade as skip', [0, 1, 4, 9].every(s => {
  const x = build({ ...structuredClone(wrap), skip: s }), y = build({ ...structuredClone(wrap), skip: s + counted })
  return x.index === s && isDeepStrictEqual(x, y)
}))
check('every skip from 0 to count - 1 is a different trade, and 1for1 is only reachable through auto', (() => {
  const seen = new Set()
  for (let s = 0; s < 9; s++) seen.add(JSON.stringify(build({ ...structuredClone(auto), skip: s }).add))
  return seen.size === 9 && !['2for1', '1for2'].some(shape => build({ ...structuredClone(auto), shape }).shape === '1for1')
})())
let threw = null
try { build({ ...structuredClone(auto), shape: '1for1' }) } catch (e) { threw = e.message }
check('a shape of 1for1 (or anything else) throws', /shape must be auto, 2for1 or 1for2/.test(threw || ''), threw)
threw = null
try { build({ ...structuredClone(auto), skip: -1 }) } catch (e) { threw = e.message }
check('a negative skip throws', /skip must be a whole number/.test(threw || ''), threw)
threw = null
try { build({ ...structuredClone(auto), skip: 1.5 }) } catch (e) { threw = e.message }
check('a skip that isn’t whole throws', /skip must be a whole number/.test(threw || ''), threw)
threw = null
try { build({ ...structuredClone(auto), teams: ['Bears'] }) } catch (e) { threw = e.message }
check('teams that aren’t two throw', /teams must be the two teams/.test(threw || ''), threw)

const tied = build(named('id_tiebreak_as_text'))
check('ids are compared as text ("10" before "2" before "9", not 2 before 9 before 10)',
  isDeepStrictEqual(tied.add.Lions.players, ['10']) && build({ ...named('id_tiebreak_as_text'), skip: 2 }).add.Lions.players[0] === '9')
const mc = build(named('mc_counted_via_mc_value'))
check('MC is counted as Balance counts it, and never added', mc.before.Bears === 1049 && mc.before.Lions === 245 && mc.after.Lions === 1045)
const none = build(named('empty_pool_no_trade_fits'))
check('an empty result has both teams, shape null, index 0, count 0, and after = before',
  none.shape === null && none.index === 0 && none.count === 0 && isDeepStrictEqual(Object.keys(none.add).sort(), ['Bears', 'Lions']) &&
  isDeepStrictEqual(none.after, none.before) && none.add.Bears.players.length === 0 && none.add.Lions.picks.length === 0)
const withPicks = build(named('picks_after_players_at_most_five'))
check('players come first, then at most 5 picks, all on the lighter side',
  withPicks.add.Lions.players.length === 2 && withPicks.add.Lions.picks.length === 5 && withPicks.add.Bears.picks.length === 0)
const edge = build(named('picks_go_to_builder_side_edge_of_band'))
check('the picks go to the builder when it is the lighter side', isDeepStrictEqual(edge.add.Bears.picks, ['2029-1-Bears']) && edge.add.Lions.picks.length === 0)

// ---------- how long: two 60-player rosters, one player in the deal, auto ----------
const roster = (team, firstId) => Array.from({ length: 60 }, (_, i) => ({
  id: String(firstId + i), name: `${team} ${i}`, team, pos: ['QB', 'WR', 'CB', 'DT'][i % 4], group: 'X', ovr: 60 + (i % 35),
  value: 20 + ((i * 37) % 500), rookie: false,
}))
const big = {
  teams: ['Bears', 'Lions'], sides: { Bears: { players: ['1000'], picks: [], mc: 0 }, Lions: { players: [], picks: [], mc: 0 } },
  shape: 'auto', skip: 0, players: [...roster('Bears', 1000), ...roster('Lions', 2000)],
  picks: [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ key: `2029-${n}-Lions`, year: 2029, rnd: n, orig: 'Lions', owner: 'Lions', slot: null, value: 40 * n })),
  locked: [],
}
big.players[0].value = 900
const t0 = performance.now()
const r = build(big)
const ms = performance.now() - t0
// 1for1 adds 1 (Lions) + 2for1: 59 x 60 + 1for2: C(60,2): about 5,400 candidates
check('two 60-player rosters, 1 player in the deal, auto: the many trades are ranked', r.count === 60 + 59 * 60 + 60 * 59 / 2 && r.shape !== null, r)
check(`two 60-player rosters, 1 player in the deal, auto: well under a second (${ms.toFixed(0)} ms)`, ms < 1000, ms)

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
