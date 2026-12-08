// node app/server/offers.test.mjs      Checks the trade-offer rules and the /api/offers function with stand-ins for the
// database and the bot's records. Nothing here touches a real service.
import { BSON, Long } from 'mongodb'
import { offers } from '../functions/api/offers.js'
import { kept, plain } from './bot.js'
import { ACTIONS, MAX_MC, MAX_PIECES, RATE_LIMIT, SHOW_DAYS, checkRequest, offerList, offerView, prefView, requestView } from './offers.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// ---------- the bot's records ----------
const NOW = Math.floor(Date.now() / 1000), HOUR = 3600, DAY = 86400
const FALCONS = '111111111111111111', BRONCOS = '222222222222222222'
const base = (over = {}) => ({
  id: 'O7', n: 7, status: 'live', teams: ['Falcons', 'Broncos'], owners: { Falcons: FALCONS, Broncos: BRONCOS },
  sides: { Falcons: { players: ['501', '502'], picks: ['2029-1-Falcons'], mc: 100 }, Broncos: { players: [777], picks: [], mc: 0 } },
  rev: 2, author: 'Falcons', turn: 'Broncos', approved: { Falcons: false, Broncos: false }, origin: 'site', guild_id: 9,
  created_by: 'Faz', created_at: NOW - 5 * HOUR, moved_at: NOW - 2 * HOUR, expires_at: NOW + 46 * HOUR,
  dms: { [BRONCOS]: { channel_id: 1, message_id: 2 } }, trade_id: null,
  history: [{ at: NOW - 5 * HOUR, by: 'Faz', what: 'sent the offer' }, { at: NOW - 2 * HOUR, by: 'Faz', what: 'countered' }], ...over,
})
const fan = { id: 'f', discordId: '999999999999999999', team: null, role: 'member', perms: [] }
const stranger = { id: 's', discordId: '555555555555555555', team: 'Lions', role: 'member', perms: [] }
const falcons = { id: 'fa', discordId: FALCONS, team: 'Falcons', role: 'member', perms: [] }
const broncos = { id: 'br', discordId: BRONCOS, team: 'Broncos', role: 'member', perms: [] }
const broncosByTeam = { id: 'bt', discordId: null, team: 'broncos', role: 'member', perms: [] }
const admin = { id: 'a', discordId: '666666666666666666', team: null, role: 'admin', perms: [] }
const adminOwner = { id: 'ao', discordId: '777777777777777777', team: 'Lions', role: 'admin', perms: ['mc.view'] }
const helper = { id: 'h', discordId: '888888888888888888', team: null, role: 'member', perms: ['draft.run'] }

// ---------- who sees what ----------
let v = offerView(base(), broncos)
check('the other owner sees it', !!v && v.id === 'O7' && v.n === 7 && v.status === 'live' && v.teams.join() === 'Falcons,Broncos', v)
check('mine, whose turn, which revision', v.mine === 'Broncos' && v.myTurn === true && v.turn === 'Broncos' && v.author === 'Falcons' && v.rev === 2, v)
check('the pieces as stored: ids as text, picks, MC', v.sides.Falcons.players.join() === '501,502' && v.sides.Broncos.players[0] === '777'
  && v.sides.Falcons.picks[0] === '2029-1-Falcons' && v.sides.Falcons.mc === 100 && v.sides.Broncos.mc === 0, v.sides)
check('who has approved this revision', v.approved.Falcons === false && v.approved.Broncos === false, v.approved)
check('when, and the history', v.at.created === NOW - 5 * HOUR && v.at.moved === NOW - 2 * HOUR && v.at.expires === NOW + 46 * HOUR
  && v.history.length === 2 && v.history[1].what === 'countered', v.at)
check('origin, no trade yet', v.origin === 'site' && v.tradeId === null)
v = offerView(base(), falcons)
check('the author sees it too, and it’s not their turn', v.mine === 'Falcons' && v.myTurn === false, v)
check('by Discord id, whatever team the site has them on', offerView(base(), { ...stranger, discordId: BRONCOS })?.mine === 'Broncos')
check('a member whose team matches but whose Discord id doesn’t: nothing', offerView(base(), { ...stranger, team: 'Broncos' }) === null
  && offerView(base(), { ...falcons, discordId: '999999999999999999' }) === null && offerView(base(), broncosByTeam) === null)
check('a member with a matching team and no Discord account: nothing', offerView(base(), { ...broncos, discordId: null }) === null && offerView(base(), { ...broncos, discordId: '' }) === null)
check('staff who set their own team to one of the two: nothing', offerView(base(), { ...admin, team: 'Broncos' }) === null && offerView(base(), { ...helper, team: 'Falcons' }) === null
  && offerView(base(), { ...adminOwner, team: 'falcons' }) === null)
