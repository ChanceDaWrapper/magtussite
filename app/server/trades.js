// What a trade looks like on the site, worked out from the bot's own record of it. No network in here, so it can
// be checked on its own (app/server/trades.test.mjs). The rules are the bot's (Magtus Bot, bot/trades.py); the site
// only ever reads a trade. Building one, voting and moving the MC all stay in Discord.
//
// The bot's record ("trade" documents, id "T12"):
//   teams [a, b]; sides[team] = { players: [roster id], picks: ["2029-1-Bears"], mc: n }   what that team SENDS
//   owners[team] = Discord id; accepted[team]; votes[Discord id] = { vote, name, reason, at }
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
//   anyone             a trade once it has been sent to the committee: the pieces, the values, the vote COUNT
//   owners, staff      also who voted, each veto's reason and the trade's history ("owners": a signed-in member
//                      who owns a team; "staff": an admin or anyone with a permission ticked)
//   the two owners,    a trade still being built. Nobody else: it's a private negotiation until Submit is pressed.
//   staff

export const STATUSES = ['open', 'pending', 'approved', 'vetoed', 'done', 'cancelled']
/** How long a trade can sit being built before it's wiped, from when it was started. */
export const BUILD_HOURS = 24

// What MC counts for in a trade: the commissioner's MC trade value table, the same points as the bot's
// trades.mc_anchors() (each amount of MC stands for a pick; the value is that pick's on the league's chart).
// 400 MC = a top 10 pick ... 2 MC = a mid 7th. If the bot's MC_PICKS changes, change these to match.
export const MC_POINTS = [[0, 0], [2, 95.7], [20, 222], [25, 252.4], [30, 287.4], [35, 330.8], [50, 386.9], [100, 446.9],
  [125, 513.8], [150, 615.4], [200, 724.9], [250, 909.6], [325, 1228.9], [400, 1505.7]]

/** What an amount of MC is worth on the same scale as players and picks: a straight line between two rows of the
 *  table, and past the top row the last stretch's slope (the bot's mc_value). */
export function mcValue(mc) {
  const x = Number(mc)
  if (!Number.isFinite(x) || x <= 0) return 0
  let i = MC_POINTS.findIndex(p => x <= p[0])
  if (i < 1) i = MC_POINTS.length - 1
  const [x0, y0] = MC_POINTS[i - 1], [x1, y1] = MC_POINTS[i]
  return Math.round((y0 + (y1 - y0) * (x - x0) / (x1 - x0)) * 10) / 10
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

/** What this viewer may see of a trade: null (nothing), or { names } (names: who voted, the reasons, the history). */
export function sight(doc, me, now = Date.now() / 1000) {
  if (!doc || !Array.isArray(doc.teams) || doc.teams.length !== 2 || !STATUSES.includes(doc.status) || gone(doc, now)) return null
  const close = staff(me) || inTrade(doc, me)
  if (isDraft(doc) && !close) return null
  return { names: close || !!(me && me.team) }
}

/** One trade as the site shows it to this viewer, or null when they may not see it. now: unix seconds. */
export function tradeView(doc, me, now = Date.now() / 1000) {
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

  return {
    id: String(doc.id), n: Number(doc.n) || 0, status: doc.status, teams: [a, b], sides, frozen,
    votes: voted ? {
      approve, veto, lean: lean(approve, veto),
      // how many decide it and how big the committee is, when the bot wrote them on the trade
      needed: num(doc.votes_needed), committee: num(doc.committee_size),
      list: see.names ? cast.map(v => ({ name: String(v.name || 'Someone'), vote: v.vote, reason: v.vote === 'veto' ? String(v.reason || '') : '', at: time(v.at) })) : null,
    } : null,
    at: { created: time(doc.created_at), submitted: time(doc.submitted_at), decided: time(doc.decided_at ?? doc.approved_at), done: time(doc.done_at), updated: time(doc.updated_at) },
    history: see.names ? (doc.history || []).map(h => ({ at: time(h.at), by: String(h.by || ''), what: String(h.what || '') })) : null,
    // when a trade still being built is wiped (unix seconds)
    expires: doc.status === 'open' && time(doc.created_at) ? time(doc.created_at) + BUILD_HOURS * 3600 : null,
    note: doc.status === 'cancelled' && doc.cancelled_reason ? String(doc.cancelled_reason) : null,
    held: see.names && doc.status === 'pending' && doc.decision_error ? String(doc.decision_error) : null,
    stuck: see.names ? stuck : [],
    // The committee's post in Discord (opens only for someone in the server).
    post: doc.status !== 'open' && doc.guild_id && doc.pending_channel_id && doc.pending_message_id
      ? `https://discord.com/channels/${doc.guild_id}/${doc.pending_channel_id}/${doc.pending_message_id}` : null,
  }
}

/** Every trade this viewer may see, newest first. */
export function tradeList(docs, me, now = Date.now() / 1000) {
  return (docs || []).map(d => tradeView(d, me, now)).filter(Boolean).sort((x, y) => y.n - x.n)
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
