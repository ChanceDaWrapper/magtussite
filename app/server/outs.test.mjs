// node app/server/outs.test.mjs      Checks the out list the bot publishes, the "CPU until Wk N" label and the fixed
// CPU odds (90/10, 50/50), and the /api/outs function with stand-ins for the bot's records. Nothing real is touched.
import { outs as outsFn } from '../functions/api/outs.js'
import { applyCpuOdds, cpuThatWeek, fixedHwp, outLabel, outsView } from './outs.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// ---------- the list ----------
const doc = { at: 1, outs: [
  { team: 'Lions', since_week: 8, return_week: 12, user_id: 13, name: 'Sam' },
  { team: 'Texans', since_week: 8, return_week: null },
  { team: 'Lions', since_week: 9, return_week: 14 },
  { team: '', since_week: 1 }, null, { team: 'Bears', since_week: 'x', return_week: 40 },
] }
const list = outsView(doc)
check('only team, since and back get through', JSON.stringify(list) === JSON.stringify([
  { team: 'Lions', since: 8, back: 12 }, { team: 'Texans', since: 8, back: null }, { team: 'Bears', since: null, back: null }]), list)
check('no ids or names', !JSON.stringify(list).includes('Sam') && !JSON.stringify(list).includes('13'), list)
check('nothing, or nonsense: an empty list', outsView(null).length === 0 && outsView({ outs: 'x' }).length === 0 && outsView(undefined).length === 0)

// ---------- the label ----------
check('label with a return week', outLabel('Lions', list) === 'CPU until Wk 12')
check('label without one', outLabel('Texans', list) === 'CPU')
check('label for a team not out', outLabel('Giants', list) === null)

// ---------- the rule ----------
const owners = { Lions: 'Sam', Texans: 'Tex', Giants: 'Gio', Cowboys: 'Cal', Raiders: '', Saints: '' }
check('out until Wk 12: CPU in Wk 11, not in Wk 12', cpuThatWeek('Lions', 11, owners, list) && !cpuThatWeek('Lions', 12, owners, list))
check('no return week: CPU all season', cpuThatWeek('Texans', 18, owners, list))
check('no owner: CPU', cpuThatWeek('Raiders', 1, owners, list))
check('person vs person: the model stands', fixedHwp('Giants', 'Cowboys', 13, owners, list) === null)
check('home person vs away CPU: 90%', fixedHwp('Giants', 'Raiders', 13, owners, list) === 0.9)
check('home CPU vs away person: 10%', fixedHwp('Raiders', 'Giants', 13, owners, list) === 0.1)
check('out vs person: 10% / 90%', fixedHwp('Lions', 'Giants', 11, owners, list) === 0.1 && fixedHwp('Giants', 'Lions', 11, owners, list) === 0.9)
check('CPU vs CPU: 50/50', fixedHwp('Raiders', 'Saints', 13, owners, list) === 0.5 && fixedHwp('Lions', 'Raiders', 11, owners, list) === 0.5)
check('back by then: the model stands', fixedHwp('Lions', 'Giants', 12, owners, list) === null)

const league = {
  teams: Object.entries(owners).map(([name, owner]) => ({ name, owner })),
  games: [
    { id: 1, week: 13, status: 'upcoming', home: 'Giants', away: 'Raiders', line: { spread: 3, hp: 24, ap: 21, hwp: 0.6 } },
    { id: 2, week: 11, status: 'upcoming', home: 'Lions', away: 'Cowboys', line: { spread: -3, hp: 20, ap: 23, hwp: 0.4 } },
    { id: 3, week: 12, status: 'upcoming', home: 'Lions', away: 'Cowboys', line: { spread: 3, hp: 24, ap: 21, hwp: 0.61 } },
    { id: 4, week: 9, status: 'final', home: 'Giants', away: 'Raiders', line: { spread: 3, hp: 24, ap: 21, hwp: 0.6 } },
    { id: 5, week: 13, status: 'upcoming', home: 'Saints', away: 'Raiders', line: { spread: 0, hp: 20, ap: 20, hwp: 0.55 } },
    { id: 6, week: 13, status: 'upcoming', home: 'Giants', away: 'Cowboys' },
  ],
}
applyCpuOdds(league, list)
const hwp = id => league.games.find(g => g.id === id).line?.hwp
check('upcoming human vs CPU becomes 90%', hwp(1) === 0.9 && league.games[0].line.spread === 3, league.games[0])
check('out owner this week: 10%', hwp(2) === 0.1)
check('back that week: untouched', hwp(3) === 0.61)
check('a played game keeps its line', hwp(4) === 0.6)
check('CPU vs CPU: 50%', hwp(5) === 0.5)
check('a game with no line stays without one', league.games[5].line === undefined)

// ---------- /api/outs ----------
const io = { kept: (_n, _s, make) => make(), doc: async (_env, kind, id) => (kind === 'activity_outs' && id === 'current' ? doc : null) }
let r = await outsFn(new Request('https://x/api/outs'), { MONGODB_URI_READONLY: 'x' }, io)
let body = await r.json()
check('the function answers with the clean list', r.status === 200 && body.connected && body.outs.length === 3 && !JSON.stringify(body).includes('Sam'), body)
r = await outsFn(new Request('https://x/api/outs'), {}, io)
body = await r.json()
check('not connected: nobody out, no failure', r.status === 200 && !body.connected && body.outs.length === 0, body)
r = await outsFn(new Request('https://x/api/outs'), { MONGODB_URI_READONLY: 'x' }, { ...io, doc: async () => { throw new Error('down') } })
body = await r.json()
check('the read fails: nobody out, no failure', r.status === 200 && body.outs.length === 0, body)

console.log(failed ? `\n${failed} FAILED` : '\nAll checks passed!')
process.exit(failed ? 1 : 0)
