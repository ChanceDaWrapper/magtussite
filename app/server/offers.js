// What a trade offer looks like on the site, worked out from the bot's own record of it. No network in here, so it can
// be checked on its own (app/server/offers.test.mjs). The bot is the only writer: the site reads an offer here, and
// asks for a change by filing a request (functions/api/offers.js writes it to the bot's `site_inbox`; the bot checks it
// with the same rules as Discord and answers).
//
// The bot's record ("offer" documents, id "O7"):
//   status live | agreed | denied | cancelled | expired      teams [from_team, to_team]      owners[team] = Discord id
//   sides[team] = { players: [roster id], picks: ["2029-1-Bears"], mc: n }    what that team SENDS (as in a trade)
//   rev (+1 on every counter), author (who wrote this revision), turn (whose move it is), approved[team] (this rev only)
//   created_at, moved_at, expires_at (unix seconds), history [{ at, by, what }], trade_id (set once it became a trade),
//   origin "discord" | "site"; channel_id (the offer's private chat in Discord, null once it's gone) and guild_id only leave
//   the server as a link (chatUrl); the bot's other chat_* fields never do.
//
// Who sees what: only the offer's two owners. Staff and admins do NOT (an offer is a private negotiation; they see the
// audit log's lines, not the pieces). Live offers show; a finished one (agreed, denied, cancelled, expired) shows for
// SHOW_DAYS after its last move.

import { MAX_ASKING, MAX_NOTE } from './block.js'

export const STATUSES = ['live', 'agreed', 'denied', 'cancelled', 'expired']
/** How long a finished offer stays in a member's list, counted from its last move. */
export const SHOW_DAYS = 7

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
/** unix seconds, from seconds, milliseconds, a Date or an ISO string; null when it isn't a time */
const time = v => {
  const n = typeof v === 'string' && /\D/.test(v.trim()) ? Date.parse(v) / 1000 : Number(v)
  if (!(n > 0)) return null
  return n > 1e11 ? Math.floor(n / 1000) : n
}
const text = v => String(v ?? '')

/** Which of the offer's two teams is this viewer's: only by their Discord account, matched against the owner the bot
 *  recorded for each team (as strings: the ids are longer than a JS number holds). Their team on the site does NOT
 *  count (staff can set their own), and neither does their role. null when they're neither owner. */
function mineOf(doc, me) {
  if (!me || !text(me.discordId).trim()) return null
  const owners = doc.owners || {}
  return doc.teams.find(t => text(owners[t]).trim() === text(me.discordId).trim()) ?? null
}

/** One offer as the site shows it to this viewer, or null when they may not see it (or it isn't a proper offer).
 *  now: unix seconds. */
export function offerView(doc, me, now = Date.now() / 1000) {
  if (!doc || !/^O\d+$/.test(text(doc.id)) || !Array.isArray(doc.teams) || doc.teams.length !== 2
    || !doc.teams.every(t => typeof t === 'string' && t) || !STATUSES.includes(doc.status)) return null
  const mine = mineOf(doc, me)
  if (!mine) return null

  const created = time(doc.created_at), moved = time(doc.moved_at) ?? created, expires = time(doc.expires_at)
  // A live offer past its expiry is over, even if the bot's 5-minute sweep hasn't marked it yet.
  const lapsed = doc.status === 'live' && expires !== null && now >= expires
  const status = lapsed ? 'expired' : doc.status
  if (status !== 'live') {
    const since = lapsed ? expires : moved
    if (since === null || now - since > SHOW_DAYS * 86400) return null
  }

  const sides = {}, approved = {}
  for (const team of doc.teams) {
    const side = (doc.sides || {})[team] || {}
    sides[team] = {
      players: (Array.isArray(side.players) ? side.players : []).map(text),
      picks: (Array.isArray(side.picks) ? side.picks : []).map(text),
      mc: Math.max(0, Math.round(Number(side.mc) || 0)),
    }
    approved[team] = !!(doc.approved || {})[team]
  }
  const live = status === 'live'
  const pick = t => doc.teams.find(x => same(x, t)) ?? null
  const turn = live ? pick(doc.turn) : null
  return {
    id: text(doc.id), n: Number(doc.n) || Number(text(doc.id).slice(1)), status, teams: [doc.teams[0], doc.teams[1]], sides,
    rev: Math.max(1, Math.round(Number(doc.rev) || 1)), author: pick(doc.author), turn, approved,
    mine, myTurn: live && turn !== null && same(turn, mine),
    at: { created, moved, expires },
    history: (Array.isArray(doc.history) ? doc.history : []).filter(h => h && typeof h === 'object').map(h => ({ at: time(h.at), by: text(h.by), what: text(h.what) })),
    tradeId: doc.trade_id ? text(doc.trade_id) : null,
    origin: doc.origin === 'site' || doc.origin === 'discord' ? doc.origin : null,
    chatUrl: chatUrl(doc),
  }
}