check('an owner id that isn’t text still matches by its digits', offerView(base({ owners: { Falcons: Number(1), Broncos: BRONCOS } }), { ...fan, discordId: '1' })?.mine === 'Falcons')
check('a blank owner never matches a blank Discord id', offerView(base({ owners: { Falcons: '', Broncos: null } }), { ...fan, discordId: '' }) === null)
check('another owner: nothing', offerView(base(), stranger) === null)
check('a fan: nothing', offerView(base(), fan) === null)
check('signed out: nothing', offerView(base(), null) === null)
check('an admin: nothing', offerView(base(), admin) === null)
check('staff with a permission: nothing', offerView(base(), helper) === null)
check('an admin who owns another team: nothing', offerView(base(), adminOwner) === null)
check('an admin who IS one of the two owners sees their own offer', offerView(base(), { ...admin, team: 'Broncos', discordId: BRONCOS })?.mine === 'Broncos')
check('no Discord ids, DM ids or guild leave the server', !/111111111111111111|222222222222222222|dms|guild|channel_id/.test(JSON.stringify(offerView(base(), falcons))), offerView(base(), falcons))
check('no admin can pull them from the list either', offerList([base(), base({ id: 'O8', n: 8 })], admin).length === 0)

// ---------- statuses and the 7 days ----------
const finished = (status, ago, over = {}) => base({ status, moved_at: NOW - ago, expires_at: NOW - ago + 48 * HOUR, ...over })
check('the statuses', ['agreed', 'denied', 'cancelled', 'expired'].every(s => offerView(finished(s, 2 * HOUR), falcons)?.status === s))
check('finished, moved 6 days ago: shown', offerView(finished('denied', 6 * DAY), falcons)?.status === 'denied' && SHOW_DAYS === 7)
check('finished, moved 8 days ago: gone', offerView(finished('denied', 8 * DAY), falcons) === null)
check('finished with no move time: gone', offerView(finished('cancelled', 0, { moved_at: undefined, created_at: undefined }), falcons) === null)
check('a live offer is shown however old', offerView(base({ moved_at: NOW - 30 * DAY, expires_at: NOW + 100 }), falcons)?.status === 'live')
v = offerView(base({ expires_at: NOW - 60, moved_at: NOW - 48 * HOUR - 60 }), broncos)
check('live but past its expiry (the bot hasn’t swept it yet): expired, and not anyone’s turn', v.status === 'expired' && v.myTurn === false && v.turn === null, v)
check('…and gone 7 days after it lapsed', offerView(base({ expires_at: NOW - 8 * DAY }), broncos) === null)
v = offerView(finished('agreed', HOUR, { trade_id: 'T19' }), broncos)
check('agreed: the trade it became, no turn', v.tradeId === 'T19' && v.turn === null && v.myTurn === false, v)
check('times in milliseconds or ISO are read', offerView(base({ created_at: (NOW - HOUR) * 1000, moved_at: new Date((NOW - 60) * 1000).toISOString() }), falcons).at.created === NOW - HOUR
  && offerView(base({ moved_at: new Date((NOW - 60) * 1000).toISOString() }), falcons).at.moved === NOW - 60)
check('not a proper offer: nothing', [null, {}, base({ status: 'weird' }), base({ teams: ['Falcons'] }), base({ id: 'T7' }), base({ id: undefined }), base({ teams: ['Falcons', ''] })].every(d => offerView(d, falcons) === null))
check('a half-written record doesn’t break it', offerView({ id: 'O1', status: 'live', teams: ['Falcons', 'Broncos'], owners: { Falcons: FALCONS } }, falcons)?.sides.Falcons.mc === 0)
check('a turn or author that isn’t one of the teams is dropped', offerView(base({ turn: 'Jets', author: 'Jets' }), falcons).turn === null)

const docs = [base(), base({ id: 'O9', n: 9, moved_at: NOW - HOUR }), finished('denied', 2 * DAY, { id: 'O5', n: 5 }), finished('denied', 9 * DAY, { id: 'O3', n: 3 }),
  base({ id: 'O11', n: 11, teams: ['Jets', 'Bears'], owners: { Jets: '1', Bears: '2' } })]
check('the list: mine only, newest move first, stale finished ones left out', offerList(docs, falcons).map(o => o.id).join() === 'O9,O7,O5', offerList(docs, falcons).map(o => o.id))

// ---------- the DM switch ----------
check('no preference record: DMs on, no quiet time', JSON.stringify(prefView(null)) === '{"dm":"on","quietUntil":null}', prefView(null))
check('off, with a quiet period running', prefView({ dm: 'off', quiet_until: NOW + 3600 }).dm === 'off' && prefView({ dm: 'off', quiet_until: NOW + 3600 }, NOW).quietUntil === NOW + 3600)
check('a quiet period that’s over is dropped', prefView({ dm: 'off', quiet_until: NOW - 5 }, NOW).quietUntil === null && prefView({ dm: 'on' }).dm === 'on' && prefView({ dm: 'what' }).dm === 'on')

// ---------- checking a request ----------
const me = { team: 'Falcons' }
const side = (players = [], picks = [], mc = 0) => ({ players, picks, mc })
const deal = { Falcons: side(['501'], ['2029-1-Falcons'], 50), Broncos: side(['777']) }
const bad = (action, payload, m = me) => { const r = checkRequest(action, payload, m); return r.error ? r.error : null }
const good = (action, payload, m = me) => { const r = checkRequest(action, payload, m); return r.error ? null : r.payload }

check('eleven actions', ACTIONS.length === 11 && ACTIONS.join() === 'offer.new,offer.approve,offer.counter,offer.deny,offer.cancel,offer.cancel_all,trade.new,trade.vote,trade.force,trade.cancel,pref.dm', ACTIONS)
check('an action that isn’t one', bad('offer.delete', {}) && bad('', {}) && bad(undefined, {}) && bad('trade.submit', {}), null)

