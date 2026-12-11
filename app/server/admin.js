// What the head honchos' dashboard shows, worked out from the bot's own records. No network in here (app/server/admin.test.mjs).
// functions/api/admin.js decides WHO may see it (the trade override role: a 403 for everyone else) before any of this is read.
//
// Inputs: the bot's "trade" and "offer" documents, the "activity_outs" document and "admin_status" (bot/admin_status.py).
// Offers are private negotiations, so only their number leaves here, never their pieces or teams.
import { outsView } from './outs.js'

const num = v => (Number.isFinite(v) ? v : null)
const str = v => (typeof v === 'string' ? v : null)

/** Trades sent to the committee and still waiting: who is in them and where the vote stands. */
export function pendingTrades(docs) {
  const rows = []
  for (const d of Array.isArray(docs) ? docs : []) {
    if (!d || d.status !== 'pending' || !Array.isArray(d.teams)) continue
    const votes = Object.values(d.votes && typeof d.votes === 'object' ? d.votes : {}).filter(Boolean)
    rows.push({ id: String(d.id), teams: d.teams.map(String), approve: votes.filter(v => v.vote === 'approve').length, veto: votes.filter(v => v.vote === 'veto').length,
      needed: num(d.votes_needed), committee: num(d.committee_size), submitted_at: num(d.submitted_at) })
  }
  return rows.sort((a, b) => (a.submitted_at ?? 0) - (b.submitted_at ?? 0))
}

/** The bot's admin_status document, cleaned (anything missing is null / empty: the bot may not have published it yet). */
export function statusView(doc) {
  const d = doc && typeof doc === 'object' ? doc : {}
  const inbox = d.inbox && typeof d.inbox === 'object' ? d.inbox : {}
  const bot = d.bot && typeof d.bot === 'object' ? d.bot : {}
  const data = d.data && typeof d.data === 'object' ? d.data : {}
  const week = bot.week && typeof bot.week === 'object' ? bot.week : null
  return {
    published: num(d.at),
    quiet: (Array.isArray(d.quiet) ? d.quiet : []).filter(q => q && typeof q.team === 'string').map(q => ({ team: q.team, weeks: num(q.weeks) ?? 0, since_week: num(q.since_week) })),
    inbox: { queue: num(inbox.queue), oldest_new_at: num(inbox.oldest_new_at), last_done_at: num(inbox.last_done_at), failed_24h: num(inbox.failed_24h) },
    bot: { started_at: num(bot.started_at), week: week ? { season: num(week.season), stage: str(week.stage), week: num(week.week) } : null, site_fetch_at: num(bot.site_fetch_at) },
    data: { built: str(data.built), abilities: data.abilities === true },
  }
}

export function adminView({ trades, offers, outs, status }) {
  return {
    league: {
      pending: pendingTrades(trades),
      liveOffers: (Array.isArray(offers) ? offers : []).filter(o => o && o.status === 'live').length,
      outs: outsView(outs),
    },
    bot: statusView(status),
  }
}