/** The link to the offer's private chat in Discord, or null when it has none (not made yet, or already deleted). Both ids
 *  are strings of digits (they're longer than a JS number holds). */
function chatUrl(doc) {
  const guild = text(doc.guild_id).trim(), channel = text(doc.channel_id).trim()
  return /^[0-9]+$/.test(guild) && /^[0-9]+$/.test(channel) ? `https://discord.com/channels/${guild}/${channel}` : null
}

/** Every offer this viewer may see, the most recently moved first. */
export function offerList(docs, me, now = Date.now() / 1000) {
  return (docs || []).map(d => offerView(d, me, now)).filter(Boolean)
    .sort((x, y) => (y.at.moved ?? y.at.created ?? 0) - (x.at.moved ?? x.at.created ?? 0) || y.n - x.n)
}

// ---------- what the site may ask the bot to do ----------

/** What a request asks for, and what the bot's inbox row (`site_inbox`) looks like once the bot has answered. */
export const ACTIONS = ['offer.new', 'offer.approve', 'offer.counter', 'offer.deny', 'offer.cancel', 'offer.cancel_all', 'trade.new', 'trade.vote', 'trade.force', 'trade.cancel', 'block.add', 'block.remove']
/** The requests that need a signed-in Discord account but not a team: the committee's own (a committee member may run
 *  no team). The bot checks the member's Discord roles itself. */
export const NO_TEAM = ['trade.vote', 'trade.force', 'trade.cancel', 'block.remove']
export const MAX_REASON = 400
/** At most this many requests from one member in this many minutes. */
export const RATE_LIMIT = 10
export const RATE_MINUTES = 10
export const MAX_MC = 10_000_000
export const MAX_PIECES = 30

const OFFER_ID = /^O\d{1,9}$/
const TRADE_ID = /^T\d{1,9}$/
const PLAYER_ID = /^\d{1,12}$/
const PICK_KEY = /^\d{4}-[1-7]-.{1,40}$/
// a team's name is a key in the bot's records: no dots, no $, nothing a database would read as a path or an operator
const TEAM_NAME = /^[^.$\u0000-\u001f]{1,40}$/

const plain = v => !!v && typeof v === 'object' && !Array.isArray(v)

function checkSide(who, s) {
  if (!plain(s)) return { error: `What the ${who} send is missing.` }
  const { players, picks, mc } = s
  if (!Array.isArray(players) || !players.every(p => typeof p === 'string' && PLAYER_ID.test(p))) return { error: `The ${who}’ players must be a list of player ids.` }
  if (!Array.isArray(picks) || !picks.every(k => typeof k === 'string' && PICK_KEY.test(k))) return { error: `The ${who}’ picks must look like 2029-1-Bears.` }
  if (!Number.isInteger(mc) || mc < 0 || mc > MAX_MC) return { error: `The ${who}’ MC must be a whole number from 0 to ${MAX_MC.toLocaleString('en-US')}.` }
  if (new Set(players).size !== players.length || new Set(picks).size !== picks.length) return { error: `The ${who} list the same piece twice.` }
  if (players.length + picks.length > MAX_PIECES) return { error: `A side can hold at most ${MAX_PIECES} players and picks.` }
  return { side: { players: [...players], picks: [...picks], mc } }
}

/** The two sides of a deal. `to`: the other team's name when the request names it (new offer, direct trade); a counter
 *  doesn't, so the other side is whichever key isn't the member's. Returns { sides } with the member's team first. */
function checkSides(sides, me, to) {
  if (!plain(sides)) return { error: 'The deal is missing its two sides.' }
  const keys = Object.keys(sides)
  if (keys.length !== 2) return { error: 'A deal has exactly two sides: your team and the other team.' }
  const mineKeys = keys.filter(k => same(k, me.team))
  if (mineKeys.length !== 1) return { error: `A deal has to include your team (${me.team}) and one other.` }
  const mine = mineKeys[0], other = keys.find(k => k !== mine)
  if (!TEAM_NAME.test(other)) return { error: 'The other team’s name isn’t valid.' }
  if (to !== undefined && !same(other, to)) return { error: 'The two sides must be your team and the team you’re dealing with.' }
  const a = checkSide(mine, sides[mine]), b = checkSide(other, sides[other])
  if (a.error || b.error) return { error: a.error || b.error }
  if (!a.side.players.length && !a.side.picks.length && !a.side.mc && !b.side.players.length && !b.side.picks.length && !b.side.mc) return { error: 'Put something in the deal first.' }
  return { sides: { [mine]: a.side, [other]: b.side } }
}

