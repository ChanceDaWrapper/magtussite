// node app/server/league.test.mjs      Who runs each team and who holds each pick, as the site reads them from the bot
// (owners, picks, teamOf and whoIs in bot.js), the Admin page's requests and its pick file (league.js), and the
// /api/league function. Stand-ins for the databases: nothing here touches a real service.
import { readFileSync } from 'node:fs'
import { league } from '../functions/api/league.js'
import { ownerRows, owners, picks, teamOf, whoIs } from './bot.js'
import { LEAGUE_RATE_LIMIT, applyLedger, checkLeague, leagueView, pickDiff, pickSummary, readPickFile, slotTeams } from './league.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

const MIKE = '123456789012345678', SAM = '223456789012345678', AL = '323456789012345678'

// ---------- the bot's records ----------
const stints = [
  { team_name: 'Bears', discord_id: MIKE, discord_name: 'Bears | Mike', ended_at: null },
  { team_name: 'Lions', discord_id: SAM, discord_name: 'Lions | Sam', ended_at: null },
  { team_name: 'Lions', discord_id: AL, discord_name: 'Al', ended_at: '2026-12-01T00:00:00Z' },   // an old one
  { team_name: 'Jets', discord_id: null, ended_at: null },                                           // half-written
]
const docs = async (env, kind) => { if (kind !== 'team_stint') throw new Error(kind); return stints }
const o = await owners({}, docs)
check('owners: open stints only, ids as text', JSON.stringify(o) === JSON.stringify({ Bears: MIKE, Lions: SAM }), o)
const rows = await ownerRows({}, docs)
check('ownerRows: with the Discord name the bot saved', rows.Lions.name === 'Lions | Sam' && rows.Bears.discord_id === MIKE && !rows.Jets, rows)
const ledgerDoc = { years: [2029, 2030, 2031], imported_at: 100, imported_by: 'Chance (website)', version: 3,
  picks: { '2029-7-Broncos': { owner: 'Patriots', confirmed: true }, '2030-1-Bears': { owner: 'Lions', confirmed: false } } }
let asked = null
const ld = await picks({}, async (env, kind, id) => { asked = [kind, id]; return ledgerDoc })
check('picks: the one ledger document', asked.join() === 'pick_ledger,current' && ld === ledgerDoc)

// ---------- a member's team ----------
check('the bot says Mike runs the Bears: the Bears, whatever the site’s copy says', teamOf(MIKE, 'Jets', o) === 'Bears' && teamOf(MIKE, null, o) === 'Bears')
check('a stale link to a team the bot has someone else on: no team', teamOf(AL, 'Lions', o) === null)
check('a team the bot has nobody on yet: the site’s copy stands (case aside)', teamOf(AL, 'Jets', o) === 'Jets' && teamOf(AL, 'lions', o) === null)
check('no team anywhere: none', teamOf(AL, null, o) === null && teamOf(null, null, o) === null)
check('the bot not connected, unreachable or with nobody assigned: the site’s copy', teamOf(MIKE, 'Jets', null) === 'Jets' && teamOf(MIKE, 'Jets', {}) === 'Jets')

const ENV = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon', MONGODB_URI_READONLY: 'mongodb://ro', MONGODB_URI_INBOX: 'mongodb://in' }
const member = (team, extra = {}) => ({ id: 'm1', discord_id: MIKE, username: 'Mike', team, role: 'member', perms: [], ...extra })
const sync = row => async () => Response.json(row)
const req = new Request('https://site.test/x', { headers: { Authorization: 'Bearer t' } })
let w = await whoIs(req, ENV, { fetch: sync(member('Jets')) })
check('whoIs with no owners in io: the site’s copy, as before', w.me.team === 'Jets', w)
w = await whoIs(req, ENV, { fetch: sync(member('Jets')), owners: async () => o })
check('whoIs with the bot’s owners: the bot’s team', w.me.team === 'Bears', w)
w = await whoIs(req, ENV, { fetch: sync(member('Jets')), owners: async () => { throw new Error('down') } })
check('whoIs when the bot’s database is down: the site’s copy, and it still signs in', w.me && w.me.team === 'Jets', w)
w = await whoIs(req, ENV, { fetch: sync({ ...member('Lions'), discord_id: AL }), owners: async () => o })
check('whoIs: a stale Lions link loses to the bot’s owner', w.me.team === null, w)

