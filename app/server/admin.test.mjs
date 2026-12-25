// node app/server/admin.test.mjs      Checks who may read /api/admin (head honchos only: a 403 for everyone else, enforced in the
// function), what the dashboard holds, the trade block's API and requests, and the public owner_activity record, with
// stand-ins for the database and the bot's records. Nothing real is touched.
import { admin } from '../functions/api/admin.js'
import { block } from '../functions/api/block.js'
import { activityView, ownerActivity } from '../functions/api/owner-activity.js'
import { adminView, pendingTrades, statusView } from './admin.js'
import { blockView } from './block.js'
import { checkRequest } from './offers.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

const ENV = { MONGODB_URI_READONLY: 'x', VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon' }
const HONCHO = '111111111111111111', MEMBER = '222222222222222222', COMMITTEE = '333333333333333333'
const members = {
  'tok-honcho': { id: 'u1', discordId: HONCHO, team: 'Bears', role: 'member', perms: [] },
  'tok-member': { id: 'u2', discordId: MEMBER, team: 'Jets', role: 'member', perms: [] },
  'tok-committee': { id: 'u3', discordId: COMMITTEE, team: null, role: 'member', perms: [] },
  'tok-admin': { id: 'u4', discordId: null, team: null, role: 'admin', perms: [] },          // a site admin with no Discord account on it
}
const NOW = 1_800_000_000
const ROLES = { committee: [COMMITTEE, HONCHO], override: [HONCHO] }
const TRADES = [
  { id: 'T5', status: 'pending', teams: ['Bears', 'Jets'], votes: { a: { vote: 'approve' }, b: { vote: 'veto' }, c: { vote: 'approve' } }, votes_needed: 4, committee_size: 7, submitted_at: NOW - 100 },
  { id: 'T4', status: 'done', teams: ['Bears', 'Jets'], votes: {} },
  { id: 'T6', status: 'pending', teams: ['Lions', 'Bills'], votes: {}, submitted_at: NOW - 900 },
]
const STATUS = { at: NOW, quiet: [{ team: 'Jets', weeks: 3, since_week: 9, user_id: '99' }], inbox: { queue: 1, oldest_new_at: NOW - 5, last_done_at: NOW - 50, failed_24h: 2 },
  bot: { started_at: NOW - 1000, week: { season: 2, stage: 'regular', week: 12, started_at: 'x' }, site_fetch_at: NOW - 60 }, data: { built: '2028-01-01T00:00:00Z', abilities: false } }

function world(over = {}) {
  const seen = { docs: [], reads: [] }
  return { seen, io: {
    fetch: async (url, init) => {
      const m = members[init.headers.Authorization.slice(7)]
      return m ? Response.json({ id: m.id, discord_id: m.discordId, username: 'x', team: m.team, role: m.role, perms: m.perms }) : new Response('{}', { status: 401 })
    },
    docs: async (env, kind) => { seen.docs.push(kind); return kind === 'trade' ? TRADES : kind === 'offer' ? [{ status: 'live', teams: ['A', 'B'], sides: { secret: 1 } }, { status: 'agreed' }]
      : kind === 'trade_block' ? [{ player_id: 555, team: 'Bears', owner_discord_id: HONCHO, note: ' hi  there ', asking: 'a 2nd', added_at: 5 }, { team: 'x' }, null, { player_id: 7, team: 'Jets', added_at: 9 }] : [] },
    doc: async (env, kind, id) => { seen.reads.push(kind); if (over.rolesDown && kind === 'trade_role' + 's') throw new Error('down'); return kind === 'trade_roles' ? ROLES : kind === 'activity_outs' ? { outs: [{ team: 'Lions', since_week: 8, return_week: 12 }] }
      : kind === 'admin_status' ? STATUS : kind === 'owner_activity' ? { teams: { Lions: { played: 5, cpu: 2, out: 1, quiet_weeks: 9 }, Bad: 7 }, quiet: [1] } : null },
    kept: async (name, seconds, make) => make(),
  } }
}
const call = async (fn, token, io, env = ENV, path = 'admin') => {
  const r = await fn(new Request(`https://site.test/api/${path}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {}), env, io)
  return { status: r.status, body: await r.json() }
}

// ---------- /api/admin: head honchos only, decided in the function ----------
let w = world()
let r = await call(admin, 'tok-honcho', w.io)
check('a head honcho gets 200 and the dashboard', r.status === 200 && r.body.league && r.body.bot, r)
check('the dashboard holds the pending trades with their votes', r.body.league.pending.length === 2 && r.body.league.pending[1].id === 'T5' && r.body.league.pending[1].approve === 2 && r.body.league.pending[1].veto === 1, r.body.league.pending)
check('...the live offers as a number only, never their pieces', r.body.league.liveOffers === 1 && !JSON.stringify(r.body).includes('secret'), r.body.league)
check('...who is out with the return week', r.body.league.outs[0].team === 'Lions' && r.body.league.outs[0].back === 12, r.body.league.outs)
check('...the quiet owners (team and weeks, no Discord id) and the inbox and bot health', r.body.bot.quiet[0].team === 'Jets' && r.body.bot.quiet[0].weeks === 3 && !JSON.stringify(r.body).includes('user_id')
  && r.body.bot.inbox.failed_24h === 2 && r.body.bot.bot.week.week === 12 && r.body.bot.data.abilities === false, r.body.bot)
w = world()
r = await call(admin, 'tok-member', w.io)
check('a signed-in owner who is not a head honcho gets 403', r.status === 403 && /head honchos only/i.test(r.body.message), r)
check('...and nothing of the dashboard was even read', !w.seen.docs.length && !w.seen.reads.includes('admin_status') && !JSON.stringify(r.body).includes('Jets'), w.seen)
r = await call(admin, 'tok-committee', w.io)
check('a committee member (not the override role) gets 403', r.status === 403, r)
r = await call(admin, 'tok-admin', w.io)
check('a site admin with no Discord account on the sign-in gets 403 (the role is the Discord id)', r.status === 403, r)
r = await call(admin, null, w.io)
check('signed out: 401, not the dashboard', r.status === 401 && !r.body.league, r)
r = await call(admin, 'tok-nobody', w.io)
check('an unknown sign-in: 401', r.status === 401, r)
const down = world(); down.io.doc = async () => { throw new Error('down') }
r = await call(admin, 'tok-honcho', down.io)
check('when the roles can’t be read, nobody is let in (502, never the dashboard)', r.status === 502 && !r.body.league, r)
const noRoles = world(); noRoles.io.doc = async (e, kind) => (kind === 'trade_roles' ? null : STATUS)
r = await call(admin, 'tok-honcho', noRoles.io)
check('no roles document saved yet: 403 for everyone', r.status === 403, r)
r = await call(admin, 'tok-honcho', w.io, {})
check('the bot not connected: 503', r.status === 503, r)

// ---------- the dashboard's rules ----------
check('a missing admin_status is an empty, valid status', JSON.stringify(statusView(null).quiet) === '[]' && statusView(null).inbox.queue === null && statusView(null).data.abilities === false)
check('pendingTrades skips decided trades and junk', pendingTrades([...TRADES, null, { status: 'pending' }]).length === 2)
check('adminView with nothing is fine', adminView({}).league.liveOffers === 0)

// ---------- the trade block ----------
w = world()
r = await call(block, null, w.io, ENV, 'block')
check('the block is public: newest first, no owner id, text tidied', r.status === 200 && r.body.listings.length === 2 && r.body.listings[0].player_id === '7' && r.body.listings[1].note === 'hi there'
  && !JSON.stringify(r.body).includes(HONCHO) && !r.body.me, r)
r = await call(block, 'tok-member', w.io, ENV, 'block')
check('signed in: your team, and honcho false', r.body.me.team === 'Jets' && r.body.me.honcho === false, r.body.me)
r = await call(block, 'tok-honcho', w.io, ENV, 'block')
check('a head honcho is told so (so the Remove buttons show)', r.body.me.honcho === true, r.body.me)
// Every page takes the signed-in member's team from this answer (src/lib/live/auth.tsx): it has to be the bot's record.
r = await call(block, 'tok-member', { ...world().io, owners: async () => ({ Chiefs: MEMBER }) }, ENV, 'block')
check('your team is the bot’s record, not the website’s stale copy', r.body.me.team === 'Chiefs', r.body.me)
r = await call(block, 'tok-member', { ...world().io, owners: async () => ({ Jets: HONCHO }) }, ENV, 'block')
check('a team the bot has someone else on is not yours', r.body.me.team === null, r.body.me)
r = await call(block, 'tok-member', { ...world().io, owners: async () => { throw new Error('down') } }, ENV, 'block')
check('the bot’s owners unreadable: the website’s copy', r.body.me.team === 'Jets', r.body.me)
r = await call(block, null, w.io, {}, 'block')
check('no bot connected: an empty block, not an error', r.status === 200 && r.body.connected === false && r.body.listings.length === 0, r)
check('blockView of nonsense is empty', blockView(null).length === 0 && blockView([{}]).length === 0)

// ---------- block requests are checked like the bot checks them ----------
const me = { team: 'Bears' }
check('block.add: player, note and asking', JSON.stringify(checkRequest('block.add', { player_id: '555', note: ' a ', asking: 'b' }, me).payload) === '{"player_id":"555","note":"a","asking":"b"}', checkRequest('block.add', { player_id: '555', note: ' a ', asking: 'b' }, me))
check('block.add: a note of 101 characters is refused, 100 is fine', checkRequest('block.add', { player_id: '5', note: 'x'.repeat(101) }, me).error && !checkRequest('block.add', { player_id: '5', note: 'x'.repeat(100) }, me).error)
check('block.add: an asking price of 61 is refused, 60 is fine', checkRequest('block.add', { player_id: '5', asking: 'x'.repeat(61) }, me).error && !checkRequest('block.add', { player_id: '5', asking: 'x'.repeat(60) }, me).error)
check('block.add: no player, or a path-like id, is refused', checkRequest('block.add', {}, me).error && checkRequest('block.add', { player_id: '5.$x' }, me).error)
check('block.remove: just the player', JSON.stringify(checkRequest('block.remove', { player_id: 555 }, me).payload) === '{"player_id":"555"}')

// ---------- owner_activity: counts only ----------
const act = activityView({ teams: { Lions: { played: 5, cpu: 2, out: 1, quiet_weeks: 9 }, Bad: 7, Neg: { played: -1, cpu: 'x', out: 2.7 } }, quiet: [1] })
check('only played, cpu and out leave, as whole numbers', JSON.stringify(act) === '{"Lions":{"played":5,"cpu":2,"out":1},"Neg":{"played":0,"cpu":0,"out":2}}', act)
r = await call(ownerActivity, null, w.io, ENV, 'owner-activity')
check('/api/owner-activity is public and has no quiet streak', r.status === 200 && r.body.teams.Lions.played === 5 && !JSON.stringify(r.body).includes('quiet') && !JSON.stringify(r.body).includes('user'), r)

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
