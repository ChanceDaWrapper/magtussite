// Made-up trade offers for the demo backend (demo.ts), and a stand-in for the bot that acts on requests the way the real
// one does (the moves and limits of the build plan: handoffs/trade-offers-build-plan.md, 3.2, 3.3 and 5a). The real bot is
// the only writer of offers; here "the bot" is just these functions changing the demo's own records. Development only.
import type { Member, OfferAction, OfferPayload, OfferResult, OfferSide, OfferStatus, TradeRoles } from './types'
import type { TradeDoc } from '../../../server/trades.js'

export type DemoOffer = {
  id: string; n: number; status: OfferStatus; teams: [string, string]; owners: Record<string, string>; sides: Record<string, OfferSide>
  rev: number; author: string; turn: string; approved: Record<string, boolean>; origin: 'discord' | 'site'
  created_at: number; moved_at: number; expires_at: number; trade_id: string | null
  history: { at: number; by: string; what: string }[]
}
export type DemoPref = { dm: 'on' | 'off'; quiet_until: number }
/** What the stand-in bot keeps (the demo's Store has these fields). */
export type DemoWorld = { offers: DemoOffer[]; made: TradeDoc[]; prefs: Record<string, DemoPref>; removed: string[] }

/** Who sits on the committee and who holds the trade override role in the demo (the bot's "trade_roles" document): the
 *  commissioner holds both, the Falcons' owner votes, the fan neither. */
export const DEMO_ROLES: Record<string, TradeRoles> = {
  '100000000000000001': { committee: true, override: true },
  '100000000000000002': { committee: true, override: false },
}
export const demoRoles = (discordId: string | null | undefined): TradeRoles => DEMO_ROLES[discordId ?? ''] ?? { committee: false, override: false }

const HOUR = 3600
/** The same Discord ids as the demo members and the made-up trades in demo.ts. */
const OWNERS: Record<string, string> = {
  Broncos: '100000000000000001', Falcons: '100000000000000002', Bears: '100000000000000004', Jets: '100000000000000005',
  Lions: '100000000000000006', Chiefs: '100000000000000007',
}
/** Every team has an owner in the demo; the ones above are the made-up people the rest of the demo mentions. */
export const demoOwnerOf = (team: string) => OWNERS[team] ?? `1000000000000${String([...team].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100000, 7)).padStart(5, '0')}`
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const the = (team: string) => `the ${team}`
const The = (team: string) => `The ${team}`