let p = good('offer.new', { to_team: 'Broncos', sides: deal })
check('offer.new: boiled down to the fields the bot reads', p && Object.keys(p).join() === 'to_team,sides' && p.sides.Falcons.players[0] === '501' && p.sides.Broncos.players[0] === '777' && p.sides.Falcons.mc === 50, p)
p = good('offer.new', { to_team: 'Broncos', sides: deal, junk: 1, by_discord_id: '123' })
check('…anything else in the request is dropped', p && !('junk' in p) && !('by_discord_id' in p), p)
check('trade.new: the same shape', good('trade.new', { to_team: 'Broncos', sides: deal })?.to_team === 'Broncos')
check('the team name in any case still matches mine', !!good('offer.new', { to_team: 'Broncos', sides: { falcons: deal.Falcons, Broncos: deal.Broncos } }))
check('to_team: missing, empty, blank, not text, too long', [undefined, '', '   ', 7, null, 'x'.repeat(41)].every(t => bad('offer.new', { to_team: t, sides: deal })))
check('to_team: your own team', !!bad('offer.new', { to_team: 'Falcons', sides: deal }) && !!bad('trade.new', { to_team: 'falcons', sides: deal }))
check('to_team: dots, $ and control characters (they’d be database field names)', ['a.b', '$where', 'x\ny'].every(t => bad('offer.new', { to_team: t, sides: { Falcons: deal.Falcons, [t]: side(['1']) } })))
check('sides: missing, not an object, an array', [undefined, null, 'x', [], 5].every(s => bad('offer.new', { to_team: 'Broncos', sides: s })))
check('sides: one team, three teams', !!bad('offer.new', { to_team: 'Broncos', sides: { Falcons: deal.Falcons } }) && !!bad('offer.new', { to_team: 'Broncos', sides: { ...deal, Jets: side(['1']) } }))
check('sides: not your team', !!bad('offer.new', { to_team: 'Broncos', sides: { Jets: deal.Falcons, Broncos: deal.Broncos } }))
check('sides: not the team you named', !!bad('offer.new', { to_team: 'Jets', sides: deal }))
check('sides: a side that is missing or not an object', [undefined, null, 'x', []].every(s => bad('offer.new', { to_team: 'Broncos', sides: { Falcons: deal.Falcons, Broncos: s } })))
const withSide = s => ({ to_team: 'Broncos', sides: { Falcons: s, Broncos: side(['777']) } })
check('players: not a list, numbers, letters, empty text, too long, twice', [undefined, '501', [501], ['abc'], ['5 01'], [''], ['1'.repeat(13)], ['501', '501']].every(pl => bad('offer.new', withSide({ players: pl, picks: [], mc: 0 }))))
check('picks: not a list, the wrong shape, round 0 or 8, a short year, no team, too long, twice', [undefined, '2029-1-Bears', [5], ['2029-0-Bears'], ['2029-8-Bears'], ['29-1-Bears'], ['2029-1-'], ['2029-1-' + 'x'.repeat(41)], ['2029-1-Bears', '2029-1-Bears']]
  .every(pk => bad('offer.new', withSide({ players: [], picks: pk, mc: 0 }))))
check('picks: the longest team name is fine', !bad('offer.new', withSide({ players: [], picks: ['2029-7-' + 'x'.repeat(40)], mc: 0 })))
check('mc: missing, text, a fraction, negative, over the cap', [undefined, '50', 1.5, -1, MAX_MC + 1, NaN, null].every(mc => bad('offer.new', withSide({ players: ['1'], picks: [], mc }))))
check('mc: 0 and the cap are fine', !bad('offer.new', withSide({ players: ['1'], picks: [], mc: 0 })) && !bad('offer.new', withSide({ players: ['1'], picks: [], mc: MAX_MC })) && MAX_MC === 10_000_000)
const many = n => Array.from({ length: n }, (_, i) => String(100 + i))
check(`at most ${MAX_PIECES} pieces a side`, !bad('offer.new', withSide({ players: many(20), picks: ['2029-1-A', '2029-2-A', '2029-3-A', '2029-4-A', '2029-5-A', '2029-6-A', '2029-7-A', '2030-1-A', '2030-2-A', '2030-3-A'], mc: 0 }))
  && !!bad('offer.new', withSide({ players: many(31), picks: [], mc: 0 })) && !!bad('offer.new', withSide({ players: many(25), picks: ['2029-1-A', '2029-2-A', '2029-3-A', '2029-4-A', '2029-5-A', '2029-6-A'], mc: 0 })) && MAX_PIECES === 30)
check('an empty deal', !!bad('offer.new', { to_team: 'Broncos', sides: { Falcons: side(), Broncos: side() } }) && !bad('offer.new', { to_team: 'Broncos', sides: { Falcons: side([], [], 5), Broncos: side() } }))
check('payload: missing, null, a list, text', !!bad('offer.new', undefined) && !!bad('offer.new', null) && !!bad('offer.approve', []) && !!bad('offer.cancel', 'O7'))