/** Check one request and boil it down to just the fields the bot reads: { payload } or { error } (a sentence for the
 *  member). me: the signed-in member, with the team they hold (for the side that must be theirs). */
export function checkRequest(action, payload, me) {
  if (!ACTIONS.includes(action)) return { error: 'That isn’t something the site can ask for.' }
  if (payload === undefined) payload = {}
  if (!plain(payload)) return { error: 'The request’s details are missing.' }
  const id = () => (typeof payload.offer_id === 'string' && OFFER_ID.test(payload.offer_id) ? payload.offer_id : null)
  const rev = () => (Number.isSafeInteger(payload.rev) && payload.rev >= 1 ? payload.rev : null)

  switch (action) {
    case 'offer.new':
    case 'trade.new': {
      const to = payload.to_team
      if (typeof to !== 'string' || !to.trim() || to.length > 40 || !TEAM_NAME.test(to)) return { error: 'Pick the team you’re dealing with.' }
      if (same(to, me.team)) return { error: 'You can’t make a trade with your own team.' }
      const s = checkSides(payload.sides, me, to)
      return s.error ? { error: s.error } : { payload: { to_team: to, sides: s.sides } }
    }
    case 'offer.counter': {
      if (!id() || !rev()) return { error: 'Say which offer, and which revision of it, you’re answering.' }
      const s = checkSides(payload.sides, me)
      return s.error ? { error: s.error } : { payload: { offer_id: id(), rev: rev(), sides: s.sides } }
    }
    case 'offer.approve':
    case 'offer.deny':
      if (!id() || !rev()) return { error: 'Say which offer, and which revision of it, you’re answering.' }
      return { payload: { offer_id: id(), rev: rev() } }
    case 'offer.cancel':
      return id() ? { payload: { offer_id: id() } } : { error: 'An offer’s id looks like O7.' }
    case 'offer.cancel_all':
      return { payload: {} }
    case 'block.add':
    case 'block.remove': {
      const pid = typeof payload.player_id === 'string' ? payload.player_id : Number.isSafeInteger(payload.player_id) ? String(payload.player_id) : ''
      if (!PLAYER_ID.test(pid)) return { error: 'Pick a player.' }
      if (action === 'block.remove') return { payload: { player_id: pid } }
      const note = payload.note === undefined || payload.note === null ? '' : payload.note
      const asking = payload.asking === undefined || payload.asking === null ? '' : payload.asking
      if (typeof note !== 'string' || note.trim().length > MAX_NOTE) return { error: `The note can be at most ${MAX_NOTE} characters.` }
      if (typeof asking !== 'string' || asking.trim().length > MAX_ASKING) return { error: `What you’re asking for can be at most ${MAX_ASKING} characters.` }
      return { payload: { player_id: pid, note: note.trim(), asking: asking.trim() } }
    }
    case 'trade.vote': {
      const tid = typeof payload.trade_id === 'string' && TRADE_ID.test(payload.trade_id) ? payload.trade_id : null
      if (!tid) return { error: 'A trade’s id looks like T12.' }
      if (payload.vote !== 'approve' && payload.vote !== 'veto') return { error: 'A vote is approve or veto.' }
      return { payload: { trade_id: tid, vote: payload.vote } }
    }
    case 'trade.force': {
      const tid = typeof payload.trade_id === 'string' && TRADE_ID.test(payload.trade_id) ? payload.trade_id : null
      if (!tid) return { error: 'A trade’s id looks like T12.' }
      if (payload.choice !== 'approve' && payload.choice !== 'veto') return { error: 'A trade is forced through (approve) or down (veto).' }
      const reason = payload.reason === undefined || payload.reason === null ? '' : payload.reason
      if (typeof reason !== 'string' || reason.length > MAX_REASON) return { error: `The reason can be at most ${MAX_REASON} characters.` }
      return { payload: { trade_id: tid, choice: payload.choice, ...(reason.trim() ? { reason: reason.trim() } : {}) } }
    }
    case 'trade.cancel':
      return typeof payload.trade_id === 'string' && TRADE_ID.test(payload.trade_id) ? { payload: { trade_id: payload.trade_id } } : { error: 'A trade’s id looks like T12.' }
  }
  return { error: 'That isn’t something the site can ask for.' }
}

/** What a member may see of one of their requests: how far along it is, and the bot's answer. */
export function requestView(row) {
  if (!row) return null
  const r = row.result && typeof row.result === 'object' ? row.result : null
  return {
    status: ['new', 'working', 'done', 'failed'].includes(row.status) ? row.status : 'new',
    result: r ? {
      ok: !!r.ok, message: text(r.message),
      ...(r.offer_id ? { offer_id: text(r.offer_id) } : {}), ...(r.trade_id ? { trade_id: text(r.trade_id) } : {}),
    } : null,
  }
}