// ---------- the Admin page's requests ----------
const admin = { id: 'a', discordId: MIKE, role: 'admin', perms: [] }
const membersMgr = { id: 'b', discordId: SAM, role: 'member', perms: ['members.manage'] }
const fan = { id: 'c', discordId: AL, role: 'member', perms: [] }
let c = checkLeague('team.assign', { team: ' Bears ', discord_id: SAM, extra: 1 }, admin)
check('team.assign: trimmed, only what the bot reads', JSON.stringify(c.payload) === JSON.stringify({ team: 'Bears', discord_id: SAM }), c)
check('team.assign with members.manage: allowed', !!checkLeague('team.assign', { team: 'Bears', discord_id: SAM }, membersMgr).payload)
c = checkLeague('team.assign', { team: 'Bears', discord_id: SAM }, fan)
check('a member without members.manage: refused here (and by the bot)', c.status === 403, c)
check('a Discord id that isn’t one: refused', checkLeague('team.assign', { team: 'Bears', discord_id: '12ab' }, admin).status === 400)
check('a Discord id is 17 to 20 digits, as the message says', ['1'.repeat(16), '1'.repeat(21)].every(id => checkLeague('team.assign', { team: 'Bears', discord_id: id }, admin).status === 400)
  && ['1'.repeat(17), '1'.repeat(20)].every(id => !!checkLeague('team.assign', { team: 'Bears', discord_id: id }, admin).payload)
  && /17 to 20 digits/.test(checkLeague('team.assign', { team: 'Bears', discord_id: '1'.repeat(16) }, admin).error))
check('a number as the id (too long for JS): refused unless it’s text of digits', checkLeague('team.assign', { team: 'Bears', discord_id: SAM }, admin).payload.discord_id === SAM)
check('no team: refused', checkLeague('team.unassign', { team: '' }, admin).status === 400 && checkLeague('team.unassign', { team: '<script>' }, admin).status === 400)
check('team.unassign', checkLeague('team.unassign', { team: 'Lions' }, admin).payload.team === 'Lions')
check('picks need picks.manage, not members.manage', checkLeague('picks.set', { key: '2029-7-Broncos', owner: 'Patriots', reason: 'x' }, membersMgr).status === 403
  && !!checkLeague('picks.set', { key: '2029-7-Broncos', owner: 'Patriots', reason: 'x' }, { ...fan, perms: ['picks.manage'] }).payload)
check('picks.set: a key that isn’t one, a missing reason, a long reason', checkLeague('picks.set', { key: '2029-8-Broncos', owner: 'Patriots', reason: 'x' }, admin).status === 400
  && checkLeague('picks.set', { key: '2029-7-Broncos', owner: 'Patriots', reason: ' ' }, admin).status === 400
  && checkLeague('picks.set', { key: '2029-7-Broncos', owner: 'Patriots', reason: 'x'.repeat(301) }, admin).status === 400)
check('picks.set: 49ers keys are fine', !!checkLeague('picks.set', { key: '2029-1-49ers', owner: 'Bears', reason: 'x' }, admin).payload)
c = checkLeague('picks.import', { rows: [{ year: '2029', round: 7, pick: 194, orig: 'Broncos', owner: 'Patriots', junk: 1 }, { year: 2030, round: 1, orig: 'Bears', owner: 'Bears' }] }, admin)
check('picks.import: rows cleaned to what the bot reads, a missing pick number left out', JSON.stringify(c.payload.rows) === JSON.stringify([{ year: 2029, round: 7, pick: 194, orig: 'Broncos', owner: 'Patriots' }, { year: 2030, round: 1, orig: 'Bears', owner: 'Bears' }]), c)
check('picks.import: an incomplete row, no rows, too many rows', checkLeague('picks.import', { rows: [{ year: 2029, round: 1, orig: 'Bears' }] }, admin).status === 400
  && checkLeague('picks.import', { rows: [] }, admin).status === 400 && checkLeague('picks.import', { rows: Array(700).fill({ year: 2029, round: 1, orig: 'Bears', owner: 'Bears' }) }, admin).status === 400)
check('an action the Admin page doesn’t have: refused', checkLeague('offer.new', {}, admin).status === 400)

