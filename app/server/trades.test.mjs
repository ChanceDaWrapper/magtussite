// node app/server/trades.test.mjs      Checks the trade rules and the /api/trades function with stand-ins for the
// database and the bot's records. Nothing here touches a real service.
import { trades } from '../functions/api/trades.js'
import { BUILD_HOURS, gone, inTrade, isDraft, lean, madeInGame, mcValue, sight, tradeList, tradeView } from './trades.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// ---------- what MC is worth (the same answers as the bot's trades.mc_value) ----------
check('MC: the table’s own rows', [2, 20, 100, 250, 400].map(mcValue).join() === '95.7,222,446.9,909.6,1505.7', [2, 20, 100, 250, 400].map(mcValue))
check('MC: between two rows', mcValue(75) === 416.9 && mcValue(1) === 47.9 && mcValue(362.5) === 1367.3, [mcValue(75), mcValue(1), mcValue(362.5)])
check('MC: past the top row, the last slope', mcValue(500) === 1874.8, mcValue(500))
check('MC: nothing, junk', mcValue(0) === 0 && mcValue(-5) === 0 && mcValue('x') === 0 && mcValue(null) === 0)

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
check('pending, signed out: the count, no names', v.votes.approve === 1 && v.votes.veto === 1 && v.votes.list === null && v.history === null, v.votes)
check('pending: pieces by id, MC valued, no total yet', v.sides.Bears.players.map(p => p.id).join() === '501,502' && v.sides.Bears.picks[0].key === '2029-1-Bears'
  && v.sides.Bears.mc === 100 && v.sides.Bears.mcValue === 446.9 && v.sides.Bears.value === null && v.sides.Jets.mcValue === 0 && !v.frozen, v.sides)
check('no Discord ids leave the server', !JSON.stringify(v).includes(BEARS) && !JSON.stringify(tradeView(base(), admin)).includes(VOTER))
check('the committee’s post', v.post === 'https://discord.com/channels/9/8/7', v.post)
check('a fan signed in: still no names', tradeView(base(), fan).votes.list === null)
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
const members = { 'tok-fan': fan, 'tok-bears': bears, 'tok-owner': owner, 'tok-admin': admin }
function world({ docs = all, down = false } = {}) {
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
    kept: async (name, seconds, make) => make(),
  }
}
const ask = async (query, token, io = world(), env = ENV) => {
  const r = await trades(new Request(`https://site.test/api/trades${query}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {}), env, io)
  return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control'), io }
}

let r = await ask('?id=T10')
check('signed out: a submitted trade', r.status === 200 && r.body.trade.id === 'T10' && r.body.signedIn === false && r.body.trade.votes.list === null && r.io.seen.who === 0, r)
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
check('an expired sign-in: the public view, not an error', r.status === 200 && r.body.signedIn === false && r.body.trade.votes.list === null, r)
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

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
