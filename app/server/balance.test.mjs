// node app/server/balance.test.mjs      Checks the auto-balance (balance.js) against the cases it shares with the bot
// (Magtus Bot, bot/trade_balance.py): balance.cases.json is a byte-identical copy of the bot's
// tests/fixtures/balance_cases.json, and every case has to come out exactly the same here. Nothing here touches a
// real service. The numbers hard-coded below (tenths, MC, the comma cases) were got by running the bot's own Python.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { BAND_PERCENT, MAX_PICKS, even, suggest, tenths, units } from './balance.js'
import { mcValue } from './trades.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

const ownFile = fileURLToPath(new URL('./balance.cases.json', import.meta.url))
// where the bot's copy sits next to this repo (Coding/Misc/Magtus Bot), or wherever MAGTUS_BOT_CASES points
const botFile = process.env.MAGTUS_BOT_CASES || fileURLToPath(new URL('../../../../Misc/Magtus Bot/tests/fixtures/balance_cases.json', import.meta.url))
const { cases } = JSON.parse(fs.readFileSync(ownFile, 'utf8'))
const pristine = JSON.parse(fs.readFileSync(ownFile, 'utf8')).cases

// ---------- the copy is the bot's file ----------
// line endings ignored: Windows checkouts of this repo turn LF into CRLF, the bot's repo pins LF
const lf = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
if (fs.existsSync(botFile)) check('balance.cases.json is identical to the bot’s balance_cases.json (line endings aside)', lf(ownFile) === lf(botFile))
else console.log(`SKIP  byte-identical check: the bot's file isn't at ${botFile} (set MAGTUS_BOT_CASES to its path)`)

// ---------- the shared cases: the whole output, numbers exact, key order irrelevant ----------
check(`the shared cases: ${cases.length} of them, each with a name, an input and the whole output`, cases.length > 0 && cases.every(c => c.name && c.input && c.expect))
for (const c of cases) {
  let got
  try { got = suggest(structuredClone(c.input)) } catch (e) { got = `threw ${e.message}` }
  check(`case ${c.name}`, isDeepStrictEqual(got, c.expect), got)
}
check('no case input was changed by running it', cases.every((c, i) => { suggest(c.input); return isDeepStrictEqual(c.input, pristine[i].input) }))

// ---------- the rules the cases lean on ----------
const first = cases[0]
const noReplace = structuredClone(first.input)
delete noReplace.replace
check('replace missing means on', isDeepStrictEqual(suggest(noReplace), suggest({ ...structuredClone(first.input), replace: true })) && suggest(noReplace).players.length > 0)
check('replace only off when exactly false', suggest({ ...structuredClone(first.input), replace: null }).players.length > 0 && suggest({ ...structuredClone(first.input), replace: false }).players.length === 0)
let threw = null
try { suggest({ ...structuredClone(first.input), fill: 'Packers' }) } catch (e) { threw = e.message }
check('a fill that isn’t one of the teams throws', /fill must be one of the teams/.test(threw || ''), threw)
check('the fill can be either team', suggest({ ...structuredClone(first.input), fill: 'Lions' }).fill === 'Lions' && suggest({ ...structuredClone(first.input), fill: 'Bears' }).note === 'That side already sends more')
check('the band and the pick limit', BAND_PERCENT === 5 && MAX_PICKS === 5)
check('even: inside 5% of the bigger, both empty, not past it', even(950, 1000) && even(0, 0) && !even(949, 1000) && even(1000, 950) && !even(0, 1))

// ---------- tenths: round half up, the way Python's own tenths does it (checked against the bot's) ----------
const TENTHS = [[0.05, 1], [0.15, 2], [0.25, 3], [0.049999, 0], [0.04, 0], [12.35, 124], [99.95, 1000], [-0.25, -2], [-0.05, 0], [-0.04, 0],
  [0.5, 5], [1.005, 10], [2.675, 27], [0.49999999999999994, 5], [1234.56, 12346], [null, 0]]
check('tenths: half up, negatives, unknown is 0', TENTHS.every(([v, t]) => Object.is(tenths(v), t)), TENTHS.map(([v]) => tenths(v)))
check('tenths: missing is 0, a non-number throws', tenths(undefined) === 0 && (() => { try { tenths(NaN); return false } catch { return true } })())

