// node app/server/trades.test.mjs      Checks the trade rules and the /api/trades function with stand-ins for the
// database and the bot's records. Nothing here touches a real service.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BSON, Long } from 'mongodb'
import { trades } from '../functions/api/trades.js'
import { kept, plain } from './bot.js'
import { BUILD_HOURS, MC_PICKS, MC_POINTS, gone, inTrade, isDraft, lean, madeInGame, mcPick, mcValue, rolesOf, sight, tradeList, tradeView } from './trades.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// ---------- the table is the bot's file ----------
// mc_table.json is a byte-identical copy of the bot's bot/data/mc_table.json (the one place the table is changed).
// Line endings ignored: Windows checkouts of this repo turn LF into CRLF, the bot's repo pins LF.
const ownTable = fileURLToPath(new URL('./mc_table.json', import.meta.url))
const botTable = process.env.MAGTUS_BOT_MC_TABLE || fileURLToPath(new URL('../../../../Misc/Magtus Bot/bot/data/mc_table.json', import.meta.url))
const lf = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
if (fs.existsSync(botTable)) check('mc_table.json is identical to the bot’s mc_table.json (line endings aside)', lf(ownTable) === lf(botTable))
else console.log(`SKIP  byte-identical check: the bot's file isn't at ${botTable} (set MAGTUS_BOT_MC_TABLE to its path)`)
check('MC: the table has the commissioner’s 13 picks and 14 anchors, both read from the JSON', MC_PICKS.length === 13 && MC_POINTS.length === 14 && MC_POINTS[0].join() === '0,0' && MC_POINTS.at(-1).join() === '400,1300', [MC_PICKS.length, MC_POINTS.length])
check('MC: every anchor’s MC is a pick row’s MC, in order', MC_POINTS.slice(1).map(p => p[0]).join() === MC_PICKS.map(r => r[0]).sort((a, b) => a - b).join())
const pickChart = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../src/lib/pick_chart.json', import.meta.url)), 'utf8'))
check('MC: each anchor is its pick row on the Jimmy Johnson chart (src/lib/pick_chart.json), the next draft at full value', MC_PICKS.every(([m, r, sl]) => MC_POINTS.find(p => p[0] === m)?.[1] === pickChart[(r - 1) * 32 + sl - 1]), MC_PICKS.map(([m, r, sl]) => [m, pickChart[(r - 1) * 32 + sl - 1]]))

// ---------- what MC is worth (the same answers as the bot's trades.mc_value) ----------
check('MC: the table’s own rows', [2, 20, 100, 250, 400].map(mcValue).join() === '8.2,49,245,660,1300', [2, 20, 100, 250, 400].map(mcValue))
check('MC: between two rows', mcValue(75) === 217.5 && mcValue(1) === 4.1 && mcValue(362.5) === 1150, [mcValue(75), mcValue(1), mcValue(362.5)])
check('MC: past the top row, the last slope', mcValue(500) === 1700, mcValue(500))
check('MC: nothing, junk', mcValue(0) === 0 && mcValue(-5) === 0 && mcValue('x') === 0 && mcValue(null) === 0)
// Python's round(x, 1) where Math.round(x * 10) / 10 is a tenth off. The numbers are the bot's own mc_value (trades.py).
// On the Jimmy Johnson chart no whole amount of MC is one of those; these halves and quarters are (0.5, 20.25, 54.5,
// 59.5, 99.5: Math.round would give 2.1, 50.1, 195, 200.5, 244.5).
const BOT_MC = [[0.5, 2], [1, 4.1], [3, 10.5], [10, 26.3], [17, 42.2], [20.25, 50], [54.5, 194.9], [59.5, 200.4], [60, 201], [75, 217.5], [99.5, 244.4],
  [165, 453], [175, 475], [185, 497], [225, 595], [362.5, 1150], [500, 1700], [999, 3696]]