const LEAGUE = ['Bears', 'Buccaneers', 'Commanders', '49ers']
const trade = { team_a: ' Commanders', team_b: 'Buccaneers', a_sends: ['2029-1-Commanders', '2029-2-Bears '], b_sends: ['2029-1-Buccaneers'], reason: ' Approved in Neon ', extra: 1 }
const refused = (change, teams = LEAGUE) => checkLeague('picks.transfer', { ...trade, ...change }, admin, teams).status === 400
c = checkLeague('picks.transfer', trade, admin, LEAGUE)
check('picks.transfer: trimmed, only what the bot reads', JSON.stringify(c.payload) === JSON.stringify({ team_a: 'Commanders', team_b: 'Buccaneers', a_sends: ['2029-1-Commanders', '2029-2-Bears'], b_sends: ['2029-1-Buccaneers'], reason: 'Approved in Neon' }), c)
check('picks.transfer needs picks.manage', checkLeague('picks.transfer', trade, membersMgr).status === 403 && !!checkLeague('picks.transfer', trade, { ...fan, perms: ['picks.manage'] }).payload)
check('picks.transfer: one side can send nothing', !!checkLeague('picks.transfer', { ...trade, b_sends: [] }, admin, LEAGUE).payload)
check('picks.transfer: two different teams from the league (any case)', refused({ team_b: 'commanders' }) && refused({ team_b: 'Rams' }) && refused({ team_a: '' })
  && !!checkLeague('picks.transfer', { ...trade, team_b: 'BUCCANEERS' }, admin, LEAGUE).payload)
check('picks.transfer: keys well-formed, for a team in the league', refused({ a_sends: ['2029-8-Commanders'] }) && refused({ a_sends: ['2029 1.23'] })
  && refused({ a_sends: ['2029-1-Rams'] }) && refused({ a_sends: [7] }) && refused({ a_sends: '2029-1-Commanders' }) && refused({ b_sends: undefined })
  && !!checkLeague('picks.transfer', { ...trade, a_sends: ['2029-1-49ers'] }, admin, LEAGUE).payload)
check('picks.transfer: without the league list, the shape only (the bot checks the teams)', !!checkLeague('picks.transfer', { ...trade, team_b: 'Rams' }, admin).payload)
check('picks.transfer: 1 to 20 picks, each once and on one side', refused({ a_sends: [], b_sends: [] })
  && refused({ a_sends: [1, 2, 3, 4, 5, 6, 7].map(n => `2030-${n}-Commanders`).concat([1, 2, 3, 4, 5, 6, 7].map(n => `2031-${n}-Commanders`)), b_sends: [1, 2, 3, 4, 5, 6, 7].map(n => `2030-${n}-Buccaneers`) })
  && refused({ a_sends: ['2029-1-Commanders', '2029-1-commanders'] }) && refused({ b_sends: ['2029-1-commanders'] })
  && !!checkLeague('picks.transfer', { ...trade, a_sends: [1, 2, 3, 4, 5, 6, 7].map(n => `2030-${n}-Commanders`).concat([1, 2, 3, 4, 5, 6, 7].map(n => `2031-${n}-Commanders`)), b_sends: [1, 2, 3, 4, 5, 6].map(n => `2030-${n}-Buccaneers`) }, admin, LEAGUE).payload)
check('picks.transfer: a reason, up to 200 characters', refused({ reason: '  ' }) && refused({ reason: 'x'.repeat(201) }) && !!checkLeague('picks.transfer', { ...trade, reason: 'x'.repeat(200) }, admin).payload)

// ---------- what GET shows ----------
let v = leagueView(rows, ledgerDoc, null)
check('signed out: owners by name only, no Discord ids', v.owners.Bears.name === 'Bears | Mike' && !JSON.stringify(v).includes(MIKE) && v.picks.importedBy === null, v)
v = leagueView(rows, ledgerDoc, admin)
check('signed in: with Discord ids', v.owners.Bears.discord_id === MIKE && v.picks.importedBy === 'Chance (website)', v)
check('picks: every owner, which aren’t confirmed', v.picks.owners['2029-7-Broncos'] === 'Patriots' && v.picks.unconfirmed.join() === '2030-1-Bears' && v.picks.years.join() === '2029,2030,2031', v.picks)
check('no ledger yet: picks null', leagueView(rows, null, null).picks === null)

