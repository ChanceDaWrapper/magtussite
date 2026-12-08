// What a trade looks like on the site, worked out from the bot's own record of it. No network in here, so it can
// be checked on its own (app/server/trades.test.mjs). The rules are the bot's (Magtus Bot, bot/trades.py); the site
// only ever reads a trade. Building one, voting and moving the MC all stay in Discord.
//
// The bot's record ("trade" documents, id "T12"):
//   teams [a, b]; sides[team] = { players: [roster id], picks: ["2029-1-Bears"], mc: n }   what that team SENDS
//   owners[team] = Discord id; accepted[team]; votes[Discord id] = { vote, name, reason, at }   (a veto takes no
//   reason now: trades vetoed before that kept theirs)
//   status open -> pending (the committee votes) -> approved (MC moved, waiting on Madden) -> done
//                                               \-> vetoed          open/pending -> cancelled
//   snapshot[team] (written when it's approved): the pieces by name with the value each had that day
//
// What the league keeps (the commissioner's rules):
//   - a trade still being built is wiped after BUILD_HOURS. The bot deletes it; the site stops showing it at the same
//     moment, whether or not the bot has got to it yet.
//   - a trade that's called off isn't kept at all. The bot deletes it; the site never shows one.
//   - vetoed, voting, approved and completed trades stay.
//   - an approved trade counts as completed once the site's latest pull from Madden shows it made (madeInGame).
//
// Who sees what:
//   anyone             a trade once it has been sent to the committee: the pieces, the values, the vote count AND
//                      who voted which way with each veto's reason (the committee's votes are fully public)
//   owners, staff      also the trade's history ("owners": a signed-in member who owns a team; "staff": an admin
//                      or anyone with a permission ticked)
//   the two owners,    a trade still being built. Nobody else: it's a private negotiation until Submit is pressed.
//   staff
//
// Who may act on a pending trade (from the bot's "trade_roles" document, which the bot refreshes every 10 minutes:
// { committee: [Discord id], override: [Discord id], at }). The site only uses it to decide which buttons to show;
// the bot checks the member's roles itself when the request arrives (app/functions/api/offers.js files it).
//   committee   Approve / Veto, unless their own team is in the trade
//   override    Force approve / Force deny, and Cancel trade / Remove: only members holding the trade override role

export const STATUSES = ['open', 'pending', 'approved', 'vetoed', 'done', 'cancelled']
/** How long a trade can sit being built before it's wiped, from when it was started. */
export const BUILD_HOURS = 24

// What MC counts for in a trade: the commissioner's MC trade value table, the same points as the bot's
// trades.mc_anchors() (each amount of MC stands for a pick; the value is that pick's on the league's chart).
// 400 MC = a top 10 pick ... 2 MC = a mid 7th. If the bot's MC_PICKS changes, change these to match.
export const MC_POINTS = [[0, 0], [2, 95.7], [20, 222], [25, 252.4], [30, 287.4], [35, 330.8], [50, 386.9], [100, 446.9],
  [125, 513.8], [150, 615.4], [200, 724.9], [250, 909.6], [325, 1228.9], [400, 1505.7]]

// The same table as the bot's trades.MC_PICKS, as [MC, round, slot]: what each amount of MC "is about" as a draft
// pick. Keep both in step: if the commissioner's table changes, change the bot's rows and these together.
export const MC_PICKS = [[400, 1, 10], [325, 1, 16], [250, 1, 28], [200, 2, 5], [150, 2, 16], [125, 2, 27], [100, 3, 5],
  [50, 3, 16], [35, 3, 27], [30, 4, 5], [25, 4, 16], [20, 4, 27], [2, 7, 16]]