export function demoOffers(): DemoOffer[] {
  const now = Math.floor(Date.now() / 1000), ago = (h: number) => now - Math.round(h * HOUR)
  const offer = (o: Omit<DemoOffer, 'owners' | 'created_at' | 'expires_at' | 'trade_id'> & { created: number; trade_id?: string }): DemoOffer => ({
    ...o, trade_id: o.trade_id ?? null, owners: { [o.teams[0]]: demoOwnerOf(o.teams[0]), [o.teams[1]]: demoOwnerOf(o.teams[1]) },
    created_at: o.created, expires_at: o.moved_at + 48 * HOUR,
  })
  return [
    // the Broncos' counter to the Falcons: it's the Falcons' move (what u-owner sees as "waiting on you")
    offer({ id: 'O9', n: 9, status: 'live', teams: ['Broncos', 'Falcons'], rev: 2, author: 'Broncos', turn: 'Falcons', approved: { Broncos: false, Falcons: false }, origin: 'site',
      sides: { Broncos: { players: ['555222438'], picks: [], mc: 0 }, Falcons: { players: ['555223106'], picks: ['2029-2-Falcons', '2029-3-Falcons', '2029-4-Falcons', '2030-2-Falcons'], mc: 0 } },
      created: ago(20), moved_at: ago(3),
      history: [{ at: ago(20), by: 'Falcons (demo)', what: 'sent the offer' }, { at: ago(3), by: 'Commissioner (demo)', what: 'countered (revision 2)' }] }),
    // the Falcons' offer to the Jets: waiting on the Jets
    offer({ id: 'O8', n: 8, status: 'live', teams: ['Falcons', 'Jets'], rev: 1, author: 'Falcons', turn: 'Jets', approved: { Falcons: false, Jets: false }, origin: 'discord',
      sides: { Falcons: { players: ['555223963'], picks: ['2029-1-Falcons'], mc: 0 }, Jets: { players: ['555223007'], picks: [], mc: 0 } },
      created: ago(7), moved_at: ago(7), history: [{ at: ago(7), by: 'Falcons (demo)', what: 'sent the offer' }] }),
    // the Bears' offer, which the Falcons have already approved: the Bears approve next and it goes to the committee
    offer({ id: 'O10', n: 10, status: 'live', teams: ['Bears', 'Falcons'], rev: 1, author: 'Bears', turn: 'Bears', approved: { Bears: false, Falcons: true }, origin: 'discord',
      sides: { Bears: { players: ['555224014'], picks: [], mc: 40 }, Falcons: { players: ['555223165'], picks: [], mc: 0 } },
      created: ago(30), moved_at: ago(1.5),
      history: [{ at: ago(30), by: 'Bears owner', what: 'sent the offer' }, { at: ago(1.5), by: 'Falcons (demo)', what: 'approved (revision 1)' }] }),
    // agreed: it became T18 (the made-up trade the committee is voting on)
    offer({ id: 'O6', n: 6, status: 'agreed', teams: ['Broncos', 'Falcons'], rev: 3, author: 'Falcons', turn: 'Falcons', approved: { Broncos: true, Falcons: true }, origin: 'site', trade_id: 'T18',
      sides: { Broncos: { players: ['555222442', '555223579'], picks: ['2029-2-Broncos'], mc: 0 }, Falcons: { players: ['555221285', '555222902'], picks: [], mc: 150 } },
      created: ago(14), moved_at: ago(9),
      history: [{ at: ago(14), by: 'Commissioner (demo)', what: 'sent the offer' }, { at: ago(12), by: 'Falcons (demo)', what: 'countered (revision 2)' },
        { at: ago(10), by: 'Commissioner (demo)', what: 'countered (revision 3)' }, { at: ago(9), by: 'Falcons (demo)', what: 'approved, and both approved: sent to the trade committee as T18' }] }),
    offer({ id: 'O5', n: 5, status: 'denied', teams: ['Falcons', 'Chiefs'], rev: 1, author: 'Falcons', turn: 'Chiefs', approved: { Falcons: false, Chiefs: false }, origin: 'discord',
      sides: { Falcons: { players: ['555223550'], picks: [], mc: 0 }, Chiefs: { players: ['555222297'], picks: ['2029-3-Chiefs'], mc: 0 } },
      created: ago(52), moved_at: ago(48), history: [{ at: ago(52), by: 'Falcons (demo)', what: 'sent the offer' }, { at: ago(48), by: 'Chiefs owner', what: 'denied it' }] }),
    offer({ id: 'O4', n: 4, status: 'expired', teams: ['Lions', 'Falcons'], rev: 1, author: 'Lions', turn: 'Falcons', approved: { Lions: false, Falcons: false }, origin: 'discord',
      sides: { Lions: { players: ['555223847'], picks: [], mc: 0 }, Falcons: { players: [], picks: ['2031-1-Falcons'], mc: 0 } },
      created: ago(5 * 24 + 6), moved_at: ago(5 * 24 + 4), history: [{ at: ago(5 * 24 + 6), by: 'Lions owner', what: 'sent the offer' }, { at: ago(5 * 24 + 4 - 48), by: 'the bot', what: 'expired: nobody moved for 48 hours' }] }),
    // cancelled 10 days ago: past the 7 days a finished offer stays in the list
    offer({ id: 'O3', n: 3, status: 'cancelled', teams: ['Falcons', 'Jets'], rev: 1, author: 'Falcons', turn: 'Jets', approved: { Falcons: false, Jets: false }, origin: 'site',
      sides: { Falcons: { players: ['555223106'], picks: [], mc: 0 }, Jets: { players: [], picks: ['2029-4-Jets'], mc: 0 } },
      created: ago(10 * 24 + 2), moved_at: ago(10 * 24), history: [{ at: ago(10 * 24), by: 'Falcons (demo)', what: 'cancelled it' }] }),
  ]
}

/** The bot's side of a request from `m` (a member with a team, unless it's pref.dm): change the demo's records the way
 *  the real one would and say what happened. Never throws: the bot answers "no" in words. */