check('offer.approve / deny: id and revision', good('offer.approve', { offer_id: 'O7', rev: 3 })?.rev === 3 && good('offer.deny', { offer_id: 'O12', rev: 1 })?.offer_id === 'O12')
check('offer_id: wrong shape', ['o7', 'T7', 'O', 'O7x', 'O1234567890', '', 7, null, undefined, ' O7'].every(id => bad('offer.approve', { offer_id: id, rev: 1 }) && bad('offer.cancel', { offer_id: id })))
check('rev: zero, negative, a fraction, text, missing, huge', [0, -1, 1.5, '2', undefined, null, 2 ** 60].every(rev => bad('offer.approve', { offer_id: 'O7', rev }) && bad('offer.deny', { offer_id: 'O7', rev })))
p = good('offer.counter', { offer_id: 'O7', rev: 2, sides: deal })
check('offer.counter: id, revision, both sides (no team named, the other is whichever isn’t yours)', p && p.offer_id === 'O7' && p.rev === 2 && p.sides.Broncos.players[0] === '777', p)
check('offer.counter: needs the id, the revision and sides', !!bad('offer.counter', { rev: 2, sides: deal }) && !!bad('offer.counter', { offer_id: 'O7', sides: deal }) && !!bad('offer.counter', { offer_id: 'O7', rev: 2 }))
check('offer.counter: sides must be yours and one other', !!bad('offer.counter', { offer_id: 'O7', rev: 2, sides: { Jets: deal.Falcons, Broncos: deal.Broncos } }) && !!bad('offer.counter', { offer_id: 'O7', rev: 2, sides: { Falcons: deal.Falcons } }))
check('offer.counter: the same pieces rules', !!bad('offer.counter', { offer_id: 'O7', rev: 2, sides: { Falcons: side(['x']), Broncos: side(['1']) } }))
check('offer.cancel', good('offer.cancel', { offer_id: 'O7' })?.offer_id === 'O7' && !('rev' in good('offer.cancel', { offer_id: 'O7', rev: 3 })))
check('offer.cancel_all: nothing needed, nothing kept', JSON.stringify(good('offer.cancel_all', undefined)) === '{}' && JSON.stringify(good('offer.cancel_all', { x: 1 })) === '{}')
check('pref.dm: on and off only', good('pref.dm', { dm: 'on' })?.dm === 'on' && good('pref.dm', { dm: 'off' })?.dm === 'off' && [undefined, 'ON', true, 'maybe', ''].every(dm => bad('pref.dm', { dm })))

check('trade.vote: the trade id and approve or veto, nothing else kept', JSON.stringify(good('trade.vote', { trade_id: 'T12', vote: 'veto', junk: 1 })) === '{"trade_id":"T12","vote":"veto"}'
  && !!good('trade.vote', { trade_id: 'T1', vote: 'approve' }) && !!good('trade.vote', { trade_id: 'T123456789', vote: 'approve' }))
check('trade.vote: a bad id or a vote that is neither', ['T', 't12', 'T12x', 'O12', 'T1234567890', '', 5, null, undefined, 'T1; x'].every(trade_id => !!bad('trade.vote', { trade_id, vote: 'approve' }))
  && ['yes', 'APPROVE', '', 5, null, undefined, true].every(vote => !!bad('trade.vote', { trade_id: 'T12', vote })) && !!bad('trade.vote', undefined) && !!bad('trade.vote', 'T12'))
check('trade.force: choice and an optional reason, trimmed; the team isn’t needed', JSON.stringify(good('trade.force', { trade_id: 'T12', choice: 'approve' }, {})) === '{"trade_id":"T12","choice":"approve"}'
  && good('trade.force', { trade_id: 'T12', choice: 'veto', reason: '  too lopsided ' })?.reason === 'too lopsided'
  && !('reason' in good('trade.force', { trade_id: 'T12', choice: 'veto', reason: '   ' })) && !('reason' in good('trade.force', { trade_id: 'T12', choice: 'veto', reason: null })))
check('trade.force: a reason of 400 is fine, 401 is not; not text is not', !!good('trade.force', { trade_id: 'T12', choice: 'veto', reason: 'x'.repeat(400) }) && !!bad('trade.force', { trade_id: 'T12', choice: 'veto', reason: 'x'.repeat(401) })
  && !!bad('trade.force', { trade_id: 'T12', choice: 'veto', reason: 5 }) && !!bad('trade.force', { trade_id: 'T12', choice: 'maybe' }) && !!bad('trade.force', { trade_id: 'x', choice: 'veto' }) && !!bad('trade.force', {}))
check('trade.cancel: just the trade id', JSON.stringify(good('trade.cancel', { trade_id: 'T12', reason: 'x' }, {})) === '{"trade_id":"T12"}' && ['', 'T', 'O1', 'T12 ', 5, undefined].every(trade_id => !!bad('trade.cancel', { trade_id })))

// ---------- a request, as the member sees it ----------
check('a request: status and the bot’s answer, nothing else', JSON.stringify(requestView({ status: 'done', by_discord_id: '1', result: { ok: true, message: 'Sent', offer_id: 'O8', secret: 'x' } })) === '{"status":"done","result":{"ok":true,"message":"Sent","offer_id":"O8"}}', requestView({ status: 'done', result: { ok: true, message: 'Sent', offer_id: 'O8', secret: 'x' } }))
check('a request not answered yet', requestView({ status: 'new', result: null }).result === null && requestView({ status: 'weird' }).status === 'new' && requestView(null) === null)
check('a failed request keeps its message', requestView({ status: 'failed', result: { ok: false, message: 'Not your turn' } }).result.message === 'Not your turn')