// ---------- the pick file ----------
const ABBR = { DEN: 'Broncos', NE: 'Patriots', AZ: 'Cardinals', CHI: 'Bears' }
let f = readPickFile('\uFEFFowner_team,year,round,pick,from_abbr\r\nPatriots,2029,7,194,DEN\nBears,2029,1,3,\n\nCardinals,2030,2,,az\n', ABBR)
check('the file: from_abbr names the original team, blank is the owner’s own', f.problems.length === 0 && JSON.stringify(f.rows) === JSON.stringify([
  { year: 2029, round: 7, pick: 194, orig: 'Broncos', owner: 'Patriots' }, { year: 2029, round: 1, pick: 3, orig: 'Bears', owner: 'Bears' }, { year: 2030, round: 2, orig: 'Cardinals', owner: 'Cardinals' }]), f)
f = readPickFile('owner_team,year,round,pick,from_abbr\nPatriots,2029,7,194,XYZ\nBears,2029,,3,\n', ABBR)
check('the file: an unknown abbreviation and an incomplete line are named by line', f.rows.length === 0 && /Line 2: XYZ/.test(f.problems[0]) && /Line 3/.test(f.problems[1]), f)
check('the file: no owner_team column', /owner_team/.test(readPickFile('team,year\nx,1', ABBR).problems[0]))
check('the file: an orig column is used as is', readPickFile('owner_team,year,round,orig\nPatriots,2029,7,Broncos', ABBR).rows[0].orig === 'Broncos')
let s = pickSummary([{ year: 2029, round: 7, pick: 194, orig: 'Broncos' }, { year: 2029, round: 7, pick: 194, orig: 'broncos' }, { year: 2029, round: 1, pick: 40, orig: 'Bears' }])
check('the preview: rows per year, a pick twice, an overall pick twice, a pick outside its round', s.perYear[2029] === 3 && s.problems.length === 3, s)
const d = pickDiff([{ year: 2029, round: 7, orig: 'Broncos', owner: 'Patriots' }, { year: 2029, round: 1, orig: 'Bears', owner: 'Bears' }], k => ({ '2029-1-Bears': 'Lions' })[k])
check('the diff: what changes against what the site shows (a pick it has no owner for is its own team’s)', JSON.stringify(d) === JSON.stringify([{ key: '2029-1-Bears', from: 'Lions', to: 'Bears' }, { key: '2029-7-Broncos', from: 'Broncos', to: 'Patriots' }]), d)
check('slots: the first draft’s slot → team', slotTeams({ picks: [{ year: 2029, rnd: 1, slot: 5, orig: 'Bears' }, { year: 2030, rnd: 1, slot: 16, orig: 'Bears' }] }, 2029)[5] === 'Bears')

const tf = { draftYear: 2029, players: {}, picks: [{ year: 2029, rnd: 7, orig: 'Broncos', owner: 'Broncos', slot: 2, value: 1 }, { year: 2029, rnd: 1, orig: 'Bears', owner: 'Lions', slot: 1, value: 9 },
  { year: 2032, rnd: 1, orig: 'Bears', owner: 'Jets', slot: 16, value: 3 }] }
const led = { years: [2029, 2030, 2031], owners: { '2029-7-Broncos': 'Patriots' } }
const merged = applyLedger(tf, led)
check('trade.json under the ledger: its owner, the original team for a pick it doesn’t list, slots and values kept',
  merged.picks[0].owner === 'Patriots' && merged.picks[1].owner === 'Bears' && merged.picks[0].slot === 2 && merged.picks[1].value === 9, merged.picks)
check('…a draft the ledger doesn’t cover keeps trade.json’s owner, and the file itself is untouched', merged.picks[2].owner === 'Jets' && tf.picks[0].owner === 'Broncos')
check('no ledger: the file as it is', applyLedger(tf, null) === tf && applyLedger(null, led) === null)
const seeded = applyLedger({ ...tf, picks: [...tf.picks, { year: 2032, rnd: 2, orig: 'Bears', owner: 'Jets', slot: 16, value: 2 }] },
  { years: [2029, 2030, 2031], owners: { '2032-1-Bears': 'Lions' } })