const ORD = ['th', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th']

/** The overall pick an amount of MC stands for, or null for none or under the lowest row. Whole-number arithmetic
 *  that rounds half up, exactly as the bot's trades._mc_overall does (a straight line between two rows; past the top
 *  row the last stretch's slope, never above the No. 1 pick). */
function mcOverall(mc) {
  const n = Math.floor(Number(mc))
  if (!Number.isFinite(n)) return null
  const rows = MC_PICKS.map(([m, r, sl]) => [m, (r - 1) * 32 + sl]).sort((a, b) => a[0] - b[0])
  if (n <= 0 || n < rows[0][0]) return null
  let i = 1
  while (i < rows.length - 1 && n > rows[i][0]) i++
  const [m0, o0] = rows[i - 1], [m1, o1] = rows[i]
  const den = m1 - m0
  const top = o0 * den + (o1 - o0) * (n - m0)
  return Math.max(1, Math.floor((2 * top + den) / (2 * den)))
}

/** The pick an amount of MC is about worth, as the bot's trades.mc_pick words it: "about a mid 3rd", "about the No. 1
 *  pick", "not worth a pick" (under the lowest row), or '' for no MC. */
export function mcPick(mc) {
  const n = Math.floor(Number(mc))
  if (!Number.isFinite(n) || n <= 0) return ''
  const overall = mcOverall(n)
  if (overall === null) return 'not worth a pick'
  if (overall === 1) return 'about the No. 1 pick'
  const rnd = Math.ceil(overall / 32), slot = overall - (rnd - 1) * 32
  const where = slot <= 10 ? 'early' : slot <= 21 ? 'mid' : 'late'
  return `about ${where === 'early' ? 'an' : 'a'} ${where} ${rnd}${ORD[rnd]}`
}

/** Python's round(x, 1): the exact binary value of x to one decimal, and a tie (only possible at .25 and .75, which
 *  doubles hold exactly) to the even tenth. (Math.round(x * 10) / 10 is off by 0.1 at a few amounts, 17, 165, 175, 185
 *  and 225 MC for one. toFixed(1) is exact too but sends a tie up, so ties are done by hand.) */
function round1(x) {
  const t = x * 10
  if (Number.isInteger(x * 4) && !Number.isInteger(x * 2)) {
    const low = Math.floor(t)
    return (low % 2 === 0 ? low : low + 1) / 10
  }
  return Number(x.toFixed(1))
}

/** What an amount of MC is worth on the same scale as players and picks: a straight line between two rows of the
 *  table, and past the top row the last stretch's slope, rounded exactly as the bot's trades.mc_value rounds it
 *  (Python's round(x, 1)), so a card and the bot never differ by a tenth. */
export function mcValue(mc) {
  const x = Number(mc)
  if (!Number.isFinite(x) || x <= 0) return 0
  for (let i = 1; i < MC_POINTS.length; i++) {
    const [x0, y0] = MC_POINTS[i - 1], [x1, y1] = MC_POINTS[i]
    if (x <= x1) return round1(y0 + (y1 - y0) * (x - x0) / (x1 - x0))
  }
  const [x0, y0] = MC_POINTS[MC_POINTS.length - 2], [x1, y1] = MC_POINTS[MC_POINTS.length - 1]
  return round1(y1 + (y1 - y0) * (x - x1) / (x1 - x0))
}

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const time = v => (Number(v) > 0 ? Number(v) : null)
const staff = me => !!me && (me.role === 'admin' || (me.perms || []).length > 0)

/** Still a private negotiation: being built. */
export const isDraft = doc => doc.status === 'open'

/** Gone, by the league's rules, even if the bot hasn't deleted it yet: called off, or built for more than
 *  BUILD_HOURS without being submitted. now: unix seconds. */
export function gone(doc, now = Date.now() / 1000) {
  if (doc.status === 'cancelled') return true
  if (doc.status !== 'open') return false
  const started = time(doc.created_at)
  return !started || now - started >= BUILD_HOURS * 3600
}

/** Which way the committee is leaning: 'approve', 'veto', 'split' (tied), or null with no votes yet. */
export function lean(approve, veto) {
  if (!approve && !veto) return null
  return approve > veto ? 'approve' : veto > approve ? 'veto' : 'split'
}

/** Is this member one of the trade's two owners? By their Discord account, or by the team they hold on the site. */
export function inTrade(doc, me) {
  if (!me) return false
  const owners = Object.values(doc.owners || {}).filter(Boolean).map(String)
  return (!!me.discordId && owners.includes(String(me.discordId))) || (!!me.team && (doc.teams || []).some(t => same(t, me.team)))
}

/** What this viewer may see of a trade: null (nothing), or { names } (names: the history and the bot's notes on it;
 *  who voted and why is public, so it doesn't wait on this). */
export function sight(doc, me, now = Date.now() / 1000) {
  if (!doc || !Array.isArray(doc.teams) || doc.teams.length !== 2 || !STATUSES.includes(doc.status) || gone(doc, now)) return null
  const close = staff(me) || inTrade(doc, me)
  if (isDraft(doc) && !close) return null
  return { names: close || !!(me && me.team) }
}

/** This member's roles on the committee side, from the bot's "trade_roles" document (null or malformed: neither). The
 *  ids are compared as strings: a Discord id is longer than a JS number holds. */
export function rolesOf(doc, me) {
  const id = me && me.discordId ? String(me.discordId).trim() : ''
  const has = list => !!id && Array.isArray(list) && list.some(x => String(x).trim() === id)
  return { committee: has(doc && doc.committee), override: has(doc && doc.override) }
}

function discordPost(guild, channel, message) {
  return guild && channel && message ? `https://discord.com/channels/${guild}/${channel}/${message}` : null
}

/** One trade as the site shows it to this viewer, or null when they may not see it. now: unix seconds. roles: this
 *  viewer's `rolesOf` (none: no buttons). */
export function tradeView(doc, me, now = Date.now() / 1000, roles = null) {
  const see = sight(doc, me, now)
  if (!see) return null
  const frozen = (doc.status === 'approved' || doc.status === 'done') && !!doc.snapshot
  const sides = {}
  for (const team of doc.teams) {
    const side = (doc.sides || {})[team] || {}
    const snap = frozen ? doc.snapshot[team] : null
    const mc = Math.max(0, Math.round(Number(side.mc) || 0))
    sides[team] = {
      owner: !!(doc.owners || {})[team],
      accepted: doc.status === 'open' ? !!(doc.accepted || {})[team] : null,
      // frozen: named and valued as they were the day it was approved. Otherwise just which pieces: the page fills
      // in today's names and values from the site's own files.
      players: snap ? (snap.players || []).map(p => ({ id: String(p.id), name: String(p.name ?? p.id), pos: String(p.pos || ''), ovr: num(p.ovr), value: num(p.value) }))
        : (side.players || []).map(id => ({ id: String(id) })),
      picks: snap ? (snap.picks || []).map(k => ({ key: String(k.key), label: String(k.label ?? k.key), value: num(k.value) }))
        : (side.picks || []).map(key => ({ key: String(key) })),
      mc,
      // An approved trade keeps what its MC counted for that day; one approved before MC was valued has none.
      mcValue: mc ? (snap ? num(snap.mc_value) : mcValue(mc)) : 0,
      value: snap ? num(snap.value) : null,
    }
  }

  const cast = Object.values(doc.votes || {}).filter(v => v && (v.vote === 'approve' || v.vote === 'veto')).sort((a, b) => (a.at || 0) - (b.at || 0))
  const voted = doc.status !== 'open' || cast.length > 0
  const approve = cast.filter(v => v.vote === 'approve').length, veto = cast.filter(v => v.vote === 'veto').length
  const [a, b] = doc.teams
  // MC the bot took from one owner but couldn't hand to the other: an admin pays it by hand.
  const stuck = Object.entries(doc.mc_moves || {}).filter(([, m]) => m && m.out && !m.in)
    .map(([team, m]) => ({ from: team, to: same(team, a) ? b : a, amount: Number(m.amount) || 0 }))

  // What this viewer's own vote is, and whether they may cast one: a committee member on a pending trade that their
  // own team (by Discord account, or the team they hold) isn't in.
  const mine = me && me.discordId ? (doc.votes || {})[String(me.discordId).trim()] : null
  const pending = doc.status === 'pending'
  const involved = inTrade(doc, me)

  return {
    id: String(doc.id), n: Number(doc.n) || 0, status: doc.status, teams: [a, b], sides, frozen,
    myVote: pending && mine && (mine.vote === 'approve' || mine.vote === 'veto') ? mine.vote : null,
    canVote: pending && !!(roles && roles.committee) && !involved,
    involved,
    // whether an offer both owners approved made this trade (false: one owner sent it straight to the committee)
    viaOffer: !!doc.offer_id,
    votes: voted ? {
      approve, veto, lean: lean(approve, veto),
      // how many decide it and how big the committee is, when the bot wrote them on the trade
      needed: num(doc.votes_needed), committee: num(doc.committee_size),
      // who voted which way, and each veto's reason: public, for anyone who can see the trade at all
      list: cast.map(v => ({ name: String(v.name || 'Someone'), vote: v.vote, reason: v.vote === 'veto' ? String(v.reason || '') : '', at: time(v.at) })),
    } : null,
    at: { created: time(doc.created_at), submitted: time(doc.submitted_at), decided: time(doc.decided_at ?? doc.approved_at), done: time(doc.done_at), updated: time(doc.updated_at) },
    history: see.names ? (doc.history || []).map(h => ({ at: time(h.at), by: String(h.by || ''), what: String(h.what || '') })) : null,
    // when a trade still being built is wiped (unix seconds)
    expires: doc.status === 'open' && time(doc.created_at) ? time(doc.created_at) + BUILD_HOURS * 3600 : null,
    note: doc.status === 'cancelled' && doc.cancelled_reason ? String(doc.cancelled_reason) : null,
    held: see.names && doc.status === 'pending' && doc.decision_error ? String(doc.decision_error) : null,
    stuck: see.names ? stuck : [],
    // The trade's post in Discord (opens only for someone in the server): the result post in the approved / denied
    // channel once there is one (the bot deletes the committee's post when it decides a trade), else the committee's.
    post: doc.status !== 'open' && doc.guild_id ? discordPost(doc.guild_id, doc.result_channel_id, doc.result_message_id)
      || discordPost(doc.guild_id, doc.pending_channel_id, doc.pending_message_id) : null,
  }
}

/** Every trade this viewer may see, newest first. */
export function tradeList(docs, me, now = Date.now() / 1000, roles = null) {
  return (docs || []).map(d => tradeView(d, me, now, roles)).filter(Boolean).sort((x, y) => y.n - x.n)
}

/** Has an approved trade been made in Madden, going by the site's latest pull? Every player each team sent is on the
 *  other team's roster now (the same man: the id AND the name, because EA hands a retired player's id to someone
 *  new), and every pick each team sent is the other team's on the pick list (which follows the trade log Madden
 *  exports). A pick that's no longer on the list (its draft has been held) doesn't count either way. At least one
 *  piece has to show it, so a trade of MC alone never does: an admin marks that one done in Discord.
 *  view: tradeView's answer. rosterOf(id): { name, team } for the player with that roster id now, or null.
 *  pickOwner(key): who holds that pick ("2029-1-Bears") now, or null when it's not on the list. */
export function madeInGame(view, rosterOf, pickOwner) {
  if (!view || view.status !== 'approved') return false
  const [a, b] = view.teams
  let shown = 0
  for (const [from, to] of [[a, b], [b, a]]) {
    const side = view.sides[from]
    for (const p of side.players) {
      const now = rosterOf(p.id)
      if (!now || (p.name && !same(now.name, p.name)) || !same(now.team, to)) return false
      shown++
    }
    for (const k of side.picks) {
      const owner = pickOwner(k.key)
      if (owner === null || owner === undefined) continue
      if (!same(owner, to)) return false
      shown++
    }
  }
  return shown > 0
}