// ---------- the function ----------
const ENV = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon', MONGODB_URI_READONLY: 'mongodb://ro', MONGODB_URI_INBOX: 'mongodb://in' }
const members = { 'tok-fan': fan, 'tok-falcons': falcons, 'tok-broncos': broncos, 'tok-stranger': stranger, 'tok-admin': admin, 'tok-nodiscord': { ...falcons, discordId: null } }
const ROW = 'a1b2c3d4e5f60718293a4b5c'
function world({ list = docs, prefs = {}, rows = {}, recent = 0, down = false } = {}) {
  const seen = { who: 0, reads: 0, kept: 0, added: [], counted: null, doc: null }
  return {
    seen,
    fetch: async (url, init) => {
      if (!String(url).includes('/rpc/sync_me')) throw new Error(`unexpected ${url}`)
      seen.who++
      const m = members[init.headers.Authorization.slice(7)]
      return m ? Response.json({ id: m.id, discord_id: m.discordId, username: `${m.team || 'no'}-owner`, team: m.team, role: m.role, perms: m.perms }) : new Response('{}', { status: 401 })
    },
    docs: async (env, kind) => { seen.reads++; if (down) throw new Error('down'); if (kind !== 'offer') throw new Error(kind); return list },
    doc: async (env, kind, id) => { seen.doc = [kind, id]; if (down) throw new Error('down'); return prefs[id] ?? null },
    kept: async (name, seconds, make) => { seen.kept++; seen.keptAs = [name, seconds]; return make() },
    add: async (env, row) => { if (down) throw new Error('down'); seen.added.push(row); return ROW },
    get: async (env, id) => { if (down) throw new Error('down'); return rows[id] ?? null },
    count: async (env, did, since) => { seen.counted = [did, since]; return recent },
  }
}
const ask = async (query, token, io = world(), env = ENV, init = {}) => {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) }
  const r = await offers(new Request(`https://site.test/api/offers${query}`, { ...init, headers }), env, io)
  return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control'), io }
}
const post = (body, token = 'tok-falcons', io = world(), env = ENV) => ask('', token, io, env, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })

let r = await ask('', 'tok-falcons')
check('your offers: only yours, with the DM switch', r.status === 200 && r.body.offers.map(o => o.id).join() === 'O9,O7,O5' && r.body.dm === 'on' && r.body.quietUntil === null, r.body)
check('never cached by a browser (it depends on who asks)', r.cache === 'no-store', r.cache)
check('the raw records are kept a few seconds, and shared', r.io.seen.kept === 1 && r.io.seen.keptAs.join() === 'bot-offers,5', r.io.seen)
check('the preference is read for your own Discord id', r.io.seen.doc?.join() === `trade_pref,${FALCONS}`, r.io.seen.doc)
r = await ask('', 'tok-falcons', world({ prefs: { [FALCONS]: { dm: 'off', quiet_until: NOW + 7200 } } }))
check('the DM switch: off, and when the bot may ask again', r.body.dm === 'off' && r.body.quietUntil === NOW + 7200, r.body)
r = await ask('', 'tok-stranger')
check('another owner: an empty list', r.status === 200 && r.body.offers.length === 0, r.body)
r = await ask('', 'tok-fan')
check('a fan: an empty list', r.status === 200 && r.body.offers.length === 0 && r.body.dm === 'on', r.body)
r = await ask('', 'tok-admin')
check('an admin: sees no offers', r.status === 200 && r.body.offers.length === 0, r.body)
r = await ask('', 'tok-nodiscord')
check('no Discord account on the sign-in: no offers (a team alone doesn’t show them), no preference read', r.status === 200 && r.body.offers.length === 0 && r.io.seen.doc === null, r.body)
r = await ask('')
check('signed out: refused', r.status === 401 && r.io.seen.reads === 0, r)
r = await ask('', 'tok-gone')
check('an expired sign-in: refused', r.status === 401, r)

r = await ask('?id=O7', 'tok-broncos')
check('one offer: the other owner', r.status === 200 && r.body.offer.id === 'O7' && r.body.offer.myTurn === true, r)
r = await ask('?id=o7', 'tok-falcons')
check('the id in any case', r.status === 200 && r.body.offer.id === 'O7' && r.body.offer.myTurn === false, r)
for (const [who, token] of [['another owner', 'tok-stranger'], ['a fan', 'tok-fan'], ['an admin', 'tok-admin']]) {
  r = await ask('?id=O7', token)
  check(`one offer: ${who} gets “not there”`, r.status === 404 && /no offer O7/.test(r.body.message), r)
}
r = await ask('?id=O3', 'tok-falcons')
check('one offer, finished more than 7 days ago: not there', r.status === 404, r)
r = await ask('?id=O404', 'tok-falcons')
check('no such offer', r.status === 404, r)
r = await ask('?id=7;drop', 'tok-falcons')
check('a bad id', r.status === 400 && r.io.seen.reads === 0, r)
r = await ask('?fresh=1', 'tok-falcons')
check('fresh=1 skips the few seconds’ cache', r.status === 200 && r.io.seen.kept === 0 && r.io.seen.reads === 1 && r.body.offers.length === 3, r.io.seen)
r = await ask('', 'tok-falcons', world({ down: true }))
check('the database is down: a plain message', r.status === 502 && !/down/.test(r.body.message), r)
r = await ask('', 'tok-falcons', world(), { ...ENV, MONGODB_URI_READONLY: '' })
check('the bot’s database not connected: says so', r.status === 503 && r.body.setup === true, r)
r = await ask('', 'tok-falcons', world(), { ...ENV, MONGODB_URI_INBOX: '' })
check('reading needs no inbox', r.status === 200, r)