export function demoBot(w: DemoWorld, m: Member, action: OfferAction, payload: OfferPayload): OfferResult {
  const now = Math.floor(Date.now() / 1000)
  const yes = (message: string, extra: Partial<OfferResult> = {}): OfferResult => ({ ok: true, message, ...extra })
  const no = (message: string): OfferResult => ({ ok: false, message })
  const id = m.discordId ?? ''
  if (action === 'pref.dm') {
    const dm = payload.dm === 'off' ? 'off' : 'on'
    w.prefs[id] = { dm, quiet_until: dm === 'off' ? (w.prefs[id]?.quiet_until ?? 0) : 0 }
    return yes(dm === 'on' ? 'Trade offers will come to you by DM.' : 'Trade DMs are off. The bot will ask in a channel before it DMs you again, at most once every 48 hours.')
  }
  const team = m.team
  if (!team) return no('You don’t own a team.')
  const who = m.username
  const other = (o: DemoOffer) => (o.teams[0] === team ? o.teams[1] : o.teams[0])
  const lookup = () => w.offers.find(o => o.id === payload.offer_id && o.teams.includes(team))
  const stamp = (o: DemoOffer, what: string) => { o.moved_at = now; o.expires_at = now + 48 * HOUR; o.history.push({ at: now, by: who, what }) }
  const sidesOf = (sides: Record<string, OfferSide>, teams: string[]) => {
    const out: Record<string, OfferSide> = {}
    for (const t of teams) { const key = Object.keys(sides).find(k => same(k, t)); if (!key) return null; out[t] = sides[key] }
    return out
  }
  const nextTrade = () => Math.max(19, ...w.made.map(t => Number(t.n) || 0)) + 1
  const makeTrade = (a: string, b: string, sides: Record<string, OfferSide>, what: string) => {
    const n = nextTrade()
    w.made.unshift({
      id: `T${n}`, n, status: 'pending', teams: [a, b], owners: { [a]: demoOwnerOf(a), [b]: demoOwnerOf(b) },
      guild_id: '1', pending_channel_id: '2', pending_message_id: '3', sides, accepted: { [a]: true, [b]: true }, votes: {}, votes_needed: 4, committee_size: 7,
      created_by: who, created_at: now, submitted_at: now, updated_at: now, history: [{ at: now, by: who, what }],
    })
    return `T${n}`
  }

  if (action === 'offer.new' || action === 'trade.new') {
    const to = String(payload.to_team), sides = sidesOf(payload.sides as Record<string, OfferSide>, [team, to])
    if (!sides) return no('The two sides must be your team and the team you’re dealing with.')
    if (action === 'trade.new') {
      const n = makeTrade(team, to, sides, 'submitted to the trade committee from the site')
      return yes(`Trade ${n} is with the trade committee. The ${to} owner has been told.`, { trade_id: n })
    }
    const live = w.offers.filter(o => o.status === 'live')
    const pair = live.find(o => o.teams.includes(team) && o.teams.includes(to))
    if (pair) return no(`You already have a live offer with ${the(to)}: ${pair.id}. Cancel it or counter it first.`)
    if (live.filter(o => o.author === team).length >= 5) return no('You already have 5 offers out. Cancel one first.')
    const denied = w.offers.find(o => o.status === 'denied' && o.author === team && o.teams.includes(to) && now - o.moved_at < HOUR)
    if (denied) return no(`${The(to)} denied your last offer less than an hour ago. Try again later.`)
    const n = Math.max(0, ...w.offers.map(o => o.n)) + 1
    w.offers.unshift({
      id: `O${n}`, n, status: 'live', teams: [team, to], owners: { [team]: demoOwnerOf(team), [to]: demoOwnerOf(to) }, sides, rev: 1, author: team, turn: to,
      approved: { [team]: false, [to]: false }, origin: 'site', created_at: now, moved_at: now, expires_at: now + 48 * HOUR, trade_id: null,
      history: [{ at: now, by: who, what: 'sent the offer' }],
    })
    return yes(`Offer O${n} sent to ${the(to)}. They’ll see it in their DMs and on the site.`, { offer_id: `O${n}` })
  }

  if (action === 'offer.cancel_all') {
    const mine = w.offers.filter(o => o.status === 'live' && o.teams.includes(team))
    for (const o of mine) { o.status = 'cancelled'; stamp(o, 'cancelled it') }
    return yes(mine.length ? `Cancelled ${mine.length} offer${mine.length === 1 ? '' : 's'}: ${mine.map(o => o.id).join(', ')}.` : 'You have no live offers.')
  }

  const o = lookup()
  if (!o) return no(`There is no offer ${payload.offer_id} that you’re in.`)
  if (o.status !== 'live') return no(`${o.id} is already ${o.status}.`)
  if (action === 'offer.cancel') { o.status = 'cancelled'; stamp(o, 'cancelled it'); return yes(`${o.id} is cancelled. ${The(other(o))} have been told.`, { offer_id: o.id }) }

  // the rest are answers to the current revision, on your move
  if (payload.rev !== o.rev) return no(`${o.id} changed: it’s on revision ${o.rev} now. Open the current one.`)
  if (o.turn !== team) return no(`It isn’t your move on ${o.id}: it’s waiting on ${the(o.turn)}.`)
  if (action === 'offer.deny') { o.status = 'denied'; stamp(o, 'denied it'); return yes(`${o.id} is denied. ${The(other(o))} have been told.`, { offer_id: o.id }) }
  if (action === 'offer.approve') {
    o.approved[team] = true
    if (o.approved[other(o)]) {
      const n = makeTrade(o.teams[0], o.teams[1], o.sides, `both owners approved ${o.id}`)
      o.status = 'agreed'; o.trade_id = n; stamp(o, `approved: both approved, sent to the trade committee as ${n}`)
      return yes(`Both of you approved ${o.id}. It’s with the trade committee as ${n}.`, { offer_id: o.id, trade_id: n })
    }
    o.turn = other(o); stamp(o, `approved (revision ${o.rev})`)
    return yes(`You approved ${o.id}. It’s with ${the(o.turn)} now; when they approve it too, it goes to the trade committee.`, { offer_id: o.id })
  }
  if (action === 'offer.counter') {
    if (o.rev >= 10) return no(`${o.id} has had 10 revisions. Approve it, deny it or start a new offer.`)
    const sides = sidesOf(payload.sides as Record<string, OfferSide>, o.teams)
    if (!sides) return no(`A counter has to be between ${the(o.teams[0])} and ${the(o.teams[1])}.`)
    o.sides = sides; o.rev += 1; o.author = team; o.turn = other(o); o.approved = { [o.teams[0]]: false, [o.teams[1]]: false }
    stamp(o, `countered (revision ${o.rev})`)
    return yes(`Counter sent: ${o.id} is on revision ${o.rev}, with ${the(o.turn)}.`, { offer_id: o.id })
  }
  return no('The bot doesn’t know that one.')
}