check('MC: the bot’s own numbers, where Math.round would be 0.1 off (0.5, 20.25, 54.5, 59.5, 99.5)', BOT_MC.every(([m, v]) => mcValue(m) === v), BOT_MC.filter(([m, v]) => mcValue(m) !== v).map(([m]) => [m, mcValue(m)]))
check('MC: 17 is 42.2', mcValue(17) === 42.2, mcValue(17))
// What MC is about worth as a draft pick: the expected strings are the bot's own trades.mc_pick (run in Python), so both agree.
// (A sweep of 0 to 2000 MC was compared against the bot by hand when this was written.)
const BOT_PICKS = [[0, ''],[1, 'not worth a pick'],[2, 'about a mid 7th'],[3, 'about a mid 7th'],[10, 'about an early 6th'],[17, 'about an early 5th'],[19, 'about a late 4th'],[20, 'about a late 4th'],[24, 'about a mid 4th'],[25, 'about a mid 4th'],[29, 'about an early 4th'],[30, 'about an early 4th'],[34, 'about a late 3rd'],[35, 'about a late 3rd'],[49, 'about a mid 3rd'],[50, 'about a mid 3rd'],[75, 'about a mid 3rd'],[99, 'about an early 3rd'],[100, 'about an early 3rd'],[124, 'about a late 2nd'],[125, 'about a late 2nd'],[149, 'about a mid 2nd'],[150, 'about a mid 2nd'],[199, 'about an early 2nd'],[200, 'about an early 2nd'],[249, 'about a late 1st'],[250, 'about a late 1st'],[324, 'about a mid 1st'],[325, 'about a mid 1st'],[399, 'about an early 1st'],[400, 'about an early 1st'],[401, 'about an early 1st'],[450, 'about an early 1st'],[600, 'about the No. 1 pick'],[1000, 'about the No. 1 pick']]
check('MC pick: the bot’s own words at 35 amounts, 0 to 1000', BOT_PICKS.every(([m, s]) => mcPick(m) === s), BOT_PICKS.filter(([m, s]) => mcPick(m) !== s).map(([m]) => [m, mcPick(m)]))
check('MC pick: the spec’s examples', mcPick(50) === 'about a mid 3rd' && mcPick(400) === 'about an early 1st' && mcPick(25) === 'about a mid 4th' && mcPick(2) === 'about a mid 7th')
check('MC pick: junk and nothing give none, under the lowest row is not worth a pick', mcPick(0) === '' && mcPick(-5) === '' && mcPick('x') === '' && mcPick(null) === '' && mcPick(1) === 'not worth a pick' && mcPick(1.9) === 'not worth a pick')

// ---------- the bot's records ----------
const NOW = Math.floor(Date.now() / 1000), HOUR = 3600
const BEARS = '111111111111111111', JETS = '222222222222222222', VOTER = '333333333333333333'
const base = (over = {}) => ({
  id: 'T12', n: 12, status: 'pending', teams: ['Bears', 'Jets'], owners: { Bears: BEARS, Jets: JETS },
  sides: { Bears: { players: ['501', '502'], picks: ['2029-1-Bears'], mc: 100 }, Jets: { players: ['777'], picks: [], mc: 0 } },
  accepted: { Bears: true, Jets: true }, guild_id: 9, pending_channel_id: 8, pending_message_id: 7,
  votes: { [VOTER]: { vote: 'approve', name: 'Ann', reason: '', at: 20 }, 444: { vote: 'veto', name: 'Bo', reason: 'Too lopsided', at: 10 } },
  created_by: 'Faz', created_at: 1, submitted_at: 5, updated_at: 20,
  history: [{ at: 1, by: 'Faz', what: 'started' }, { at: 5, by: 'Faz', what: 'submitted' }], ...over,
})
const fan = { id: 'f', discordId: '999999999999999999', team: null, role: 'member', perms: [] }
const owner = { id: 'o', discordId: '555555555555555555', team: 'Lions', role: 'member', perms: [] }
const bears = { id: 'b', discordId: BEARS, team: null, role: 'member', perms: [] }
const jetsByTeam = { id: 'j', discordId: null, team: 'jets', role: 'member', perms: [] }
const admin = { id: 'a', discordId: '666666666666666666', team: null, role: 'admin', perms: [] }
const helper = { id: 'h', discordId: '777777777777777777', team: null, role: 'member', perms: ['mc.view'] }