// Discord ids come back from the database as BSON Long (they're longer than a JS number holds), and the edge cache stores
// documents as JSON, which turns a Long into {low, high, unsigned}. plain() writes them as decimal strings first.
const bsonRoundTrip = d => BSON.deserialize(BSON.serialize(d))
const longOffer = base({ owners: { Falcons: Long.fromString(FALCONS), Broncos: Long.fromString(BRONCOS) }, dms: { [BRONCOS]: { channel_id: Long.fromString('333333333333333333') } } })
const fromDb = bsonRoundTrip(longOffer)
check('the driver does hand ids back as Long (and small numbers as numbers)', fromDb.owners.Falcons._bsontype === 'Long' && fromDb.owners.Falcons.toString() === FALCONS && fromDb.rev === 2 && typeof fromDb.sides.Falcons.mc === 'number', fromDb.owners)
check('…and JSON ruins one', JSON.parse(JSON.stringify(fromDb)).owners.Falcons.low !== undefined && offerView(JSON.parse(JSON.stringify(fromDb)), falcons) === null)
const clean = plain(fromDb)
check('plain: every Long becomes its decimal string, anywhere in the document', clean.owners.Falcons === FALCONS && clean.owners.Broncos === BRONCOS && clean.dms[BRONCOS].channel_id === '333333333333333333', clean.owners)
check('plain: numbers, text, null, booleans, lists and the rest stay as they were', clean.rev === 2 && clean.status === 'live' && clean.trade_id === null && clean.sides.Falcons.players.join() === '501,502' && clean.sides.Broncos.players[0] === 777
  && clean.history.length === 2 && clean.history[0].what === 'sent the offer' && plain(null) === null && plain(undefined) === undefined && plain(7) === 7 && plain('x') === 'x' && plain(true) === true)
check('plain: a bigint becomes a string (JSON couldn’t write it), a date is left alone, the original isn’t changed', plain({ a: 123456789012345678901234567890n, b: [Long.fromString(FALCONS), { c: 5n }] }).a === '123456789012345678901234567890'
  && plain({ b: [Long.fromString(FALCONS), { c: 5n }] }).b[0] === FALCONS && plain({ b: [{ c: 5n }] }).b[0].c === '5' && plain(new Date(5)) instanceof Date && fromDb.owners.Falcons._bsontype === 'Long')
check('plain: a key called __proto__ stays a key', Object.keys(plain(JSON.parse('{"__proto__":{"a":1}}'))).join() === '__proto__' && ({}).a === undefined)
const cached = JSON.parse(JSON.stringify(clean))
check('a Long owner survives plain → JSON: its owner still sees the offer', offerView(cached, falcons)?.mine === 'Falcons' && offerView(cached, broncos)?.mine === 'Broncos' && offerView(cached, broncos).myTurn === true)
check('…and nobody else does', offerView(cached, stranger) === null && offerView(cached, admin) === null && offerView(cached, { ...admin, team: 'Broncos' }) === null && offerList([cached], falcons).length === 1)

// the same, through the real edge cache (kept) and /api/offers: the second read is a cache hit
const store = new Map()
globalThis.caches = { default: { match: async k => store.get(k.url)?.clone(), put: async (k, res) => { store.set(k.url, res) } } }
const longWorld = (list, base = world({ list })) => ({ ...base, kept })
r = await ask('', 'tok-falcons', longWorld(plain([fromDb])))
const first = r.body.offers.map(o => o.id).join()
r = await ask('', 'tok-falcons', longWorld(plain([fromDb])))
check('through the real cache: a miss then a hit, the owner sees the offer both times', first === 'O7' && r.body.offers.map(o => o.id).join() === 'O7' && store.size === 1, r.body)
r = await ask('?id=O7', 'tok-broncos', longWorld([]))
check('…the one-offer path reads the same cached copy', r.status === 200 && r.body.offer.myTurn === true, r)
r = await ask('', 'tok-stranger', longWorld([]))
check('…and a stranger still sees nothing from it', r.status === 200 && r.body.offers.length === 0, r.body)
store.clear()
r = await ask('', 'tok-falcons', longWorld([fromDb]))
r = await ask('', 'tok-falcons', longWorld([]))
check('(without plain the second, cached read would lose the owner: this is the bug it prevents)', r.body.offers.length === 0, r.body)
store.clear()
delete globalThis.caches