check('…a pick an approved trade moved in a draft the ledger doesn’t cover is the ledger’s; the rest of that draft stays trade.json’s (the bot’s rule)',
  seeded.picks[2].owner === 'Lions' && seeded.picks[3].owner === 'Jets', seeded.picks)

// ---------- the real first import, if it's here (kept out of the repo: tests/private in the bot) ----------
const REAL = process.env.PICKS_IMPORT
if (REAL) {
  const league = JSON.parse(readFileSync(new URL('../public/data/m27/s2/league.json', import.meta.url), 'utf8'))
  const abbr = Object.fromEntries(league.teams.map(t => [t.abbr, t.name]))
  const file = readFileSync(REAL, 'utf8').split(/\r?\n/).map(l => l.split(',').slice(0, 5).join(',')).join('\n')
  const got = readPickFile(file, abbr)
  check('the real file reads with the site’s abbreviations: 448 rows, no problems', got.rows.length === 448 && got.problems.length === 0 && pickSummary(got.rows).problems.length === 0, got.problems)
  const trade = JSON.parse(readFileSync(new URL('../public/data/m27/s2/trade.json', import.meta.url), 'utf8'))
  const now = new Map(trade.picks.map(p => [`${p.year}-${p.rnd}-${p.orig}`, p.owner]))
  const diff = pickDiff(got.rows, k => now.get(k))
  check('…and it changes 30 owners against trade.json, the Broncos’ 7th among them', diff.length === 30 && diff.some(x => x.key === '2029-7-Broncos' && x.to === 'Patriots'), diff.length)
  const slots = slotTeams(trade, 2029)
  check('…every 2029 row’s original team sits at its slot in trade.json', got.rows.filter(r => r.year === 2029).every(r => slots[r.pick - 32 * (r.round - 1)] === r.orig))
}

// ---------- the function ----------
const tokens = { 'tok-admin': { id: 'a', discord_id: MIKE, username: 'Chance', team: null, role: 'admin', perms: [] },
  'tok-fan': { id: 'c', discord_id: AL, username: 'Al', team: null, role: 'member', perms: [] },
  'tok-nodiscord': { id: 'd', discord_id: null, username: 'x', team: null, role: 'admin', perms: [] } }
const NFL = ['Bears', 'Buccaneers', 'Commanders', ...Array.from({ length: 29 }, (_, i) => `Team ${i + 1}`)]
function world({ recent = 0, down = null, teams = NFL } = {}) {
  const seen = { added: [], counted: null, kept: [] }
  return {
    seen,
    fetch: async (url, init) => {
      const m = tokens[init.headers.Authorization.slice(7)]
      return m ? Response.json(m) : new Response('{}', { status: 401 })
    },
    owners: async () => o,
    kept: async (name, seconds, make) => { seen.kept.push(name); return make() },
    ownerRows: async () => { if (down === 'owners') throw new Error('down'); return rows },
    ledger: async () => { if (down === 'picks') throw new Error('down'); return ledgerDoc },
    teams: async () => { if (down === 'teams') throw new Error('down'); return teams },
    add:async (env, row) => { if (down === 'save') throw Object.assign(new Error('nope'), { name: 'MongoServerError', codeName: 'Unauthorized' }); seen.added.push(row); return 'a1b2c3d4e5f60718293a4b5c' },
    count: async (env, did, since) => { if (down === 'read') throw new Error('x'); seen.counted = [did, since]; return recent },
  }
}
const ask = async (token, io = world(), env = ENV, init = {}, q = '') => {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) }
  const r = await league(new Request(`https://site.test/api/league${q}`, { ...init, headers }), env, io)
  return { status: r.status, body: await r.json(), io }
}
const post = (body, token = 'tok-admin', io = world(), env = ENV) => ask(token, io, env, { method: 'POST', body: JSON.stringify(body) })

let r = await ask(null)
check('GET signed out: owners and picks, no ids, cached at the edge', r.status === 200 && r.body.owners.Lions.name === 'Lions | Sam' && !JSON.stringify(r.body).includes(SAM)
  && r.body.picks.owners['2029-7-Broncos'] === 'Patriots' && r.io.seen.kept.join() === 'league-owners,league-picks', r)