// ---------- who sees what ----------
let v = tradeView(base(), null)
check('pending, signed out: shown', !!v && v.status === 'pending' && v.teams.join() === 'Bears,Jets', v)
check('pending, signed out: the count AND who voted which way, no history', v.votes.approve === 1 && v.votes.veto === 1 && v.votes.list.map(x => x.name + ':' + x.vote).join() === 'Bo:veto,Ann:approve' && v.votes.list[0].reason === 'Too lopsided' && v.history === null, v.votes)
check('pending: pieces by id, MC valued, no total yet', v.sides.Bears.players.map(p => p.id).join() === '501,502' && v.sides.Bears.picks[0].key === '2029-1-Bears'
  && v.sides.Bears.mc === 100 && v.sides.Bears.mcValue === 245 && v.sides.Bears.value === null && v.sides.Jets.mcValue === 0 && !v.frozen, v.sides)
check('no Discord ids leave the server', !JSON.stringify(v).includes(BEARS) && !JSON.stringify(tradeView(base(), admin)).includes(VOTER))
check('the committee’s post', v.post === 'https://discord.com/channels/9/8/7', v.post)
check('a decided trade links its result post: the committee’s is deleted', tradeView(base({ status: 'approved', result_channel_id: 6, result_message_id: 5 }), null).post === 'https://discord.com/channels/9/6/5'
  && tradeView(base({ status: 'vetoed', result_channel_id: 6, result_message_id: 5, pending_channel_id: undefined, pending_message_id: undefined }), null).post === 'https://discord.com/channels/9/6/5'
  && tradeView(base({ status: 'approved' }), null).post === 'https://discord.com/channels/9/8/7'
  && tradeView(base({ status: 'approved', pending_channel_id: undefined, pending_message_id: undefined }), null).post === null)
check('viaOffer: true only when the trade has an offer_id', tradeView(base({ offer_id: 'O7' }), null).viaOffer === true && tradeView(base(), null).viaOffer === false && tradeView(base({ offer_id: '' }), null).viaOffer === false)
check('a fan signed in: the vote names too, still no history', tradeView(base(), fan).votes.list.length === 2 && tradeView(base(), fan).history === null)
v = tradeView(base(), owner)
check('which way it leans', v.votes.lean === 'split' && lean(2, 1) === 'approve' && lean(0, 3) === 'veto' && lean(1, 1) === 'split' && lean(0, 0) === null, v.votes)
check('a team owner: names, oldest vote first, the veto’s reason', v.votes.list.map(x => x.name).join() === 'Bo,Ann' && v.votes.list[0].reason === 'Too lopsided' && v.votes.list[1].reason === '', v.votes.list)
check('a team owner: the history', v.history.length === 2 && v.history[1].what === 'submitted', v.history)
check('how many decide it, when the bot wrote it down', tradeView(base({ votes_needed: 4, committee_size: 7 }), null).votes.needed === 4 && v.votes.needed === null)

const open = base({ status: 'open', submitted_at: undefined, created_at: NOW - 2 * HOUR, votes: {}, accepted: { Bears: true, Jets: false } })
check('being built: hidden from the public, fans and other owners', [null, fan, owner].every(m => tradeView(open, m) === null))
check('being built: its two owners (by Discord id, by team) and staff', [bears, jetsByTeam, admin, helper].every(m => tradeView(open, m)?.status === 'open'))
v = tradeView(open, bears)
check('being built: who has accepted, no vote yet', v.sides.Bears.accepted === true && v.sides.Jets.accepted === false && v.votes === null && v.post === null, v)
check('being built: wiped 24 hours after it was started', BUILD_HOURS === 24 && v.expires === NOW - 2 * HOUR + 24 * HOUR, v.expires)
const stale = { ...open, created_at: NOW - 24 * HOUR - 60, updated_at: NOW - 60 }
check('being built for more than a day: gone, even for its owners and staff (a late edit doesn’t keep it)', gone(stale) && [bears, admin].every(m => tradeView(stale, m) === null))
check('being built, just under a day: still there', tradeView({ ...open, created_at: NOW - 23.9 * HOUR }, bears) !== null)
check('being built with no start time: gone', tradeView({ ...open, created_at: undefined }, admin) === null)
check('submitted a day ago: no clock on it', tradeView(base({ created_at: NOW - 30 * HOUR }), null) !== null && tradeView(base(), null).expires === null)
check('called off: never shown, to anyone', [null, fan, bears, admin].every(m => tradeView(base({ status: 'cancelled', cancelled_reason: 'x' }), m) === null)
  && tradeView(base({ status: 'cancelled', submitted_at: undefined }), admin) === null && isDraft(open) && !isDraft(base()))