// ---------- what MC is worth: the bot's numbers exactly ----------
// balance.js counts MC with trades.js's mcValue, which rounds like the bot's mc_value (Python's round(x, 1)); see
// trades.test.mjs for the amounts where Math.round(x * 10) / 10 would be a tenth off. [MC, tenths(mc_value(MC))]:
const MC = [[1, 41], [2, 82], [17, 422], [20, 490], [25, 700], [30, 960], [35, 1360], [50, 1900], [75, 2175], [100, 2450], [125, 3100],
  [150, 4200], [165, 4530], [175, 4750], [185, 4970], [200, 5300], [225, 5950], [250, 6600], [325, 10000], [362, 11480], [400, 13000],
  [401, 13040], [500, 17000], [1000, 37000]]
check('MC: tenths of the bot’s mc_value, at the table’s rows, between them and past the top', MC.every(([m, t]) => tenths(mcValue(m)) === t),
  MC.filter(([m, t]) => tenths(mcValue(m)) !== t).map(([m]) => [m, tenths(mcValue(m))]))
check('MC: nothing, junk', [0, -5, 'x', null, undefined, NaN].every(m => mcValue(m) === 0))

// ---------- the note's gap: one decimal under 10, then whole units, half up, thousands commas ----------
// units() writes a gap in tenths as fmtValue (src/lib/format.ts) writes a value; the strings are the bot's _units.
check('units: under 10 keeps one decimal, none is 0', [4, 59, 50, 99, 0, -59].map(units).join('|') === '0.4|5.9|5.0|9.9|0|-5.9', [4, 59, 50, 99, 0, -59].map(units))
check('units: from 10 up, whole units half up with commas', [1200, 1105, 1104, 25000, 12345, 100, 105].map(units).join('|') === '120|111|110|2,500|1,235|10|11', [1200, 1105, 1104, 25000, 12345, 100, 105].map(units))
const lone = value => ({
  teams: ['Bears', 'Lions'], sides: { Bears: { players: ['1'], picks: [], mc: 0 }, Lions: { players: [], picks: [], mc: 0 } },
  fill: null, replace: true, players: [{ id: '1', name: 'x', team: 'Bears', pos: 'QB', group: 'QB', ovr: 99, value, rookie: false }], picks: [], locked: [],
})
let r = suggest(lone(1234567.85))
check('the note: thousands commas, half up', r.note === 'Still leans Lions by 1,234,568' && r.before.Bears === 1234567.9 && r.before.Lions === 0, r)
check('the note: 999.95 and 999.94 both say 1,000 (whole units, rounded from tenths)', suggest(lone(999.95)).note === 'Still leans Lions by 1,000' && suggest(lone(999.94)).note === 'Still leans Lions by 1,000')
check('the note: a million', suggest(lone(1000000)).note === 'Still leans Lions by 1,000,000')
check('the note: a gap under 10 keeps its decimal', suggest(lone(5.9)).note === 'Still leans Lions by 5.9' && suggest(lone(0.4)).note === 'Still leans Lions by 0.4', suggest(lone(5.9)).note)

// ---------- picks tried in plain text order ----------
const texty = lone(1000)
texty.picks = [{ key: '2029-2-Lions', owner: 'Lions', value: 960 }, { key: '2029-10-Lions', owner: 'Lions', value: 960 }, { key: '2029-1-Lions', owner: 'Lions', value: 100 }]
r = suggest(texty)
check('picks: sorted as text ("2029-10" before "2029-2"), the first of two equal sets wins', isDeepStrictEqual(r.picks, ['2029-10-Lions']) && r.note === 'Even' && r.after.Lions === 960, r)

// ---------- how long: a big pool, the most picks, and no set inside the band ----------
const big = lone(100000)
big.picks = Array.from({ length: 30 }, (_, i) => ({ key: `K${String(i + 1).padStart(2, '0')}`, owner: 'Lions', value: 11 + i }))
const t0 = performance.now()
r = suggest(big)
const ms = performance.now() - t0
check('30 picks, room 5, nothing inside the band: the 5 closest, as the bot says', isDeepStrictEqual(r.picks, ['K26', 'K27', 'K28', 'K29', 'K30']) && r.after.Lions === 190 && r.note === 'Still leans Lions by 99,810', r)
check(`30 picks, room 5, nothing inside the band: well under a second (${ms.toFixed(0)} ms)`, ms < 1000, ms)

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