/** The bot's side of a committee request (trade.vote, trade.force, trade.cancel) from `m`, who needs no team, only the
 *  Discord roles the bot would find on them (`demoRoles`). `find` brings a trade into `w.made` (the demo's made-up
 *  trades start out outside it) so what changes is kept. Half of the committee decides (`votes_needed`). */
export function demoCommittee(w: DemoWorld, m: Member, action: OfferAction, payload: OfferPayload, find: (id: string) => TradeDoc | null): OfferResult {
  const now = Math.floor(Date.now() / 1000)
  const no = (message: string, trade_id?: string): OfferResult => ({ ok: false, message, ...(trade_id ? { trade_id } : {}) })
  const yes = (message: string, trade_id: string): OfferResult => ({ ok: true, message, trade_id })
  const id = String(payload.trade_id)
  const t = find(id)
  if (!t) return no(`There is no trade ${id}.`)
  const roles = demoRoles(m.discordId), status = t.status as string, teams = t.teams as string[]
  const votes = (t.votes ?? {}) as Record<string, { vote: string; name: string; reason: string; at: number }>
  const note = (what: string) => { (t.history as unknown[]).push({ at: now, by: m.username, what: `${what} (website)` }); t.updated_at = now }
  const own = () => !!m.team && teams.some(x => same(x, m.team ?? ''))

  if (action === 'trade.vote') {
    if (!roles.committee) return no('Only the trade committee votes on trades.', id)
    if (status !== 'pending') return no(`Trade ${id} is ${status}, so voting is closed.`, id)
    if (own()) return no(`You run ${m.team}, so you sit this one out.`, id)
    votes[m.discordId ?? ''] = { vote: String(payload.vote), name: m.username, reason: '', at: now }
    t.votes = votes
    note(`voted ${payload.vote}`)
    const yes_ = Object.values(votes).filter(v => v.vote === 'approve').length, no_ = Object.values(votes).filter(v => v.vote === 'veto').length
    const needed = Number(t.votes_needed) || 4
    if (yes_ >= needed || no_ >= needed) {
      t.status = yes_ >= needed ? 'approved' : 'vetoed'; t.decided_at = now; t.approved_at = yes_ >= needed ? now : undefined
      note(yes_ >= needed ? 'approved by the trade committee' : 'vetoed by the trade committee')
      return yes(`Your vote on trade ${id}: ${payload.vote}. That decided it: the trade is ${t.status as string}.`, id)
    }
    return yes(`Your vote on trade ${id}: ${payload.vote}. You can change it until the vote closes.`, id)
  }
  if (!roles.override) return no('Only the trade override role can do that.', id)
  if (action === 'trade.force') {
    if (status !== 'pending') return no(`Trade ${id} is ${status}, so there’s nothing to force.`, id)
    t.status = payload.choice === 'approve' ? 'approved' : 'vetoed'; t.decided_at = now
    t.forced = { choice: payload.choice, by: m.username, reason: String(payload.reason ?? ''), at: now }
    note(payload.choice === 'approve' ? 'force approved' : 'force denied')
    return yes(`Trade ${id} is force ${payload.choice === 'approve' ? 'approved' : 'denied'}.`, id)
  }
  // trade.cancel
  if (status === 'approved') return no('MC has already moved for this trade. Mark it done in Madden, or force-deny it first.', id)
  if (status === 'vetoed' || status === 'done') { w.made = w.made.filter(x => x.id !== t.id); w.removed.push(id); return yes(`Trade ${id} is removed. Its posts in Discord are left as they are.`, id) }
  if (status !== 'open' && status !== 'pending') return no(`Trade ${id} is ${status}, so it can’t be called off here.`, id)
  w.made = w.made.filter(x => x.id !== t.id); w.removed.push(id)
  return yes(`Trade ${id} is called off.`, id)
}