check('inTrade / sight', inTrade(open, bears) && inTrade(open, jetsByTeam) && !inTrade(open, owner) && !inTrade(open, null) && sight(open, null) === null && sight(base(), null).names === false)
check('a record that isn’t a trade', tradeView({ id: 'T1', status: 'weird', teams: ['A', 'B'] }, admin) === null && tradeView({ id: 'T1', status: 'open', teams: ['A'] }, admin) === null && tradeView(null, admin) === null)

// ---------- approved: frozen as it was that day ----------
const snap = {
  Bears: { players: [{ id: '501', label: 'QB A · 90 OVR', name: 'A', pos: 'QB', ovr: 90, value: 2100.5 }, { id: '502', label: 'x', name: 'B', pos: 'WR', ovr: 80, value: null }],
    picks: [{ key: '2029-1-Bears', label: '2029 Round 1 · ~#5', value: 1888.3 }], mc: 100, mc_value: 446.9, value: 4435.7 },
  Jets: { players: [{ id: '777', label: 'y', name: 'C', pos: 'HB', ovr: 88, value: 1500 }], picks: [], mc: 0, mc_value: 0, value: 1500 },
}
const approved = base({ status: 'approved', approved_at: 30, decided_at: 30, snapshot: snap, mc_moves: { Bears: { amount: 100, out: true, in: false, error: 'timeout' } } })
v = tradeView(approved, owner)
check('approved: named and valued as they were', v.frozen && v.sides.Bears.players[0].name === 'A' && v.sides.Bears.players[0].value === 2100.5 && v.sides.Bears.players[1].value === null
  && v.sides.Bears.picks[0].label === '2029 Round 1 · ~#5' && v.sides.Bears.value === 4435.7 && v.sides.Bears.mcValue === 446.9 && v.sides.Bears.accepted === null, v.sides.Bears)
check('approved: when', v.at.created === 1 && v.at.submitted === 5 && v.at.decided === 30 && v.at.done === null, v.at)
check('MC that didn’t arrive: owners and staff are told', v.stuck.length === 1 && v.stuck[0].from === 'Bears' && v.stuck[0].to === 'Jets' && v.stuck[0].amount === 100 && tradeView(approved, null).stuck.length === 0, v.stuck)
const old = structuredClone(approved); delete old.snapshot.Bears.mc_value
check('approved before MC was valued: no value for it', tradeView(old, null).sides.Bears.mcValue === null)
check('held after the vote: owners and staff only', tradeView(base({ decision_error: 'The Bears no longer have 100 MC.' }), admin).held === 'The Bears no longer have 100 MC.' && tradeView(base({ decision_error: 'x' }), null).held === null)

// ---------- completed in game, from the site's latest pull ----------
const view = tradeView(approved, null)
const roster = rows => id => rows[id] ?? null
const moved = { 501: { name: 'A', team: 'Jets' }, 502: { name: 'B', team: 'Jets' }, 777: { name: 'C', team: 'Bears' } }
check('made in game: every player on his new team, the pick too', madeInGame(view, roster(moved), k => (k === '2029-1-Bears' ? 'Jets' : null)))
check('a pick whose draft has been held doesn’t hold it up', madeInGame(view, roster(moved), () => null))
check('not yet: one player still on his old team', !madeInGame(view, roster({ ...moved, 777: { name: 'C', team: 'Jets' } }), () => null))
check('not yet: the pick still the Bears’', !madeInGame(view, roster(moved), () => 'Bears'))
check('not yet: a player off every roster', !madeInGame(view, roster({ 501: moved[501], 502: moved[502] }), () => null))
check('EA gave his id to someone else: not him', !madeInGame(view, roster({ ...moved, 777: { name: 'Somebody New', team: 'Bears' } }), () => null))
const mcOnly = { ...view, sides: { Bears: { ...view.sides.Bears, players: [], picks: [] }, Jets: { ...view.sides.Jets, players: [], picks: [] } } }
check('MC alone never shows it', !madeInGame(mcOnly, roster(moved), () => null))
check('only an approved trade', !madeInGame(tradeView(base(), null), roster(moved), () => 'Jets') && !madeInGame(null, roster(moved), () => null))
check('approved before the snapshot: by id alone', madeInGame(tradeView(base({ status: 'approved' }), null), roster({ 501: { name: 'Anyone', team: 'Jets' }, 502: { name: 'B', team: 'Jets' }, 777: { name: 'C', team: 'Bears' } }), () => 'Jets'))