r = await ask('tok-admin')
check('GET signed in: ids too', r.status === 200 && r.body.owners.Lions.discord_id === SAM && r.body.signedIn, r)
r = await ask(null, world(), ENV, {}, '?fresh=1')
check('GET fresh: past the cache', r.status === 200 && r.io.seen.kept.length === 0, r)
r = await ask(null, world({ down: 'picks' }))
check('GET with the ledger unreadable: says which', r.status === 502 && /draft picks/.test(r.body.message), r)
r = await ask(null, world(), { ...ENV, MONGODB_URI_READONLY: '' })
check('not connected: says what’s missing', r.status === 503 && r.body.setup, r)

r = await post({ action: 'team.assign', payload: { team: 'Bears', discord_id: SAM } })
check('POST team.assign: filed under the asker’s Discord id, checked payload', r.status === 200 && r.io.seen.added.length === 1 && r.io.seen.added[0].by_discord_id === MIKE
  && r.io.seen.added[0].action === 'team.assign' && r.io.seen.added[0].payload.discord_id === SAM && r.io.seen.added[0].status === 'new', r)
r = await post({ action: 'team.assign', payload: { team: 'Bears', discord_id: SAM } }, 'tok-fan')
check('POST by a member without the permission: refused, nothing filed', r.status === 403 && r.io.seen.added.length === 0, r)
r = await post({ action: 'team.assign', payload: { team: 'Bears', discord_id: SAM } }, null)
check('POST signed out: refused', r.status === 401 && r.io.seen.added.length === 0, r)
r = await post({ action: 'picks.import', payload: { rows: [{ year: 2029, round: 1, orig: 'Bears', owner: 'Bears' }] } }, 'tok-nodiscord')
check('POST with no Discord account: the bot couldn’t check, so refused', r.status === 403 && r.io.seen.added.length === 0, r)
r = await post({ action: 'team.unassign', payload: { team: 'Lions' } }, 'tok-admin', world({ recent: LEAGUE_RATE_LIMIT }))
check('POST past the rate limit: refused', r.status === 429 && r.io.seen.added.length === 0, r)
r = await post({ action: 'team.unassign', payload: { team: 'Lions' } }, 'tok-admin', world({ down: 'save' }))
check('POST when the insert fails: names the step and the reason, never the connection string', r.status === 502 && /site_inbox insert user: MongoServerError Unauthorized/.test(r.body.message) && !/mongodb:/.test(r.body.message), r)
r = await post({ action: 'team.unassign', payload: { team: 'Lions' } }, 'tok-admin', world({ down: 'read' }))
check('POST when the count fails: names that step', r.status === 502 && /read-only database user/.test(r.body.message), r)
r = await post({ action: 'team.unassign', payload: { team: 'Lions' } }, 'tok-admin', world(), { ...ENV, MONGODB_URI_INBOX: '' })
check('POST with no inbox user: says what’s missing', r.status === 503 && /MONGODB_URI_INBOX/.test(r.body.message), r)
r = await post({ action: 'picks.transfer', payload: trade })
check('POST picks.transfer: filed with the checked payload', r.status === 200 && r.io.seen.added[0]?.action === 'picks.transfer'
  && r.io.seen.added[0].payload.a_sends.join() === '2029-1-Commanders,2029-2-Bears' && r.io.seen.added[0].payload.reason === 'Approved in Neon', r)
r = await post({ action: 'picks.transfer', payload: { ...trade, team_b: 'Rams', b_sends: [] } })
check('POST picks.transfer: a team not in the bot’s list is refused, nothing filed', r.status === 400 && r.io.seen.added.length === 0, r)
r = await post({ action: 'picks.transfer', payload: { ...trade, team_b: 'Rams', b_sends: [] } }, 'tok-admin', world({ down: 'teams' }))
const short = await post({ action: 'picks.transfer', payload: { ...trade, team_b: 'Rams', b_sends: [] } }, 'tok-admin', world({ teams: ['Bears'] }))
check('POST picks.transfer: with the list unreadable or incomplete, the bot does the team check', r.status === 200 && short.status === 200, [r, short])
r = await post({ action: 'picks.transfer', payload: trade }, 'tok-fan')
check('POST picks.transfer without the permission: refused', r.status === 403 && r.io.seen.added.length === 0, r)

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