// the answer to a request
const rows = { [ROW]: { by_discord_id: FALCONS, status: 'done', result: { ok: true, message: 'Offer O8 sent to the Broncos.', offer_id: 'O8' } },
  ffffffffffffffffffffffff: { by_discord_id: BRONCOS, status: 'done', result: { ok: true, message: 'private' } } }
r = await ask(`?request=${ROW}`, 'tok-falcons', world({ rows }))
check('your request: its status and the bot’s answer', r.status === 200 && r.body.status === 'done' && r.body.result.offer_id === 'O8' && !('by_discord_id' in r.body), r)
r = await ask(`?request=${ROW}`, 'tok-broncos', world({ rows }))
check('someone else’s request: not there', r.status === 404, r)
r = await ask('?request=ffffffffffffffffffffffff', 'tok-falcons', world({ rows }))
check('another member’s request, by guessing its id: not there', r.status === 404 && !JSON.stringify(r.body).includes('private'), r)
r = await ask('?request=000000000000000000000000', 'tok-falcons', world({ rows }))
check('no such request', r.status === 404, r)
r = await ask('?request=nope', 'tok-falcons', world({ rows }))
check('a bad request id', r.status === 400, r)
r = await ask(`?request=${ROW}`, 'tok-nodiscord', world({ rows }))
check('no Discord account: can’t own a request', r.status === 404, r)
r = await ask(`?request=${ROW}`, 'tok-admin', world({ rows }))
check('an admin can’t read it either', r.status === 404, r)
r = await ask(`?request=${ROW}`, 'tok-falcons', world({ rows: { [ROW]: { by_discord_id: FALCONS, status: 'new', result: null } } }))
check('not answered yet', r.status === 200 && r.body.status === 'new' && r.body.result === null, r)

// filing a request
r = await post({ action: 'offer.new', payload: { to_team: 'Broncos', sides: deal } })
check('offer.new: filed, its id comes back', r.status === 200 && r.body.request === ROW && r.io.seen.added.length === 1, r)
let row = r.io.seen.added[0]
check('the row: who, what, when, nothing answered', row.action === 'offer.new' && row.by_discord_id === FALCONS && row.by_member_id === 'fa' && row.by_name === 'Falcons-owner'
  && row.status === 'new' && row.result === null && row.done_at === null && row.at instanceof Date && Math.abs(row.at - Date.now()) < 5000, row)
check('the row’s payload is the checked one', row.payload.to_team === 'Broncos' && row.payload.sides.Falcons.picks[0] === '2029-1-Falcons', row.payload)
check('the rate limit is asked about this member, for the last 10 minutes', r.io.seen.counted[0] === FALCONS && Math.abs((Date.now() - r.io.seen.counted[1]) - 10 * 60 * 1000) < 5000, r.io.seen.counted)
check('never cached', r.cache === 'no-store')
r = await post({ action: 'offer.counter', payload: { offer_id: 'O7', rev: 2, sides: deal } }, 'tok-broncos')
check('offer.counter by the other owner: filed under THEIR Discord id', r.status === 200 && r.io.seen.added[0].by_discord_id === BRONCOS && Object.keys(r.io.seen.added[0].payload.sides).join() === 'Broncos,Falcons', r)
r = await post({ action: 'offer.counter', payload: { offer_id: 'O7', rev: 2, sides: deal } }, 'tok-stranger')
check('offer.counter by an owner of a third team: sides must include THEIR team', r.status === 400 && r.io.seen.added.length === 0, r)
r = await post({ action: 'offer.approve', payload: { offer_id: 'O7', rev: 2 } }, 'tok-broncos')
check('offer.approve: filed with the member’s Discord id, not anything in the body', r.status === 200 && r.io.seen.added[0].by_discord_id === BRONCOS, r)
r = await post({ action: 'offer.cancel_all' })
check('offer.cancel_all with no payload', r.status === 200 && JSON.stringify(r.io.seen.added[0].payload) === '{}', r)
r = await post({ action: 'pref.dm', payload: { dm: 'off' } })
check('pref.dm', r.status === 200 && r.io.seen.added[0].payload.dm === 'off', r)
r = await post({ action: 'trade.new', payload: { to_team: 'Broncos', sides: deal } })
check('trade.new', r.status === 200 && r.io.seen.added[0].action === 'trade.new', r)

for (const [action, payload] of [['trade.vote', { trade_id: 'T12', vote: 'approve' }], ['trade.force', { trade_id: 'T12', choice: 'veto', reason: 'no' }], ['trade.cancel', { trade_id: 'T12' }]]) {
  r = await post({ action, payload }, 'tok-fan')
  check(`${action}: needs a Discord account but no team; filed under their Discord id`, r.status === 200 && r.io.seen.added[0].action === action && r.io.seen.added[0].by_discord_id === fan.discordId
    && r.io.seen.added[0].payload.trade_id === 'T12', r)
  r = await post({ action, payload }, 'tok-nodiscord')
  check(`${action}: no Discord account: refused`, r.status === 403 && r.io.seen.added.length === 0, r)
  r = await post({ action, payload }, null)
  check(`${action}: signed out: refused`, r.status === 401 && r.io.seen.added.length === 0, r)
  r = await post({ action, payload: { ...payload, trade_id: 'nope' } }, 'tok-fan')
  check(`${action}: a bad trade id: refused before anything is filed`, r.status === 400 && r.io.seen.added.length === 0, r)
}
r = await post({ action: 'trade.force', payload: { trade_id: 'T12', choice: 'veto', reason: 'x'.repeat(401) } }, 'tok-fan')
check('trade.force: a reason over 400 characters: refused', r.status === 400 && r.io.seen.added.length === 0, r)
r = await post({ action: 'trade.vote', payload: { trade_id: 'T12', vote: 'approve' } }, 'tok-fan', world({ recent: 50 }))
check('the same rate limit applies to votes', r.status === 429 && r.io.seen.added.length === 0, r)