const all = [base(), open, approved, { ...base(), id: 'T3', n: 3, status: 'done', done_at: 50 }, base({ status: 'cancelled' }), { ...open, created_at: NOW - 48 * HOUR }].map((d, i) => ({ ...d, id: d.id === 'T12' ? `T${10 + i}` : d.id, n: d.id === 'T12' ? 10 + i : d.n }))
check('the list: newest first, private ones left out', tradeList(all, null).map(t => t.id).join() === 'T12,T10,T3' && tradeList(all, admin).length === 4, tradeList(all, null).map(t => t.id))

// ---------- the function ----------
const ENV = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon', MONGODB_URI_READONLY: 'mongodb://x' }
const voterM = { id: 'v', discordId: VOTER, team: null, role: 'member', perms: [] }
const members = { 'tok-fan': fan, 'tok-bears': bears, 'tok-owner': owner, 'tok-admin': admin, 'tok-voter': voterM }
const ROLES = { committee: [VOTER, BEARS, 4444444444444444], override: [admin.discordId], at: 1 }
function world({ docs = all, down = false, roles = ROLES, rolesDown = false } = {}) {
  const seen = { reads: 0, who: 0 }
  return {
    seen,
    fetch: async (url, init) => {
      if (!String(url).includes('/rpc/sync_me')) throw new Error(`unexpected ${url}`)
      seen.who++
      const m = members[init.headers.Authorization.slice(7)]
      return m ? Response.json({ id: m.id, discord_id: m.discordId, username: 'x', team: m.team, role: m.role, perms: m.perms }) : new Response('{}', { status: 401 })
    },
    docs: async (env, kind) => { seen.reads++; if (down) throw new Error('down'); if (kind !== 'trade') throw new Error(kind); return docs },
    doc: async (env, kind, id) => { seen.doc = [kind, id]; if (rolesDown) throw new Error('down'); return roles },
    kept: async (name, seconds, make) => make(),
  }
}
const ask = async (query, token, io = world(), env = ENV) => {
  const r = await trades(new Request(`https://site.test/api/trades${query}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {}), env, io)
  return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control'), io }
}

let r = await ask('?id=T10')
check('signed out: a submitted trade', r.status === 200 && r.body.trade.id === 'T10' && r.body.signedIn === false && r.body.trade.votes.list.length === 2 && r.body.trade.history === null && r.io.seen.who === 0, r)
check('never cached by a browser (the answer depends on who asks)', r.cache === 'no-store', r.cache)
r = await ask('?id=t10')
check('the id in any case', r.status === 200 && r.body.trade.id === 'T10', r)
r = await ask('?id=T11')
check('signed out: one still being built is "not there"', r.status === 404 && /sign in/i.test(r.body.message), r)
r = await ask('?id=T11', 'tok-fan')
check('a fan: the same', r.status === 404, r)
r = await ask('?id=T11', 'tok-bears')
check('its owner: shown', r.status === 200 && r.body.trade.status === 'open' && r.body.signedIn === true, r)
r = await ask('?id=T10', 'tok-owner')
check('a team owner: the names', r.status === 200 && r.body.trade.votes.list.length === 2, r)
r = await ask('?id=T10', 'tok-gone')
check('an expired sign-in: the public view, not an error', r.status === 200 && r.body.signedIn === false && r.body.trade.votes.list.length === 2, r)
r = await ask('?id=T999')
check('no such trade', r.status === 404, r)
r = await ask('?id=12;drop')
check('a bad id', r.status === 400 && r.io.seen.reads === 0, r)
r = await ask('')
check('the list, signed out', r.status === 200 && r.body.trades.map(t => t.id).join() === 'T12,T10,T3', r.body)
r = await ask('', 'tok-admin')
check('the list, staff', r.status === 200 && r.body.trades.length === 4, r.body)
r = await ask('?id=T10', 'tok-owner', world(), { MONGODB_URI_READONLY: 'mongodb://x' })
check('sign-in not set up on the server: still the public view', r.status === 200 && r.body.signedIn === false && r.io.seen.who === 0, r)
r = await ask('?id=T10', null, world(), { VITE_SUPABASE_URL: 'x', VITE_SUPABASE_ANON_KEY: 'y' })
check('the bot’s database not connected: says so', r.status === 503 && r.body.setup === true, r)
r = await ask('?id=T10', null, world({ down: true }))
check('the database is down: a plain message', r.status === 502 && !/down/.test(r.body.message), r)

// Discord ids come back from the database as BSON Long (longer than a JS number holds); the edge cache stores documents as
// JSON, which turns a Long into {low, high, unsigned}. plain() (bot.js) writes them as decimal strings before that.
const fromDb = BSON.deserialize(BSON.serialize({ ...open, id: 'T20', n: 20, owners: { Bears: Long.fromString(BEARS), Jets: Long.fromString(JETS) },
  votes: { [VOTER]: { vote: 'approve', name: 'Ann', reason: '', at: 20, by: Long.fromString(VOTER) } } }))
check('the driver hands the owners back as Long', fromDb.owners.Bears._bsontype === 'Long' && inTrade(fromDb, bears) === true)
check('…and JSON ruins them: nobody is the owner any more', inTrade(JSON.parse(JSON.stringify(fromDb)), bears) === false && tradeView(JSON.parse(JSON.stringify(fromDb)), bears) === null)
const clean = plain(fromDb)
check('plain: owners and anything else 64-bit become decimal strings; the rest is untouched', clean.owners.Bears === BEARS && clean.owners.Jets === JETS && clean.votes[VOTER].by === VOTER
  && clean.status === 'open' && clean.teams.join() === 'Bears,Jets' && clean.sides.Bears.mc === 100 && clean.sides.Bears.players.join() === '501,502', clean)
const cached = JSON.parse(JSON.stringify(clean))
check('a Long owner survives plain → JSON: inTrade by Discord id', inTrade(cached, bears) === true && inTrade(cached, { ...bears, discordId: JETS }) === true
  && inTrade(cached, fan) === false && inTrade(cached, owner) === false && inTrade(cached, { ...fan, discordId: '' }) === false)
check('…and a trade still being built is shown to its owner, still not to a stranger', tradeView(cached, bears)?.status === 'open' && tradeView(cached, bears).sides.Bears.owner === true
  && tradeView(cached, fan) === null && tradeView(cached, null) === null)
check('…and the votes are still read', tradeView({ ...cached, status: 'pending' }, owner).votes.list.length === 1 && tradeView({ ...cached, status: 'pending' }, owner).votes.approve === 1)

// ---------- the committee's buttons ----------
const voter = voterM
const boss = { ...admin }
const R = (who, doc = ROLES) => rolesOf(doc, who)
check('roles: committee and override by Discord id, as strings', R(voter).committee && !R(voter).override && R(boss).override && !R(boss).committee && !R(fan).committee && !R(null).committee
  && rolesOf({ committee: [Number(4444444444444444)] }, { discordId: '4444444444444444' }).committee)
check('roles: no document, junk, no Discord account: neither', [null, undefined, {}, { committee: 'x', override: 5 }].every(d => !rolesOf(d, voter).committee && !rolesOf(d, voter).override) && !R({ ...voter, discordId: null }).committee)
v = tradeView(base(), voter, undefined, R(voter))
check('a committee member on a pending trade: can vote, no vote yet is its current vote', v.canVote && v.myVote === 'approve' && !v.involved, v)
v = tradeView(base({ votes: {} }), voter, undefined, R(voter))
check('…no vote yet: null', v.canVote && v.myVote === null, v)
v = tradeView(base({ votes: { [VOTER]: { vote: 'veto', name: 'Ann', reason: '', at: 2 } } }), voter, undefined, R(voter))
check('…a veto is shown as theirs', v.myVote === 'veto')
v = tradeView(base(), voter, undefined, null)
check('without roles: no buttons (and the vote is still theirs)', !v.canVote && v.myVote === 'approve')
const owned = { ...voter, discordId: BEARS }
check('a committee member who owns a team in it: can’t vote, by Discord id', !tradeView(base(), owned, undefined, R(owned)).canVote && tradeView(base(), owned, undefined, R(owned)).involved)
const byTeam = { ...voter, team: 'Jets' }
check('…or by the team they hold on the site', !tradeView(base(), byTeam, undefined, R(byTeam)).canVote && tradeView(base(), byTeam, undefined, R(byTeam)).involved)
check('a fan: no vote, no buttons', !tradeView(base(), fan, undefined, R(fan)).canVote && tradeView(base(), fan, undefined, R(fan)).myVote === null && !tradeView(base(), null).canVote)
check('not pending: no voting and no current vote shown', ['approved', 'vetoed', 'done'].every(status => { const t = tradeView(base({ status }), voter, undefined, R(voter)); return !t.canVote && t.myVote === null }))
check('still no Discord ids leave the server', !JSON.stringify(tradeView(base(), voter, undefined, R(voter))).includes(VOTER))

r = await ask('?id=T20', 'tok-voter', world({ docs: [base({ id: 'T20', n: 20 })] }))
check('GET one trade, signed in: me, myVote and canVote', r.status === 200 && r.body.me.committee === true && r.body.me.override === false && r.body.trade.canVote && r.body.trade.myVote === 'approve' && r.io.seen.doc.join() === 'trade_roles,current', r)
r = await ask('?id=T20', 'tok-admin', world({ docs: [base({ id: 'T20', n: 20 })] }))
check('the override role shows in me', r.body.me.override === true && r.body.me.committee === false && !r.body.trade.canVote, r)
r = await ask('?id=T20', null, world({ docs: [base({ id: 'T20', n: 20 })] }))
check('signed out: no me, and the roles aren’t even read', r.status === 200 && !('me' in r.body) && !r.io.seen.doc && r.body.trade.canVote === false, r)
r = await ask('', 'tok-voter', world({ docs: [base({ id: 'T20', n: 20 })] }))
check('the list: me and canVote on each trade', r.body.me.committee === true && r.body.trades[0].canVote === true, r)
r = await ask('?id=T20', 'tok-voter', world({ docs: [base({ id: 'T20', n: 20 })], rolesDown: true }))
check('the roles unreadable: the page still loads, with no buttons', r.status === 200 && r.body.me.committee === false && r.body.trade.canVote === false, r)
r = await ask('?id=T20', 'tok-voter', world({ docs: [base({ id: 'T20', n: 20 })], roles: null }))
check('the bot hasn’t saved the roles yet: no buttons', r.status === 200 && r.body.me.committee === false && r.body.trade.canVote === false, r)
r = await ask('?id=T20', 'tok-fan', world({ docs: [base({ id: 'T20', n: 20 })] }))
check('a signed-in fan: me is all false', r.body.me.committee === false && r.body.me.override === false && r.body.trade.involved === false, r)

// through the real edge cache (kept): the second read is a cache hit on JSON
const store = new Map()
globalThis.caches = { default: { match: async k => store.get(k.url)?.clone(), put: async (k, res) => { store.set(k.url, res) } } }
const viaCache = docs => ({ ...world({ docs }), kept })
r = await ask('?id=T20', 'tok-bears', viaCache(plain([fromDb])))
const miss = r.status
r = await ask('?id=T20', 'tok-bears', viaCache([]))
check('through the real cache: a miss, then a hit; the owner sees the trade both times', miss === 200 && r.status === 200 && r.body.trade.id === 'T20' && store.has('https://kept.magtus.invalid/bot-trades'), r)
r = await ask('?id=T20', 'tok-fan', viaCache([]))
check('…and a fan still gets “not there” from the cached copy', r.status === 404, r)
store.clear()
await ask('?id=T20', 'tok-bears', viaCache([fromDb]))
r = await ask('?id=T20', 'tok-bears', viaCache([]))
check('(without plain the cached read would lose the owner: this is the bug it prevents)', r.status === 404, r)
store.clear()
delete globalThis.caches

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