r = await post({ action: 'offer.new', payload: { to_team: 'Broncos', sides: deal } }, null)
check('signed out: refused', r.status === 401 && r.io.seen.added.length === 0, r)
r = await post({ action: 'pref.dm', payload: { dm: 'on' } }, 'tok-gone')
check('an expired sign-in: refused', r.status === 401 && r.io.seen.added.length === 0, r)
r = await post({ action: 'offer.new', payload: { to_team: 'Broncos', sides: deal } }, 'tok-fan')
check('no team: refused for every action but pref.dm', r.status === 403 && /team owners/.test(r.body.message) && r.io.seen.added.length === 0, r)
for (const [action, payload] of [['offer.approve', { offer_id: 'O7', rev: 1 }], ['offer.cancel', { offer_id: 'O7' }], ['offer.cancel_all', {}], ['trade.new', { to_team: 'Broncos', sides: deal }]]) {
  r = await post({ action, payload }, 'tok-admin')
  check(`an admin with no team: ${action} refused`, r.status === 403 && r.io.seen.added.length === 0, r)
}
r = await post({ action: 'pref.dm', payload: { dm: 'off' } }, 'tok-fan')
check('no team: pref.dm is fine', r.status === 200 && r.io.seen.added[0].by_discord_id === fan.discordId, r)
r = await post({ action: 'pref.dm', payload: { dm: 'off' } }, 'tok-nodiscord')
check('no Discord account on the sign-in: refused, even for pref.dm', r.status === 403 && /Discord/.test(r.body.message) && r.io.seen.added.length === 0, r)
r = await post({ action: 'offer.new', payload: { to_team: 'Broncos', sides: deal } }, 'tok-nodiscord')
check('…and for the rest', r.status === 403 && r.io.seen.added.length === 0, r)
r = await post({ action: 'offer.hack', payload: {} })
check('an action that isn’t one of the eight', r.status === 400 && r.io.seen.added.length === 0, r)
for (const [what, body] of [['no action', { payload: {} }], ['an action that isn’t text', { action: 7 }], ['a list', []], ['text', '"hi"'], ['not JSON', 'nope{'], ['an empty body', '']]) {
  r = await post(body)
  check(`a body that is ${what}`, r.status === 400 && r.io.seen.added.length === 0, r)
}
r = await post({ action: 'offer.new', payload: { to_team: 'Broncos', sides: { Falcons: side(['x']), Broncos: side() } } })
check('a bad payload: the reason, nothing filed, no database touched', r.status === 400 && /player/.test(r.body.message) && r.io.seen.added.length === 0 && r.io.seen.counted === null, r)
r = await post({ action: 'offer.approve', payload: { offer_id: 'O7' } })
check('a missing revision', r.status === 400 && r.io.seen.added.length === 0, r)

// the rate limit: 10 in 10 minutes
r = await post({ action: 'offer.cancel', payload: { offer_id: 'O7' } }, 'tok-falcons', world({ recent: RATE_LIMIT - 1 }))
check('nine so far: the tenth goes through', r.status === 200 && r.io.seen.added.length === 1, r)
r = await post({ action: 'offer.cancel', payload: { offer_id: 'O7' } }, 'tok-falcons', world({ recent: RATE_LIMIT }))
check('ten so far: 429, a friendly message, nothing filed', r.status === 429 && /10 requests in 10 minutes/.test(r.body.message) && r.io.seen.added.length === 0, r)
r = await post({ action: 'pref.dm', payload: { dm: 'on' } }, 'tok-falcons', world({ recent: 50 }))
check('the limit covers pref.dm too', r.status === 429, r)

// not set up
r = await post({ action: 'pref.dm', payload: { dm: 'on' } }, 'tok-falcons', world(), { ...ENV, MONGODB_URI_INBOX: '' })
check('no MONGODB_URI_INBOX: 503 and setup', r.status === 503 && r.body.setup === true && r.io.seen.added.length === 0, r)
r = await post({ action: 'pref.dm', payload: { dm: 'on' } }, 'tok-falcons', world(), { ...ENV, MONGODB_URI_READONLY: '' })
check('no MONGODB_URI_READONLY: 503 and setup', r.status === 503 && r.body.setup === true && r.io.seen.added.length === 0, r)
r = await post({ action: 'pref.dm', payload: { dm: 'on' } }, 'tok-falcons', world({ down: true }))
check('the database is down: a plain message', r.status === 502 && !/down/.test(r.body.message), r)
r = await post({ action: 'pref.dm', payload: { dm: 'on' } }, 'tok-falcons', world(), { MONGODB_URI_READONLY: 'x', MONGODB_URI_INBOX: 'y' })
check('sign-in not set up on the server: 500, nothing filed', r.status === 500, r)

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
